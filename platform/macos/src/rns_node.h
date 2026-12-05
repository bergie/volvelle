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

/* Boots the RRCP node over the running transport: the share at
 * @shareRoot (relative to the data root), the node name for version
 * vectors, the spool root for the §2 queue directories. Provisioning:
 * the owner Ed25519 key (32 bytes, hex, 64 chars) when this node mints
 * its own grants; empty → the node uses a fail-closed policy (receives
 * only, mints nothing) until provisioned. Returns 0 on success. */
int rrcp_node_start(const char *dataRoot, const char *shareRoot,
                    const char *nodeName, const char *ownerKeyHex,
                    const char *peerHashHex);

/* One daemon iteration: cheap when idle. Call from the host loop. */
void rrcp_node_tick(void);

/* The spool stat text for sys/rrcp/spool/stat (§2.3), NUL-terminated
 * into out. Returns 0 on success, -1 when the node is not running. */
int rrcp_node_spool_stat(char *out, size_t cap);

#ifdef __cplusplus
}
#endif

#endif
