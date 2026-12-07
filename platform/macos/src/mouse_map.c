/* SPDX-License-Identifier: EUPL-1.2 */
/* See mouse_map.h. */
#include "mouse_map.h"

static uint8_t cmd_click_latched;

uint8_t
mouse_button_varvara(uint8_t sdl_button, int cmd, int down)
{
	if(sdl_button == MM_LEFT) {
		if(down) {
			cmd_click_latched = cmd ? 1 : 0;
			return cmd ? 0x04 : 0x01;
		}
		if(cmd_click_latched) {
			cmd_click_latched = 0;
			return 0x04;
		}
		return 0x01;
	}
	if(sdl_button == MM_MIDDLE) return 0x04;
	if(sdl_button == MM_RIGHT || sdl_button == MM_X1) return 0x02;
	return 0;
}
