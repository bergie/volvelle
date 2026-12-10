/* Deep-link URI hygiene conformance (SPEC.md §6.3, SD23, SD10): every
 * pinned rule exercised against the shared parser both call sites run —
 * rejection, never sanitization, is the one behavior the corpus tests.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Exit code 0 = all green.
 */
#include "deeplink.h"

#include <cassert>
#include <cstdio>
#include <cstring>
#include <string>

static int fails = 0;

/* simple harness: explicit pass/fail counters */
static int passed = 0, total = 0;
static void
check(const char *what, bool cond)
{
	total++;
	if(cond) {
		passed++;
		printf("ok %d - %s\n", passed, what);
	} else {
		printf("not ok %d - %s\n", total, what);
		fails++;
	}
}

static bool
parses(const char *uri, const char *want_slug, const std::string &want_body)
{
	char slug[16], body[DEEPLINK_OPEN_MAX + 1];
	size_t blen = 0;
	if(deeplink_parse(uri, slug, sizeof slug, body, sizeof body, &blen) != DEEPLINK_OK)
		return false;
	if(want_slug && strcmp(slug, want_slug)) return false;
	if(std::string(body, blen) != want_body) return false;
	return true;
}

int
main(void)
{
	/* --- slug grammar ------------------------------------------------ */
	check("slug hello", deeplink_slug_ok("hello", 5));
	check("slug a", deeplink_slug_ok("a", 1));
	check("slug 10 chars", deeplink_slug_ok("abcdefghij", 10));
	check("slug digits and dash", deeplink_slug_ok("note-2day", 9));
	check("slug 11 chars rejects", !deeplink_slug_ok("abcdefghijk", 11));
	check("slug empty rejects", !deeplink_slug_ok("", 0));
	check("slug uppercase rejects", !deeplink_slug_ok("Hello", 5));
	check("slug underscore rejects", !deeplink_slug_ok("a_b", 3));
	check("slug dot rejects", !deeplink_slug_ok("a.b", 3));

	/* --- happy paths ------------------------------------------------- */
	check("plain percent-decode", parses("volvelle://hello/open?path=notes%2Ftodo.md", "hello", "path: notes/todo.md\n"));
	check("+ is a literal plus (SD23)", parses("volvelle://hello/open?path=a+b", "hello", "path: a+b\n"));
	check("order insignificant, both keys kept", parses("volvelle://hello/open?b=2&a=1", "hello", "b: 2\na: 1\n"));
	check("empty value allowed", parses("volvelle://hello/open?cursor=", "hello", "cursor: \n"));
	check("unknown keys pass through verbatim", parses("volvelle://hello/open?zzz=%20q%20", "hello", "zzz:  q \n"));
	{
		/* UTF-8: é encoded as %C3%A9 decodes to valid two-byte UTF-8 */
		std::string want = "path: caf\xc3\xa9\n";
		check("multi-byte utf-8 decodes", parses("volvelle://hello/open?path=caf%C3%A9", "hello", want));
	}
	check("reserved keys pass to the ROM", parses("volvelle://hello/open?mode=edit&page=3", "hello", "mode: edit\npage: 3\n"));
	check("keys case-sensitive", parses("volvelle://hello/open?Path=a&path=b", "hello", "Path: a\npath: b\n"));

	/* --- pinned rejections ------------------------------------------- */
	{
		char slug[16], body[DEEPLINK_OPEN_MAX + 1];
		size_t blen;
		/* duplicate query key rejects (SD23) */
		check("duplicate key rejects", deeplink_parse("volvelle://hello/open?a=1&a=2", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_DUP);
		/* malformed percent-encoding */
		check("%zz rejects", deeplink_parse("volvelle://hello/open?a=%zz", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_PCT);
		check("%1 rejects", deeplink_parse("volvelle://hello/open?a=%1", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_PCT);
		check("trailing % rejects", deeplink_parse("volvelle://hello/open?a=x%", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_PCT);
		/* control chars (0x00-0x1f, 0x7f) */
		check("%0a newline rejects", deeplink_parse("volvelle://hello/open?a=%0a", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_CONTROL);
		check("%00 nul rejects", deeplink_parse("volvelle://hello/open?a=%00", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_CONTROL);
		check("%7f del rejects", deeplink_parse("volvelle://hello/open?a=%7f", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_CONTROL);
		check("%1f unit-separator rejects", deeplink_parse("volvelle://hello/open?a=%1f", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_CONTROL);
		/* invalid UTF-8 */
		check("lone %c3 rejects", deeplink_parse("volvelle://hello/open?a=%c3", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_UTF8);
		check("%ff rejects", deeplink_parse("volvelle://hello/open?a=%ff", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_UTF8);
		check("%c0%80 overlong rejects", deeplink_parse("volvelle://hello/open?a=%c0%80", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_UTF8);
		check("surrogate %ed%a0%80 rejects", deeplink_parse("volvelle://hello/open?a=%ed%a0%80", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_UTF8);
		/* fragment component rejects */
		check("fragment rejects", deeplink_parse("volvelle://hello/open?a=1#top", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_FRAGMENT);
		/* form violations */
		check("wrong scheme rejects", deeplink_parse("http://hello/open?a=1", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_SCHEME);
		check("no /open? rejects", deeplink_parse("volvelle://hello/peek?a=1", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_FORM);
		check("pair without = rejects", deeplink_parse("volvelle://hello/open?a", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_PAIR);
		check("empty pair rejects", deeplink_parse("volvelle://hello/open?a=1&&b=2", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_PAIR);
		check("empty key rejects", deeplink_parse("volvelle://hello/open?=v", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_EMPTYKEY);
		/* slug grammar inside the URI */
		check("uri uppercase slug rejects", deeplink_parse("volvelle://HELLO/open?a=1", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_SLUG);
		check("uri 11-char slug rejects", deeplink_parse("volvelle://abcdefghijk/open?a=1", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_SLUG);
		check("uri underscore slug rejects", deeplink_parse("volvelle://a_b/open?a=1", slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_SLUG);
		/* caps: key/value ≤ 255 bytes, body ≤ 2048 bytes */
		{
			std::string k(256, 'k'), v(256, 'v');
			std::string uri = "volvelle://hello/open?" + k + "=" + v;
			check("256-byte value rejects", deeplink_parse(uri.c_str(), slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_CAP);
		}
		{
			/* a 255-byte value is fine on its own */
			std::string v(255, 'v');
			std::string uri = "volvelle://hello/open?v=" + v;
			check("255-byte value parses", parses(uri.c_str(), "hello", "v: " + v + "\n"));
		}
		{
			/* many 255-byte values overshoot the 2048-byte body cap */
			std::string v(255, 'v');
			std::string uri = "volvelle://hello/open?";
			for(int i = 0; i < 10; i++) {
				if(i) uri += "&";
				uri += char('a' + i) + std::string("=") + v;
			}
			check("body > 2048 rejects", deeplink_parse(uri.c_str(), slug, sizeof slug, body, sizeof body, &blen) == DEEPLINK_ERR_CAP);
		}
	}

	printf("\n%s (%d/%d)\n", fails ? "FAIL" : "PASS", passed, total);
	return fails ? 1 : 0;
}
