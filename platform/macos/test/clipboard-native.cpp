/* §8.4 clipboard gating (SD27, SD35): the grant lifecycle.
 *
 * A host-recognized copy chord grants one push opportunity; a paste
 * chord grants one served read session. Both consume on use and expire
 * at the next delivered input event or after the interval (DEFAULT
 * 10 s), whichever comes first. The focused VM scopes the grants.
 */

#include "clipboard.h"

#include <cassert>
#include <cstdio>

int
main(void)
{
	/* chord -> grant -> consume */
	clipboard_init();
	clipboard_chord(0, CLIPBOARD_COPY, 0);
	assert(clipboard_push_granted(0) && "copy chord grants push");
	assert(!clipboard_paste_granted(0) && "copy does not grant paste");
	clipboard_consume_push(0);
	assert(!clipboard_push_granted(0) && "push consumes on use");

	/* a second qualifying write finds no opportunity (one per chord) */
	clipboard_consume_push(0);
	assert(!clipboard_push_granted(0));

	/* paste chord grants the served session, consumed once */
	clipboard_chord(0, CLIPBOARD_PASTE, 0);
	assert(clipboard_paste_granted(0));
	clipboard_consume_paste(0);
	assert(!clipboard_paste_granted(0) && "paste consumes on use");

	/* expiry at the next delivered input event (§8.4) */
	clipboard_init();
	clipboard_chord(0, CLIPBOARD_COPY, 0);
	assert(clipboard_push_granted(0));
	clipboard_input(0);
	assert(!clipboard_push_granted(0) && "the next input event expires");
	/* ...and the same rule for paste (SD35) */
	clipboard_chord(0, CLIPBOARD_PASTE, 0);
	clipboard_input(0);
	assert(!clipboard_paste_granted(0) && "paste expires at the next input event");

	/* expiry at the interval (DEFAULT 10 s), whichever comes first */
	clipboard_init();
	clipboard_set_interval_ms(10000);
	clipboard_chord(0, CLIPBOARD_COPY, 0);
	clipboard_tick(9999);
	assert(clipboard_push_granted(0) && "inside the interval");
	clipboard_tick(10000);
	assert(!clipboard_push_granted(0) && "at the interval's end the grant expires");

	/* the granting chord is not itself an input event: a grant placed
	   "now" is not expired by the tick until the interval passes */
	clipboard_init();
	clipboard_chord(1, CLIPBOARD_PASTE, 0);
	clipboard_tick(5000);
	assert(clipboard_paste_granted(1) && "VM-scoped: VM 1's grant unaffected by VM 0's rules");

	/* per-VM scoping: VM 0's grant does not leak to VM 1 */
	clipboard_init();
	clipboard_chord(0, CLIPBOARD_COPY, 0);
	assert(!clipboard_push_granted(1) && "VM scoping");

	/* focus change expires the outgoing foreground's grants (its next
	   input event never comes from this host) */
	clipboard_init();
	clipboard_chord(0, CLIPBOARD_COPY, 0);
	clipboard_focus_change(0, 1);
	assert(!clipboard_push_granted(0) && "focus change expires");
	clipboard_chord(1, CLIPBOARD_PASTE, 0);
	clipboard_focus_change(1, 0);
	assert(!clipboard_paste_granted(1));

	/* cut grants push (the same opportunity as copy) */
	clipboard_init();
	clipboard_chord(0, CLIPBOARD_CUT, 0);
	assert(clipboard_push_granted(0));

	puts("PASS clipboard-native");
	return 0;
}
