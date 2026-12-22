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

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Boots the Reticulum instance with a UDP interface pair
 * (localPort <-> remotePort on 127.0.0.1 — the loopback wiring the
 * smoke test uses). @storageRoot is where the transport identity, path
 * tables and known destinations persist (macOS: <data root>/sys/rns —
 * host-owned, never mounted into ROM working roots); pass NULL for an
 * ephemeral instance in a /tmp directory (tests). Returns 0 on success. */
int volvelle_rns_host_start(int localPort, int remotePort, const char *storageRoot, const char *keyringRoot);

/* Announces the host's 'volvelle.<aspect>' destination. Returns unix
 * seconds, or -1 when Reticulum is not running. */
long long volvelle_rns_host_announce(const char *aspect, const char *nodeName);

/* The component-environment seam (VolvelleRns), bound while the
 * transport runs; NULL when the host booted without RNS. */
struct VolvelleRns;
const struct VolvelleRns *volvelle_rns_seam(void);

/* The transport owner's RNS state, for the RRCP node daemon. Both are
 * null-parameter accessors returning references to the running
 * singleton; call only after volvelle_rns_host_start succeeded. */
struct RNSIdentity;
struct RNSReticulum;
void *volvelle_rns_host_identity(void);
void *volvelle_rns_host_reticulum(void);

/* Adds a second UDP leg (for the loopback wiring: the return hop). */
int volvelle_rns_host_add_peer(int localPort, int remotePort);

/* The node identity's hash, hex-encoded (diagnostics + the status bar's
 * peer zone). NUL-terminates; returns 0 on success. */
int volvelle_rns_host_identity_hash(char *out, size_t cap);

/* The node identity's public key, hex-encoded, as announced (§2.3
 * sys/rns/state pubkey:). Empty output when no RNS is running. */
int volvelle_rns_host_pubkey(char *out, size_t cap);

/* Pumps the Reticulum instance (interface I/O, transport jobs). */
void volvelle_rns_host_loop(void);

#include <stddef.h>

#ifdef __cplusplus
}
#endif

#endif /* VOLVELLE_RNS_HOST_H */
