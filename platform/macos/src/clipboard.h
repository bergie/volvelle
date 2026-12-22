/* clipboard — the .snarf clipboard-bridge gating (SPEC.md §8.4, SD27,
 * SD35).
 * SPDX-License-Identifier: EUPL-1.2
 *
 * The clipboard is a user-held surface, never ambient ROM input:
 * a host-recognized copy chord grants one push opportunity, a
 * host-recognized paste chord grants one served read session. Both
 * expire at the next input event the host delivers to that ROM, or
 * after a short interval (DEFAULT 10 s), whichever comes first.
 * The chord modifier is the platform's idiomatic shortcut modifier
 * (Cmd on macOS, Ctrl on Linux/Windows, Alt on T-Deck) — the host
 * translates its own forms to the chord kinds here. Untrusted ROMs
 * (§2.7) get no bridge at all — the host checks the policy grants
 * before consulting this module.
 */
#ifndef VOLVELLE_CLIPBOARD_H
#define VOLVELLE_CLIPBOARD_H
#ifdef __cplusplus
extern "C" {
#endif

enum ClipboardChord {
	CLIPBOARD_COPY = 0,  /* the platform modifier + C */
	CLIPBOARD_CUT = 1,   /* the platform modifier + X */
	CLIPBOARD_PASTE = 2  /* the platform modifier + V */
};

/* A host-recognized chord delivered as a gesture to @vm (the focused
 * ROM). The chord is not ROM input (the host consumes it); it is the
 * granting event and replaces any outstanding opportunity. */
void clipboard_chord(int vm, int kind, long long nowMs);

/* The host delivered an input event to @vm: any outstanding
 * opportunity for that VM expires at the next delivered input
 * event (§8.4, both directions). */
void clipboard_input(int vm);

/* The foreground switched: the previous foreground's grants expire
 * (its next input event never comes from this host). */
void clipboard_focus_change(int prevVm, int newVm);

/* The slow tick: expires grants past the interval (host-defined,
 * DEFAULT 10 s). @nowMs is the host clock in ms. */
void clipboard_tick(long long nowMs);

/* The outstanding grants for a VM. Both consume on use by the
 * bridge callbacks (clipboard_consume_*). */
int clipboard_push_granted(int vm);
int clipboard_paste_granted(int vm);

void clipboard_consume_push(int vm);
void clipboard_consume_paste(int vm);

/* Resets all grants (boot). */
void clipboard_init(void);

/* Test knobs. */
void clipboard_set_interval_ms(long long ms);
long long clipboard_interval_ms(void);


#ifdef __cplusplus
}
#endif
#endif
