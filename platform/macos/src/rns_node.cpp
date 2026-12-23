/* The RRCP node daemon: C++ implementation of rns_node.h.
 * SPDX-License-Identifier: EUPL-1.2 */
#include "rns_node.h"

#include "microReticulum.h"
#include "microReticulum/Identity.h"
#include "microReticulum/Cryptography/Hashes.h"
#include "microReticulum/Reticulum.h"
#include "volvelle_env.h"
#include "rns_host.h"
#include "factotum.h"
#include "Rrcp.h"
#include "Rrcp/Node.h"
#include "Rrcp/Spool.h"
#include "Rrcp/Grades.h"

#include <cstdio>
#include <cstring>
#include <map>
#include <memory>
#include <string>
#include <sys/stat.h>
#include <cerrno>
#include <unistd.h>

namespace {

struct NodeState {
	std::unique_ptr<Rrcp::Node> node;
	std::string shareName;
	bool running = false;
};

NodeState nodeState;

const char *gradeLetters[4] = { "0", "A", "G", "W" };

/* Out-of-band provisioning (RRCP §9.4): <dataRoot>/sys/rrcp/provision,
 * an ndb-style file placed by the provisioning tool or the user. Keys:
 *   owner=<128 hex>  the owner's 64-byte RNS public key → provision mode
 *   salt=<64 hex>    the namespace privacy salt
 *   read=<token> / write=<token>  provisioned --cap tokens
 *   node=<name> / peer=<32 hex>   version-vector name / proactive peer
 * Lines starting with '#' are comments. A file with owner= provisions
 * the node from another device; without it the daemon stays
 * self-anchored (keyring-backed mint mode). */
struct ProvisionFile {
	bool present = false;
	std::string owner, salt, read, write, nodeName, peer;
};

ProvisionFile
loadProvisionFile(const std::string &dataRoot)
{
	ProvisionFile pf;
	FILE *f = fopen((dataRoot + "/sys/rrcp/provision").c_str(), "r");
	if(!f) return pf;
	pf.present = true;
	char line[1024];
	while(fgets(line, sizeof line, f)) {
		char *nl = strchr(line, '\n');
		if(nl) *nl = 0;
		if(line[0] == '#' || line[0] == 0) continue;
		char *eq = strchr(line, '=');
		if(!eq) continue;
		*eq = 0;
		const char *val = eq + 1;
		if(!strcmp(line, "owner")) pf.owner = val;
		else if(!strcmp(line, "salt")) pf.salt = val;
		else if(!strcmp(line, "read")) pf.read = val;
		else if(!strcmp(line, "write")) pf.write = val;
		else if(!strcmp(line, "node")) pf.nodeName = val;
		else if(!strcmp(line, "peer")) pf.peer = val;
	}
	fclose(f);
	return pf;
}

} // namespace

