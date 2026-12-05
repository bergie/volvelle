/* The RRCP node daemon: C++ implementation of rns_node.h.
 * SPDX-License-Identifier: EUPL-1.2 */
#include "rns_node.h"

#include "microReticulum.h"
#include "microReticulum/Identity.h"
#include "microReticulum/Cryptography/Hashes.h"
#include "microReticulum/Reticulum.h"
#include "volvelle_env.h"
#include "rns_host.h"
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
rrcp_node_start(const char *dataRoot, const char *shareRoot,
                const char *nodeName, const char *ownerKeyHex,
                const char *peerHashHex)
{
	if(nodeState.running) return 0;
	if(!dataRoot || !shareRoot) return -1;

	try {
		Rrcp::NodeOptions options;
		options.spoolRoot = std::string(dataRoot) + "/sys/rrcp/spool";
		options.share = shareRoot;
		options.shareRoot = std::string(dataRoot) + "/" + shareRoot;
		options.nodeName = nodeName ? nodeName : "volvelle-node";
		options.maxFileBytes = 65536;

		/* provisioning: the owner key mints grants; without it the node
		   runs receive-only with its own identity as the trust anchor */
		if(ownerKeyHex && strlen(ownerKeyHex) == 64) {
			Rrcp::Bytes key;
			(void)Rrcp::hexToBytes(std::string(ownerKeyHex), key);
			options.ownerPrivateKey = key;
		}
		/* the RNS identity + reticulum live in the rns_host singleton */
		RNS::Identity &identity = *static_cast<RNS::Identity *>(
		    volvelle_rns_host_identity());
		RNS::Reticulum &reticulum = *static_cast<RNS::Reticulum *>(
		    volvelle_rns_host_reticulum());
		/* the owner public key: this node's own RNS identity key (64
		   bytes, X25519 ‖ Ed25519) — self-anchored provisioning */
		RNS::Bytes pub = identity.get_public_key();
		options.ownerPublicKey.assign(pub.data(), pub.data() + pub.size());
		/* the namespace privacy salt: the Factotum keyring replaces this
		   when provisioning lands; for now a stable derivation from the
		   identity hash so nodes in one mesh share the same namespace */
		RNS::Bytes saltDigest = RNS::Cryptography::sha256(RNS::Bytes(options.ownerPublicKey));
		options.salt.assign(saltDigest.data(), saltDigest.data() + saltDigest.size());
		if(peerHashHex && strlen(peerHashHex) >= 32)
			options.peer = std::string(peerHashHex).substr(0, 32);
		static Rrcp::PosixFs fs; /* default-constructed: cwd-relative paths
		                            resolve against the data root */

		nodeState.node = std::unique_ptr<Rrcp::Node>(
		    new Rrcp::Node(identity, reticulum, &fs, options));
		nodeState.shareName = shareRoot;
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
