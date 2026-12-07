/* Mouse button mapping conformance (docs/platform_macos.md, Varvara
 * mouse contract): the SDL-to-Varvara bit translation and the
 * Cmd+Click → middle-click affordance for Mac trackpads, including
 * the release latch when Cmd is dropped mid-press.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Exit code 0 = all green.
 */
#include "mouse_map.h"

#include <cassert>
#include <cstdio>

int
main()
{
	/* plain left press and release read primary (01) */
	assert(mouse_button_varvara(MM_LEFT, 0, 1) == 0x01);
	assert(mouse_button_varvara(MM_LEFT, 0, 0) == 0x01);

	/* Cmd+Click is middle click (04) on both edges */
	assert(mouse_button_varvara(MM_LEFT, 1, 1) == 0x04);
	assert(mouse_button_varvara(MM_LEFT, 1, 0) == 0x04);

	/* Cmd released mid-press: the UP still reads tertiary (latched) */
	assert(mouse_button_varvara(MM_LEFT, 1, 1) == 0x04);
	assert(mouse_button_varvara(MM_LEFT, 0, 0) == 0x04);
	/* the latch is consumed: the next plain press reads primary */
	assert(mouse_button_varvara(MM_LEFT, 0, 1) == 0x01);
	assert(mouse_button_varvara(MM_LEFT, 0, 0) == 0x01);

	/* a plain click between Cmd-clicks is unaffected */
	assert(mouse_button_varvara(MM_LEFT, 1, 1) == 0x04);
	assert(mouse_button_varvara(MM_LEFT, 1, 0) == 0x04);
	assert(mouse_button_varvara(MM_LEFT, 0, 1) == 0x01);

	/* SDL middle maps to the tertiary bit */
	assert(mouse_button_varvara(MM_MIDDLE, 0, 1) == 0x04);
	assert(mouse_button_varvara(MM_MIDDLE, 0, 0) == 0x04);

	/* SDL right (and X1) map to the secondary bit */
	assert(mouse_button_varvara(MM_RIGHT, 0, 1) == 0x02);
	assert(mouse_button_varvara(MM_RIGHT, 0, 0) == 0x02);
	assert(mouse_button_varvara(MM_X1, 0, 1) == 0x02);

	/* unknown buttons deliver nothing */
	assert(mouse_button_varvara(5, 0, 1) == 0x00);
	assert(mouse_button_varvara(0, 0, 1) == 0x00);

	printf("mouse-map-native: all green\n");
	return 0;
}
