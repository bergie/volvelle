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

		/* the owner public key: explicitly provisioned, or this node's
		   own RNS identity key (64 bytes, X25519 ‖ Ed25519) for the
		   self-anchored model */
		if(o->ownerPubHex && strlen(o->ownerPubHex) == 128) {
			(void)Rrcp::hexToBytes(std::string(o->ownerPubHex), options.ownerPublicKey);
		} else {
			options.ownerPublicKey.assign(pub.data(), pub.data() + pub.size());
		}

		/* mint mode: an explicit Ed25519 seed, or the Factotum keyring's
		   owner seed (the signing half of the transport identity — the
		   same key material the dacar grant ops in the Factotum service
		   sign with). No keyring and no explicit seed → receive-only,
		   fail-closed. */
		if(o->ownerSeedHex && strlen(o->ownerSeedHex) == 64) {
			(void)Rrcp::hexToBytes(std::string(o->ownerSeedHex), options.ownerPrivateKey);
		} else if(!o->ownerPubHex) {
			uint8_t seed[32];
			if(factotum_keyring_owner_seed(dataRoot, seed) == 0)
				options.ownerPrivateKey.assign(seed, seed + 32);
			for(int i = 0; i < 32; i++) seed[i] = 0;
		}

		/* the namespace privacy salt: explicit, then the Factotum keyring
		   (sys/factotum/ns.salt, provisioned out-of-band to peers), then
		   the self-anchored derivation so a bare data root still gets a
		   stable namespace */
		if(o->saltHex && strlen(o->saltHex) == 64) {
			Rrcp::Bytes hexed;
			if(!Rrcp::hexToBytes(std::string(o->saltHex), hexed)) return -1;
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
		   Rrcp::Node fail-fasts when a token doesn't grant this node */
		if(o->caps) {
			const char *p = o->caps;
			while(*p) {
				options.caps.push_back(std::string(p));
				p += strlen(p) + 1;
			}
		}

		if(o->peerHashHex && strlen(o->peerHashHex) >= 32)
			options.peer = std::string(o->peerHashHex).substr(0, 32);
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
	if(nodeState.running) {
		try {
			nodeState.node->runOnce();
		} catch(const Rrcp::Error &e) {
			fprintf(stderr, "[rrcp] runOnce: %s\n", e.what());
		} catch(const std::exception &e) {
			fprintf(stderr, "[rrcp] runOnce: %s\n", e.what());
		}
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
		snprintf(out, cap,
		    "queued:%d\nurgent:%d\nactive:%d\nsummary:%c:%d %c:%d %c:%d\n",
		    queued, urgent, active,
		    gradeLetters[1][0], counts[1],
		    gradeLetters[2][0], counts[2],
		    gradeLetters[3][0], counts[3]);
		return 0;
	} catch(const Rrcp::Error &e) {
		(void)e;
		return -1;
	}
}
