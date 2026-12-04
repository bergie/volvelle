/* Host-side Reticulum instance (the single transport owner).
 * SPDX-License-Identifier: EUPL-1.2
 *
 * C ABI over microReticulum: the host provisions one Reticulum instance
 * with its UDP test interface, owns the node identity, and exposes the
 * announce operation the VolvelleRns seam (volvelle_env.h) hands to the
 * rns/* components. The transport owner work (identity persistence,
 * interface configuration, multi-instance flock/rns.sock coordination,
 * docs/platform_macos.md "single transport owner") builds on this.
 */
#ifndef VOLVELLE_RNS_HOST_H
#define VOLVELLE_RNS_HOST_H

#ifdef __cplusplus
extern "C" {
#endif

/* Boots the Reticulum instance with a UDP interface pair
 * (localPort <-> remotePort on 127.0.0.1 — the loopback wiring the
 * smoke test uses). Returns 0 on success. */
int volvelle_rns_host_start(int localPort, int remotePort);

/* Announces the host's 'volvelle.<aspect>' destination. Returns unix
 * seconds, or -1 when Reticulum is not running. */
long long volvelle_rns_host_announce(const char *aspect, const char *nodeName);

/* Adds a second UDP leg (for the loopback wiring: the return hop). */
int volvelle_rns_host_add_peer(int localPort, int remotePort);

/* Pumps the Reticulum instance (interface I/O, transport jobs). */
void volvelle_rns_host_loop(void);

#ifdef __cplusplus
}
#endif

#endif /* VOLVELLE_RNS_HOST_H */