extern "C" int
rrcp_node_start(const char *dataRoot, const RrcpNodeOptions *o)
{
	if(nodeState.running) return 0;
	if(!dataRoot || !o || !o->share) return -1;

	try {
		Rrcp::NodeOptions options;
		options.spoolRoot = std::string(dataRoot) + "/sys/rrcp/spool";
		options.share = o->share;
		options.shareRoot = std::string(dataRoot) + "/" + o->share;
		options.nodeName = o->nodeName ? o->nodeName : "volvelle-node";
		options.maxFileBytes = 65536;

		/* the RNS identity + reticulum live in the rns_host singleton */
		RNS::Identity &identity = *static_cast<RNS::Identity *>(
		    volvelle_rns_host_identity());
		RNS::Reticulum &reticulum = *static_cast<RNS::Reticulum *>(
		    volvelle_rns_host_reticulum());
		RNS::Bytes pub = identity.get_public_key();
		ProvisionFile pf = loadProvisionFile(dataRoot);

		/* the owner public key: explicit option, then the provision
		   file, then this node's own RNS identity key (64 bytes,
		   X25519 ‖ Ed25519) for the self-anchored model */
		bool provisioned = false;
		if(o->ownerPubHex && strlen(o->ownerPubHex) == 128) {
			(void)Rrcp::hexToBytes(std::string(o->ownerPubHex), options.ownerPublicKey);
			provisioned = true;
		} else if(pf.owner.size() == 128) {
			(void)Rrcp::hexToBytes(pf.owner, options.ownerPublicKey);
			provisioned = true;
		} else {
			options.ownerPublicKey.assign(pub.data(), pub.data() + pub.size());
		}

		/* mint mode: an explicit Ed25519 seed, or the Factotum keyring's
		   owner seed (the signing half of the transport identity — the
		   same key material the dacar grant ops in the Factotum service
		   sign with). Provisioned nodes mint nothing: no keyring seed,
		   no explicit seed → receive-only fail-closed until provisioned
		   with tokens. */
		if(o->ownerSeedHex && strlen(o->ownerSeedHex) == 64) {
			(void)Rrcp::hexToBytes(std::string(o->ownerSeedHex), options.ownerPrivateKey);
		} else if(!provisioned) {
			uint8_t seed[32];
			if(factotum_keyring_owner_seed(dataRoot, seed) == 0)
				options.ownerPrivateKey.assign(seed, seed + 32);
			for(int i = 0; i < 32; i++) seed[i] = 0;
		}

		/* the namespace privacy salt: explicit, then the provision file,
		   then the keyring (state/keyring/ns.salt, provisioned
		   out-of-band to peers), then the self-anchored derivation so a
		   bare data root still gets a stable namespace */
		if(o->saltHex && strlen(o->saltHex) == 64) {
			Rrcp::Bytes hexed;
			if(!Rrcp::hexToBytes(std::string(o->saltHex), hexed)) return -1;
			options.salt = hexed;
		} else if(pf.salt.size() == 64) {
			Rrcp::Bytes hexed;
			if(!Rrcp::hexToBytes(pf.salt, hexed)) return -1;
			options.salt = hexed;
		} else {
			uint8_t salt[32];
			if(factotum_keyring_salt(dataRoot, salt) == 0) {
				options.salt.assign(salt, salt + 32);
			} else {
				RNS::Bytes saltDigest =
				    RNS::Cryptography::sha256(RNS::Bytes(options.ownerPublicKey));
				options.salt.assign(saltDigest.data(), saltDigest.data() + saltDigest.size());
			}
			for(int i = 0; i < 32; i++) salt[i] = 0;
		}

		/* provision mode: --cap tokens (NUL-separated into the vector);
		   Rrcp::Node fail-fasts when a token doesn't grant this node.
		   Provision-file tokens only apply when the file provisions an
		   owner — a token file without an owner never elevates. */
		if(o->caps) {
			const char *p = o->caps;
			while(*p) {
				options.caps.push_back(std::string(p));
				p += strlen(p) + 1;
			}
		}
		if(provisioned) {
			if(!pf.read.empty()) options.caps.push_back("read=" + pf.read);
			if(!pf.write.empty()) options.caps.push_back("write=" + pf.write);
		}

		/* proactive peer: explicit option, then the provision file */
		if(o->peerHashHex && strlen(o->peerHashHex) >= 32)
			options.peer = std::string(o->peerHashHex).substr(0, 32);
		else if(pf.peer.size() >= 32)
			options.peer = pf.peer.substr(0, 32);
		if(!o->nodeName && !pf.nodeName.empty())
			options.nodeName = pf.nodeName;
		static Rrcp::PosixFs fs; /* default-constructed: cwd-relative paths
		                            resolve against the data root */

		nodeState.node = std::unique_ptr<Rrcp::Node>(
		    new Rrcp::Node(identity, reticulum, &fs, options));
		nodeState.shareName = o->share;
		nodeState.running = true;
		return 0;
	} catch(const std::exception &e) {
		fprintf(stderr, "[rrcp] node start failed: %s\n", e.what());
		return -1;
	}
}

extern "C" void
rrcp_node_tick(void)
{
	if(!nodeState.running) {
		return;
	}
	try {
		nodeState.node->runOnce();
	} catch(const Rrcp::Error &e) {
		fprintf(stderr, "[rrcp] runOnce: %s\n", e.what());
	} catch(const std::exception &e) {
		fprintf(stderr, "[rrcp] runOnce: %s\n", e.what());
	}
}

extern "C" int
rrcp_node_spool_stat(char *out, size_t cap)
{
	if(!nodeState.running) return -1;
	try {
		auto jobs = nodeState.node->spool().jobs("tx");
		int queued = 0, urgent = 0, active = 0;
		int counts[4] = { 0, 0, 0, 0 };
		for(const auto &job : jobs) {
			const char letter = job.first.grade().c_str()[0];
			queued++;
			for(int g = 0; g < 4; g++) {
				if(letter == gradeLetters[g][0]) {
					counts[g]++;
					if(g == 0) urgent++;
					break;
				}
			}
		}
		/* the grammar pins all four grades in the summary (0/A/G/W) */
		snprintf(out, cap,
		    "queued:%d\nurgent:%d\nactive:%d\nsummary:%c:%d %c:%d %c:%d %c:%d\n",
		    queued, urgent, active,
		    gradeLetters[0][0], counts[0],
		    gradeLetters[1][0], counts[1],
		    gradeLetters[2][0], counts[2],
		    gradeLetters[3][0], counts[3]);
		return 0;
	} catch(const Rrcp::Error &e) {
		(void)e;
		return -1;
	}
}
