/* Factotum: the host cryptographic agent behind the synthetic factotum/
 * VFS (factotum-like.md). Zero secret exposure: private keys live in this
 * translation unit and host memory only — ROMs see opaque bytes over the
 * File device.
 * SPDX-License-Identifier: EUPL-1.2
 */
#ifndef VOLVELLE_FACTOTUM_H
#define VOLVELLE_FACTOTUM_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

struct UxnSynthetic;

/* Creates a Factotum service rooted at the given host data directory
 * (identity at sys/rns/identity.key, aead master at sys/factotum/master.key).
 * Returns NULL on allocation failure. */
void *factotum_new(const char *dataRoot);

/* Frees the service (zeroizes session buffers). */
void factotum_free(void *handle);

/* The File-device seam: registered per VM instance with
 * core_set_synthetic_fs. The UxnSynthetic vtable is owned by this module;
 * the returned pointer stays valid for the process lifetime. */
const struct UxnSynthetic *factotum_vtable(void);

#ifdef __cplusplus
}
#endif
#endif
