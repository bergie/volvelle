/* Deep-link URI hygiene (SPEC.md §6.3, SD23, SD10): the volvelle://
   grammar is pinned and hosts reject, never sanitize — the corpus
   tests one behavior. This is the shared pure parser both URI
   call sites (the Cocoa bridge drain, the CLI) run.
   SPDX-License-Identifier: EUPL-1.2 */
#ifndef VOLVELLE_DEEPLINK_H
#define VOLVELLE_DEEPLINK_H

#include <stddef.h>

/* the slug grammar ^[a-z0-9-]{1,10}$ */
#define DEEPLINK_SLUG_MAX 10
/* decoded key/value cap (§6.3) */
#define DEEPLINK_PAIR_MAX 255
/* the whole open file is capped (§6.3) */
#define DEEPLINK_OPEN_MAX 2048

enum {
	DEEPLINK_OK = 0,
	DEEPLINK_ERR_SCHEME,   /* not volvelle:// */
	DEEPLINK_ERR_FRAGMENT, /* a # component rejects (SD23) */
	DEEPLINK_ERR_FORM,     /* not <slug>/open?<k>=<v> */
	DEEPLINK_ERR_SLUG,     /* slug fails the grammar */
	DEEPLINK_ERR_PAIR,     /* a pair without '=' */
	DEEPLINK_ERR_PCT,      /* malformed percent-encoding */
	DEEPLINK_ERR_EMPTYKEY, /* empty query key */
	DEEPLINK_ERR_CONTROL,  /* control char (0x00-0x1f, 0x7f) */
	DEEPLINK_ERR_UTF8,     /* decoded bytes not valid UTF-8 */
	DEEPLINK_ERR_DUP,      /* duplicate query key (SD23) */
	DEEPLINK_ERR_CAP       /* key/value > 255 B or body > 2048 B */
};

/* The slug grammar: 1..10 chars of [a-z0-9-]. */
int deeplink_slug_ok(const char *slug, size_t len);

/* Parse volvelle://<slug>/open?<k>=<v>&... into an open request.
   On success writes the slug (NUL-terminated, slug_cap >= 12) and the
   request body ("key: value" lines, launcher.md §2.8 format) into
   out[cap], setting *out_len. Any pinned rule violation rejects the
   whole URI with the matching error code — nothing is sanitized or
   partially applied. */
int deeplink_parse(const char *uri, char *slug, size_t slug_cap,
                   char *out, size_t cap, size_t *out_len);

#endif
