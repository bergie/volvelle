/* clipboard — the .snarf clipboard-bridge gating (SPEC.md §8.4, SD27,
 * SD35). See clipboard.h for the contract. Pure C, no host deps: the
 * fixture drives the chord/expiry/consume lifecycle directly.
 */
#include "clipboard.h"

#include <string.h>

#define CLIP_VMS 2 /* VM #1 status, VM #2 foreground app */

#define CLIP_GRANT_NONE 0
#define CLIP_GRANT_PUSH 1
#define CLIP_GRANT_PASTE 2

struct ClipGrant {
	int kind;
	long long granted_ms;
};
static struct ClipGrant grants[CLIP_VMS];
static long long clip_interval_ms = 10000; /* DEFAULT 10 s */

void
clipboard_init(void)
{
	memset(grants, 0, sizeof grants);
}

void
clipboard_set_interval_ms(long long ms)
{
	clip_interval_ms = ms;
}

long long
clipboard_interval_ms(void)
{
	return clip_interval_ms;
}

void
clipboard_chord(int vm, int kind, long long nowMs)
{
	if(vm < 0 || vm >= CLIP_VMS) return;
	if(kind != CLIPBOARD_COPY && kind != CLIPBOARD_CUT && kind != CLIPBOARD_PASTE)
		return;
	/* the chord is the granting event; it replaces any outstanding
	   opportunity, then grants the new one. The interval clock starts
	   at the chord, on the host's own clock. */
	grants[vm].kind = kind == CLIPBOARD_PASTE ? CLIP_GRANT_PASTE : CLIP_GRANT_PUSH;
	grants[vm].granted_ms = nowMs;
}

void
clipboard_input(int vm)
{
	if(vm < 0 || vm >= CLIP_VMS) return;
	/* expiry at the next delivered input event (§8.4) — the chord that
	   granted was consumed by the host (never delivered); any later
	   delivered event expires */
	grants[vm].kind = CLIP_GRANT_NONE;
}

void
clipboard_focus_change(int prevVm, int newVm)
{
	(void)newVm;
	if(prevVm >= 0 && prevVm < CLIP_VMS)
		grants[prevVm].kind = CLIP_GRANT_NONE;
}

void
clipboard_tick(long long nowMs)
{
	int i;
	for(i = 0; i < CLIP_VMS; i++) {
		if(grants[i].kind == CLIP_GRANT_NONE) continue;
		/* the interval rule: whichever comes first with the input-event
		   rule (§8.4) — the tick is only consulted for the interval */
		if(nowMs - grants[i].granted_ms >= clip_interval_ms)
			grants[i].kind = CLIP_GRANT_NONE;
	}
}

int
clipboard_push_granted(int vm)
{
	if(vm < 0 || vm >= CLIP_VMS) return 0;
	return grants[vm].kind == CLIP_GRANT_PUSH;
}

int
clipboard_paste_granted(int vm)
{
	if(vm < 0 || vm >= CLIP_VMS) return 0;
	return grants[vm].kind == CLIP_GRANT_PASTE;
}

void
clipboard_consume_push(int vm)
{
	if(vm < 0 || vm >= CLIP_VMS) return;
	if(grants[vm].kind == CLIP_GRANT_PUSH)
		grants[vm].kind = CLIP_GRANT_NONE;
}

void
clipboard_consume_paste(int vm)
{
	if(vm < 0 || vm >= CLIP_VMS) return;
	if(grants[vm].kind == CLIP_GRANT_PASTE)
		grants[vm].kind = CLIP_GRANT_NONE;
}
