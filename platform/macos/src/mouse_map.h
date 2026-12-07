/* SPDX-License-Identifier: EUPL-1.2 */
/* Varvara Mouse/button mapping for the SDL host (varvara.md): the low
 * nibble of Mouse/state holds primary 0x01, secondary (right) 0x02,
 * tertiary (middle) 0x04 — SDL numbers differ (left 1, middle 2,
 * right 3, X1 4).
 *
 * Cmd+Click is middle click (platform_macos.md): Mac trackpads have no
 * middle button. The latch keeps the UP of a Cmd-clicked press
 * delivering middle even when Cmd was released mid-press — otherwise
 * the tertiary bit would strand until the next middle press.
 */
#ifndef VOLVELLE_MOUSE_MAP_H
#define VOLVELLE_MOUSE_MAP_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* SDL button numbers (SDL_BUTTON_* values) */
#define MM_LEFT 1
#define MM_MIDDLE 2
#define MM_RIGHT 3
#define MM_X1 4

/* Maps an SDL button transition to the Varvara button mask. cmd: the
 * Cmd/GUI modifier was held at the event; down: 1 for MOUSEBUTTONDOWN,
 * 0 for MOUSEBUTTONUP. */
uint8_t mouse_button_varvara(uint8_t sdl_button, int cmd, int down);

#ifdef __cplusplus
}
#endif
#endif /* VOLVELLE_MOUSE_MAP_H */
