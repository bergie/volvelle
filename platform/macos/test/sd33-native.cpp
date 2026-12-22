/* §2.7 policy layer (SD15, SD21, SD33): the grant function over a
 * provenance record. A rejection-focused fixture: known SHA-256
 * vectors, the provenance record (author stays null until E4), the
 * policy.conf grammar, the trust matrix (chrome / installed /
 * untrusted DEFAULTs), override precedence, and the destination
 * classifier (public only by DEFAULT; loopback, private LAN ranges,
 * and link-local metadata require an explicit grant; IPv4 octets
 * carry no leading zeros — violations are malformed, not a grant).
 */

extern "C" {
#include "policy.h"
}

#include <cassert>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <string>

/* stub the identity probe: the fixture runs identity-free */
extern "C" int volvelle_rns_host_identity_hash(char *out, size_t cap)
{
	(void)out; (void)cap;
	return -1;
}

static std::string
slurp(const std::string &path)
{
	FILE *f = fopen(path.c_str(), "rb");
	if(!f) return "<absent>";
	std::string out;
	int c;
	while((c = fgetc(f)) != EOF) out += (char)c;
	fclose(f);
	return out;
}

int
main(void)
{
	char hex[POLICY_SHA_HEX];

	/* SHA-256 known vectors */
	policy_sha256_hex((const unsigned char *)"", 0, hex);
	assert(strcmp(hex, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855") == 0);
	policy_sha256_hex((const unsigned char *)"abc", 3, hex);
	assert(strcmp(hex, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad") == 0);
	/* long input spanning many blocks, from the FIPS suite */
	policy_sha256_hex((const unsigned char *)
	    "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq", 56, hex);
	assert(strcmp(hex, "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1") == 0);

	/* provenance from a ROM file: the hash of the bytes, author null */
	system("rm -rf /tmp/sd33root && mkdir -p /tmp/sd33root/state");
	{
		FILE *f = fopen("/tmp/sd33root/rom.bin", "wb");
		assert(f);
		fputs("abc", f);
		fclose(f);
		f = fopen("/tmp/sd33root/app.rom", "wb");
		assert(f);
		fputs("installed-app-rom-bytes", f);
		fclose(f);
	}
	{
		struct PolicyProvenance p;
		assert(policy_provenance("/tmp/sd33root/rom.bin", "bergie", "dev0123", &p) == 0);
		assert(strcmp(p.rom_sha256, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad") == 0);
		assert(p.author[0] == '\0' && "author stays null until E4");
		assert(strcmp(p.user, "bergie") == 0);
		assert(strcmp(p.device, "dev0123") == 0);
	}
	/* device id: deterministic per root in the identity-free case */
	{
		char a[33], b[33];
		assert(policy_device_id("/tmp/sd33root", a, sizeof a) == 0);
		assert(policy_device_id("/tmp/sd33root", b, sizeof b) == 0);
		assert(strcmp(a, b) == 0 && strlen(a) == 32);
		assert(policy_device_id("/tmp/sd33other", hex, sizeof hex) == 0);
		assert(strcmp(a, hex) != 0 && "distinct installs, distinct device ids");
	}

	/* policy.conf: valid, malformed, unknown-cap lines */
	{
		FILE *f = fopen("/tmp/sd33root/state/policy.conf", "w");
		assert(f);
		fputs("# comment\n", f);
		fputs("\n", f);
		fputs("grant rom=ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad cap=transport-local,factotum\n", f);
		fputs("grant rom=ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad cap=bogus\n", f);
		fputs("nope rom=x cap=y\n", f);
		fputs("grant rom=short cap=sys\n", f);
		fclose(f);
	}
	assert(policy_load("/tmp/sd33root") >= 1);

	/* the trust matrix */
	{
		struct PolicyProvenance granted, app;
		struct PolicyGrants g;
		assert(policy_provenance("/tmp/sd33root/rom.bin", "bergie", "dev0123", &granted) == 0);
		assert(policy_provenance("/tmp/sd33root/app.rom", "bergie", "dev0123", &app) == 0);
		/* system chrome: everything */
		policy_resolve(&app, "launcher", 1, &g);
		assert(g.sys_view == POLICY_GRANT && g.transport == POLICY_GRANT
		    && g.factotum == POLICY_GRANT && g.snarf == POLICY_GRANT);
		policy_resolve(&app, "status", 1, &g);
		assert(g.factotum == POLICY_GRANT);
		policy_resolve(&app, "lock", 1, &g);
		assert(g.factotum == POLICY_GRANT);
		/* an installed app: the capability DEFAULTs (the launch is the grant) */
		policy_resolve(&app, "notes", 1, &g);
		assert(g.sys_view == POLICY_DEFAULT && g.transport == POLICY_DEFAULT
		    && g.factotum == POLICY_DENY && g.snarf == POLICY_DEFAULT);
		/* a ROM outside the install flow: isolated by DEFAULT (SD15) */
		policy_resolve(&app, "downloaded", 0, &g);
		assert(g.sys_view == POLICY_DENY && g.transport == POLICY_DENY
		    && g.factotum == POLICY_DENY && g.snarf == POLICY_DENY);
		/* the explicit grant extends the DEFAULTs for its hash (the
		   policy.conf above grants the granted ROM's hash) */
		policy_resolve(&granted, "downloaded", 0, &g);
		assert(g.transport == POLICY_GRANT && "transport-local implies the verb");
		assert(g.factotum == POLICY_GRANT);
		assert(g.sys_view == POLICY_DENY && "ungranted caps stay denied");
		/* explicit deny wins over grant: rewrite the conf with a deny */
		{
			FILE *f = fopen("/tmp/sd33root/state/policy.conf", "w");
			assert(f);
			fputs("grant rom=ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad cap=transport,sys\n", f);
			fputs("deny rom=ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad cap=transport\n", f);
			fclose(f);
		}
		assert(policy_load("/tmp/sd33root") >= 2);
		policy_resolve(&granted, "downloaded", 0, &g);
		assert(g.transport == POLICY_DENY && "deny wins");
		assert(g.sys_view == POLICY_GRANT);
	}

	/* the destination classifier (SD33) */
	assert(policy_dest_local("example.com") == 0);
	assert(policy_dest_local("localhost") == 1);
	assert(policy_dest_local("127.0.0.1") == 1);
	assert(policy_dest_local("10.0.0.1") == 1);
	assert(policy_dest_local("172.16.5.4") == 1);
	assert(policy_dest_local("172.31.255.255") == 1);
	assert(policy_dest_local("172.32.0.1") == 0);
	assert(policy_dest_local("192.168.1.1") == 1);
	assert(policy_dest_local("169.254.169.254") == 1);
	assert(policy_dest_local("8.8.8.8") == 0);
	assert(policy_dest_local("203.0.113.7") == 0);
	assert(policy_dest_local("[::1]") == 1);
	assert(policy_dest_local("[fe80::1]") == 1);
	assert(policy_dest_local("[fd00::5]") == 1);
	assert(policy_dest_local("[2606:4700::6810:84e5]") == 0);
	assert(policy_dest_local("::ffff:127.0.0.1") == 1);
	/* the grammar: IPv4 octets carry no leading zeros — malformed */
	assert(policy_dest_local("01.2.3.4") == -1);
	assert(policy_dest_local("256.1.1.1") == -1);
	assert(policy_dest_local("1.2.3") == -1);
	assert(policy_dest_local("") == -1);
	assert(policy_dest_local("10.0.0.01") == -1);

	system("rm -rf /tmp/sd33root /tmp/sd33other");
	puts("PASS sd33-native");
	return 0;
}
