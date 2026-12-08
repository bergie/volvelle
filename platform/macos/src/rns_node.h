/* The RRCP node daemon: one share, the transport owner's pump loop.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Bridges the vendored Rrcp::Node (the rrcpd-equivalent daemon core,
 * vendor/rrcp) into the host's transport: announces, scans the share,
 * enqueues proactive jobs, drains links, retries stale custody — all
 * inside runOnce(), called from the host's pump on a slow cadence. The
 * spool root lives under the data root's sys/ (docs/platform_macos.md:
 * sys/rrcp/spool/), never in a ROM working root.
 */
#ifndef VOLVELLE_RNS_NODE_H
#define VOLVELLE_RNS_NODE_H

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Provisioning (factotum-like.md §5): every field may be NULL — the
 * daemon then falls back to the Factotum keyring in the data root
 * (identity at state/keyring/identity.key (host-internal), owner seed from its signing half,
 * namespace salt at state/keyring/ns.salt) and, when no keyring material
 * exists, to self-anchored derivation (receive-only, no minting).
 * ownerPubHex + caps together select provision mode (the node verifies
 * the owner's grants instead of minting its own). */
typedef struct {
	const char *share;       /* share root, relative to the data root */
	const char *nodeName;    /* this node's name in version vectors */
	const char *ownerSeedHex;  /* 64 hex: Ed25519 seed → mint mode */
	const char *ownerPubHex;   /* 128 hex: owner RNS public key (provision mode) */
	const char *caps;        /* NUL-separated --cap tokens (provision mode) */
	const char *saltHex;     /* 64 hex: namespace privacy salt */
	const char *peerHashHex; /* 32 hex: proactive peer identity hash */
} RrcpNodeOptions;

/* Boots the RRCP node over the running transport. Returns 0 on success. */
int rrcp_node_start(const char *dataRoot, const RrcpNodeOptions *options);

/* One daemon iteration: cheap when idle. Call from the host loop. */
void rrcp_node_tick(void);

/* The spool stat text for sys/rrcp/spool/stat (§2.3), NUL-terminated
 * into out. Returns 0 on success, -1 when the node is not running. */
int rrcp_node_spool_stat(char *out, size_t cap);

#ifdef __cplusplus
}
#endif

#endif
