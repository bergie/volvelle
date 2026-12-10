/* Deep-link URI hygiene parser (SPEC.md §6.3, SD23, SD10).
   Pinned rules, all rejection (never sanitization):
   - duplicate query keys reject; parameter order insignificant
   - malformed percent-encoding (% not followed by two hex digits) rejects
   - '+' is a literal plus — form-encoding's space translation is NOT applied
   - decoded keys/values contain no control chars (0x00-0x1f, 0x7f)
   - decoded strings must be valid UTF-8
   - a fragment component (#...) rejects
   - keys are case-sensitive; each key/value ≤ 255 bytes; body ≤ 2048 bytes
   - the slug matches ^[a-z0-9-]{1,10}$; an unknown slug queues nothing
     (the caller resolves and drops with a host-side log)
   SPDX-License-Identifier: EUPL-1.2 */
#include "deeplink.h"

#include <string.h>

static int
hexval(int c)
{
	if(c >= '0' && c <= '9') return c - '0';
	if(c >= 'a' && c <= 'f') return c - 'a' + 10;
	if(c >= 'A' && c <= 'F') return c - 'A' + 10;
	return -1;
}

int
deeplink_slug_ok(const char *slug, size_t len)
{
	size_t i;
	if(len < 1 || len > DEEPLINK_SLUG_MAX) return 0;
	for(i = 0; i < len; i++) {
		char c = slug[i];
		if(!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-'))
			return 0;
	}
	return 1;
}

/* RFC 3629 UTF-8 validation over an assembled byte string. */
static int
utf8_ok(const unsigned char *s, size_t n)
{
	size_t i = 0;
	while(i < n) {
		unsigned char c = s[i];
		if(c < 0x80) {
			i++;
		} else if(c >= 0xc2 && c <= 0xdf) {
			if(i + 1 >= n || (s[i + 1] & 0xc0) != 0x80) return 0;
			i += 2;
		} else if(c == 0xe0) {
			if(i + 2 >= n || s[i + 1] < 0xa0 || s[i + 1] > 0xbf || (s[i + 2] & 0xc0) != 0x80) return 0;
			i += 3;
		} else if((c >= 0xe1 && c <= 0xec) || c == 0xee || c == 0xef) {
			if(i + 2 >= n || (s[i + 1] & 0xc0) != 0x80 || (s[i + 2] & 0xc0) != 0x80) return 0;
			i += 3;
		} else if(c == 0xed) {
			if(i + 2 >= n || s[i + 1] < 0x80 || s[i + 1] > 0x9f || (s[i + 2] & 0xc0) != 0x80) return 0;
			i += 3;
		} else if(c == 0xf0) {
			if(i + 3 >= n || s[i + 1] < 0xa0 || s[i + 1] > 0xbf || (s[i + 2] & 0xc0) != 0x80 || (s[i + 3] & 0xc0) != 0x80) return 0;
			i += 4;
		} else if(c >= 0xf1 && c <= 0xf3) {
			if(i + 3 >= n || (s[i + 1] & 0xc0) != 0x80 || (s[i + 2] & 0xc0) != 0x80 || (s[i + 3] & 0xc0) != 0x80) return 0;
			i += 4;
		} else if(c == 0xf4) {
			if(i + 3 >= n || s[i + 1] < 0x80 || s[i + 1] > 0x8f || (s[i + 2] & 0xc0) != 0x80 || (s[i + 3] & 0xc0) != 0x80) return 0;
			i += 4;
		} else {
			return 0; /* continuation byte, 0x80-0xc1, 0xf5-0xff */
		}
	}
	return 1;
}

/* Decode one token into dst. Rejects: malformed percent-encoding,
   control chars (decoded or raw), over-cap, invalid UTF-8. '+' stays
   '+' (SD23). */
static int
decode_token(const char *src, size_t n, unsigned char *dst, size_t dcap, size_t *dlen)
{
	size_t i = 0, o = 0;
	while(i < n) {
		unsigned char b;
		if(src[i] == '%') {
			int hi, lo;
			if(i + 2 >= n) return DEEPLINK_ERR_PCT; /* % not followed by two hex digits */
			hi = hexval((unsigned char)src[i + 1]);
			lo = hexval((unsigned char)src[i + 2]);
			if(hi < 0 || lo < 0) return DEEPLINK_ERR_PCT;
			b = (unsigned char)(hi * 16 + lo);
			i += 3;
		} else {
			b = (unsigned char)src[i];
			i++;
		}
		if(b < 0x20 || b == 0x7f) return DEEPLINK_ERR_CONTROL;
		if(o >= dcap) return DEEPLINK_ERR_CAP;
		dst[o++] = b;
	}
	if(!utf8_ok(dst, o)) return DEEPLINK_ERR_UTF8;
	*dlen = o;
	return DEEPLINK_OK;
}

int
deeplink_parse(const char *uri, char *slug, size_t slug_cap,
               char *out, size_t cap, size_t *out_len)
{
	static const char scheme[] = "volvelle://";
	const char *p, *slash, *q, *tok, *end;
	size_t slen, olen = 0, seen_len = 0;
	/* seen-key arena: the decoded keys are a subset of the body, so
	   DEEPLINK_OPEN_MAX bytes always suffice */
	static char seen[DEEPLINK_OPEN_MAX];
	if(slug_cap) slug[0] = 0;
	if(cap) out[0] = 0;
	if(out_len) *out_len = 0;
	if(!uri) return DEEPLINK_ERR_SCHEME;
	if(strncmp(uri, scheme, sizeof scheme - 1)) return DEEPLINK_ERR_SCHEME;
	/* a fragment component (#...) rejects the URI (SD23) */
	if(strchr(uri, '#')) return DEEPLINK_ERR_FRAGMENT;
	p = uri + (sizeof scheme - 1);
	slash = strchr(p, '/');
	if(!slash || strncmp(slash, "/open?", 6)) return DEEPLINK_ERR_FORM;
	slen = (size_t)(slash - p);
	if(!deeplink_slug_ok(p, slen) || slen + 1 > slug_cap) return DEEPLINK_ERR_SLUG;
	memcpy(slug, p, slen);
	slug[slen] = 0;
	q = slash + 6;
	tok = q;
	end = q + strlen(q);
	while(tok < end) {
		const char *amp = (const char *)memchr(tok, '&', (size_t)(end - tok));
		size_t tlen = amp ? (size_t)(amp - tok) : (size_t)(end - tok);
		const char *eq = (const char *)memchr(tok, '=', tlen);
		unsigned char key[DEEPLINK_PAIR_MAX], val[DEEPLINK_PAIR_MAX];
		size_t klen, vlen, line;
		int rc;
		if(!eq) return DEEPLINK_ERR_PAIR;
		if((rc = decode_token(tok, (size_t)(eq - tok), key, sizeof key, &klen)))
			return rc;
		if(klen == 0) return DEEPLINK_ERR_EMPTYKEY;
		if((rc = decode_token(eq + 1, tlen - (size_t)(eq - tok) - 1, val, sizeof val, &vlen)))
			return rc;
		/* duplicate query keys reject (SD23) */
		{
			size_t at = 0;
			while(at < seen_len) {
				size_t kl = (unsigned char)seen[at];
				if(kl == klen && !memcmp(seen + at + 1, key, klen))
					return DEEPLINK_ERR_DUP;
				at += 1 + kl;
			}
		}
		/* the whole open file is capped at 2048 bytes (§6.3); the caller's
		   buffer must always fit the NUL-terminated result */
		line = klen + 2 + vlen + 1;
		if(olen + line > DEEPLINK_OPEN_MAX || cap == 0 || olen + line > cap - 1)
			return DEEPLINK_ERR_CAP;
		memcpy(out + olen, key, klen);
		olen += klen;
		out[olen++] = ':';
		out[olen++] = ' ';
		memcpy(out + olen, val, vlen);
		olen += vlen;
		out[olen++] = '\n';
		if(seen_len + 1 + klen <= sizeof seen) {
			seen[seen_len++] = (char)klen;
			memcpy(seen + seen_len, key, klen);
			seen_len += klen;
		}
		tok = amp ? amp + 1 : end;
	}
	if(olen + 1 > cap) return DEEPLINK_ERR_CAP;
	out[olen] = 0;
	*out_len = olen;
	return DEEPLINK_OK;
}
