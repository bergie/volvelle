/* Native conformance test for the Factotum service (factotum-like.md):
 * the synthetic factotum/ VFS semantics and the implemented proto
 * registry — ed25519 sign/verify in all three modes, dacar attenuate/
 * verify, aead encrypt/decrypt — driven through the same UxnSynthetic
 * vtable the core File device uses.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Exit code 0 = all green. usage: factotum-native <scratch-root>
 */
#include "../src/factotum.h"
#include "../src/core/uxn2_core.h"

#include "Ed25519.h"

#include <cassert>
#include <cstdio>
#include <cstring>
#include <cstdint>
#include <string>
#include <vector>
#include <sys/stat.h>

static int failures;

#define CHECK(cond, msg)                                                     \
	do {                                                                 \
		if (!(cond)) {                                               \
			printf("FAIL: %s\n", msg);                           \
			failures++;                                          \
		}                                                            \
	} while (0)

static const UxnSynthetic *ft;
static void *handle;

/* one File-device op through the vtable */
static std::string
pathOf(const std::string &sid, const char *leaf)
{
	return "factotum/" + sid + "/" + leaf;
}

static std::vector<uint8_t>
readAll(const char *path, unsigned len)
{
	std::vector<uint8_t> out(len, 0);
	unsigned n = ft->read(handle, path, out.data(), len);
	out.resize(n);
	return out;
}

static std::string
readText(const char *path, unsigned len)
{
	auto bytes = readAll(path, len);
	return std::string(bytes.begin(), bytes.end());
}

static bool
writeBytes(const std::string &path, const std::vector<uint8_t> &bytes, bool append)
{
	return ft->write(handle, path.c_str(), bytes.data(), (unsigned)bytes.size(), append ? 0x01 : 0x00) == bytes.size();
}

static bool
writeText(const std::string &path, const std::string &text, bool append)
{
	std::vector<uint8_t> bytes(text.begin(), text.end());
	return writeBytes(path, bytes, append);
}

static std::vector<uint8_t>
operator"" _b(const char *s, size_t n)
{
	return std::vector<uint8_t>((const uint8_t *)s, (const uint8_t *)s + n);
}

static std::vector<uint8_t>
unhexVec(const std::string &s)
{
	std::vector<uint8_t> out;
	for(size_t i = 0; i + 1 < s.size(); i += 2) {
		auto hi = (uint8_t)(strchr("0123456789abcdef", s[i]) - "0123456789abcdef");
		auto lo = (uint8_t)(strchr("0123456789abcdef", s[i + 1]) - "0123456789abcdef");
		out.push_back((uint8_t)((hi << 4) | lo));
	}
	return out;
}

int
main(int argc, char **argv)
{
	const char *root = argc > 1 ? argv[1] : ".";
	handle = factotum_new(root);
	ft = factotum_vtable();
	CHECK(handle != NULL, "service created");

	/* ---- ctl listing (§3.1) -------------------------------------- */
	unsigned size = 0; int dir = 0;
	CHECK(ft->stat(handle, "factotum/ctl", &size, &dir) == 0 && size > 0, "ctl stats");
	std::string ctl = readText("factotum/ctl", 512);
	CHECK(ctl.find("proto=ed25519 role=sign user=") != std::string::npos, "ctl lists ed25519 sign");
	CHECK(ctl.find("proto=ed25519 role=verify\n") != std::string::npos, "ctl lists ed25519 verify");
	CHECK(ctl.find("proto=dacar role=attenuate user=") != std::string::npos, "ctl lists dacar attenuate");
	CHECK(ctl.find("user=") != std::string::npos &&
	    ctl.find("user=") + 5 + 32 <= ctl.find("\n", ctl.find("user=")),
	    "the user attribute is a 32-hex identity hash");
	/* the identity was minted and persisted (or already existed) */
	{
		struct stat st;
		std::string idPath = std::string(root) + "/sys/rns/identity.key";
		CHECK(stat(idPath.c_str(), &st) == 0 && st.st_size == 64, "identity.key is 64 bytes");
	}

	/* ---- clone + ed25519 sign (mode=digest, §4.1) ----------------- */
	std::string c0 = readText("factotum/clone", 8);
	CHECK(c0 == "00\n", "clone returns 00");
	std::string ctl0 = pathOf("00", "ctl"), data0 = pathOf("00", "data");
	CHECK(writeText(ctl0, "start proto=ed25519 role=sign mode=digest user=user\n", false), "start write accepted");
	CHECK(readText(ctl0.c_str(), 32) == "ok\n", "start status ok");

	std::vector<uint8_t> digest(32);
	for(int i = 0; i < 32; i++) digest[i] = (uint8_t)i;
	CHECK(writeBytes(data0, digest, false), "digest written");
	auto sig = readAll(data0.c_str(), 64);
	CHECK(sig.size() == 64, "signature is 64 bytes");
	CHECK(readAll(data0.c_str(), 64).empty(), "data read exhausts (EOF)");
	CHECK(readText(ctl0.c_str(), 32) == "ok\n", "sign status ok");

	/* deterministic Ed25519: the same digest signs identically */
	CHECK(writeBytes(data0, digest, false), "digest rewritten");
	auto sig2 = readAll(data0.c_str(), 64);
	CHECK(sig == sig2, "Ed25519 is deterministic");

	/* ---- verify with the persisted identity's public key ---------- */
	uint8_t idKey[64];
	FILE *f = fopen((std::string(root) + "/sys/rns/identity.key").c_str(), "rb");
	assert(f && fread(idKey, 1, 64, f) == 64);
	fclose(f);
	uint8_t edPub[32];
	Ed25519::derivePublicKey(edPub, idKey + 32);
	std::string pubHex;
	for(int i = 0; i < 32; i++) {
		char b[3];
		snprintf(b, sizeof b, "%02x", edPub[i]);
		pubHex += b;
	}

	std::string c1 = readText("factotum/clone", 8);
	CHECK(c1 == "01\n", "second clone returns 01");
	std::string ctl1 = pathOf("01", "ctl"), data1 = pathOf("01", "data");
	CHECK(writeText(ctl1, "start proto=ed25519 role=verify mode=digest pub=" + pubHex + "\n", false), "verify start");
	CHECK(readText(ctl1.c_str(), 32) == "ok\n", "verify start ok");
	std::vector<uint8_t> signedDigest = sig;
	signedDigest.insert(signedDigest.end(), digest.begin(), digest.end());
	CHECK(writeBytes(data1, signedDigest, false), "sig+digest written");
	CHECK(readAll(data1.c_str(), 16).empty(), "verify output is 0 bytes");
	CHECK(readText(ctl1.c_str(), 32) == "ok\n", "verify ok");

	/* tampered signature -> err bad-sig */
	std::vector<uint8_t> tampered = signedDigest;
	tampered[3] ^= 0x40;
	CHECK(writeText(ctl1, "reset\n", false), "reset");
	CHECK(writeBytes(data1, tampered, false), "tampered input written");
	CHECK(readAll(data1.c_str(), 16).empty(), "tampered verify output empty");
	CHECK(readText(ctl1.c_str(), 32) == "err bad-sig\n", "tampered verify is err bad-sig");

	/* ---- mode=stream: chunked writes hash to one digest ----------- */
	CHECK(writeText(ctl1, "start proto=ed25519 role=sign mode=stream\n", false), "stream start");
	std::vector<uint8_t> msg;
	for(int i = 0; i < 100; i++) msg.push_back((uint8_t)('a' + (i % 26)));
	std::vector<uint8_t> first(msg.begin(), msg.begin() + 40), second(msg.begin() + 40, msg.end());
	CHECK(writeBytes(data1, first, false) && writeBytes(data1, second, true), "stream chunks appended");
	auto streamSig = readAll(data1.c_str(), 64);
	CHECK(streamSig.size() == 64, "stream signature is 64 bytes");
	/* stream verify */
	CHECK(writeText(ctl1, "start proto=ed25519 role=verify mode=stream pub=" + pubHex + "\n", false), "stream verify start");
	std::vector<uint8_t> sv = streamSig;
	sv.insert(sv.end(), msg.begin(), msg.end());
	CHECK(writeBytes(data1, sv, false), "stream verify input");
	CHECK(readText(ctl1.c_str(), 32) == "ok\n", "stream verify ok");

	/* ---- mode=raw: signature over the message itself -------------- */
	CHECK(writeText(ctl1, "start proto=ed25519 role=sign mode=raw\n", false), "raw start");
	CHECK(writeBytes(data1, msg, false), "raw message written");
	auto rawSig = readAll(data1.c_str(), 64);
	CHECK(rawSig.size() == 64, "raw signature is 64 bytes");
	CHECK(writeText(ctl1, "start proto=ed25519 role=verify mode=raw pub=" + pubHex + "\n", false), "raw verify start");
	std::vector<uint8_t> rv = rawSig;
	rv.insert(rv.end(), msg.begin(), msg.end());
	CHECK(writeBytes(data1, rv, false), "raw verify input");
	CHECK(readText(ctl1.c_str(), 32) == "ok\n", "raw verify ok");
	/* raw over >4096 bytes -> err bad-length */
	CHECK(writeText(ctl1, "start proto=ed25519 role=sign mode=raw\n", false), "raw oversize start");
	std::vector<uint8_t> big(5000, 0x41);
	CHECK(writeBytes(data1, big, false), "oversize write");
	CHECK(readAll(data1.c_str(), 16).empty(), "oversize produces no output");
	CHECK(readText(ctl1.c_str(), 32) == "err bad-length\n", "raw oversize is err bad-length");

	/* ---- error paths (§3.3) --------------------------------------- */
	CHECK(writeText(ctl1, "start proto=nope role=sign\n", false), "unknown proto start");
	CHECK(readText(ctl1.c_str(), 32) == "err bad-proto\n", "unknown proto is err bad-proto");
	CHECK(writeText(ctl1, "start proto=ed25519 role=sign mode=digest\n", false), "digest start");
	std::vector<uint8_t> shortDigest(16, 1);
	CHECK(writeBytes(data1, shortDigest, false), "short digest written");
	CHECK(readAll(data1.c_str(), 64).empty(), "short digest produces no output");
	CHECK(readText(ctl1.c_str(), 32) == "err bad-length\n", "short digest is err bad-length");
	/* data before start -> err state */
	std::string c2 = readText("factotum/clone", 8);
	std::string data2 = pathOf("02", "data"), ctl2 = pathOf("02", "ctl");
	CHECK(writeBytes(data2, digest, false) == 0, "data before start fails");
	CHECK(readText(ctl2.c_str(), 32) == "err state\n", "data before start is err state");
	/* unknown user -> err cap-denied */
	CHECK(writeText(ctl2, "start proto=ed25519 role=sign mode=digest user=someone-else\n", false), "start other user");
	CHECK(writeBytes(data2, digest, false), "digest for other user");
	CHECK(readAll(data2.c_str(), 64).empty(), "other user produces no output");
	CHECK(readText(ctl2.c_str(), 32) == "err cap-denied\n", "other user is err cap-denied");
	/* close frees the slot */
	CHECK(writeText(ctl2, "close\n", false), "close written");
	CHECK(readText(ctl2.c_str(), 32).empty(), "closed session reads EOF");
	CHECK(ft->stat(handle, "factotum/02/data", &size, &dir) != 0, "closed session is gone");

	/* ---- proto=dacar attenuate + verify (§4.2) --------------------- */
	std::string issuerHex = ctl.substr(ctl.find("user=") + 5, 32);
	std::string audienceHex;
	for(int i = 0; i < 16; i++) {
		char b[3];
		snprintf(b, sizeof b, "%02x", (idKey[i] ^ 0x5a) & 0xff);
		audienceHex += b;
	}
	CHECK(writeText(ctl1, "start proto=dacar role=attenuate scope=notes audience=" + audienceHex + "\n", false), "attenuate start");
	CHECK(readText(ctl1.c_str(), 32) == "ok\n", "attenuate start ok");
	auto token = readAll(data1.c_str(), 4096);
	CHECK(!token.empty(), "attenuate emits a token");
	std::string attStatus = readText(ctl1.c_str(), 128);
	CHECK(attStatus.find("issuer=" + issuerHex) != std::string::npos, "attenuate status names the issuer");
	CHECK(attStatus.find("subject=" + audienceHex) != std::string::npos, "attenuate status names the subject");

	CHECK(writeText(ctl1, "start proto=dacar role=verify\n", false), "dacar verify start");
	CHECK(writeBytes(data1, token, false), "token written");
	auto verifyOut = readAll(data1.c_str(), 64);
	CHECK(verifyOut.empty(), "dacar verify output is 0 bytes");
	std::string vStatus = readText(ctl1.c_str(), 128);
	CHECK(vStatus.rfind("ok issuer=", 0) == 0, "dacar verify ok");
	CHECK(vStatus.find("subject=" + audienceHex) != std::string::npos, "dacar verify names the subject");
	/* a tampered token -> err bad-sig */
	std::vector<uint8_t> badToken = token;
	badToken[2] ^= 0x11;
	CHECK(writeText(ctl1, "start proto=dacar role=verify\n", false), "dacar verify restart");
	CHECK(writeBytes(data1, badToken, false), "tampered token written");
	CHECK(readAll(data1.c_str(), 16).empty(), "tampered token output empty");
	CHECK(readText(ctl1.c_str(), 32) == "err bad-sig\n", "tampered token is err bad-sig");

	/* ---- proto=aead encrypt/decrypt (§4.4) ------------------------- */
	CHECK(writeText(ctl1, "start proto=aead role=encrypt store=context/ring\n", false), "aead encrypt start");
	CHECK(readText(ctl1.c_str(), 32) == "ok\n", "aead encrypt start ok");
	std::vector<uint8_t> secret;
	for(int i = 0; i < 48; i++) secret.push_back((uint8_t)(i * 7 + 3));
	CHECK(writeBytes(data1, secret, false), "plaintext written");
	auto blob = readAll(data1.c_str(), 4096);
	CHECK(blob.size() > 48 + 16 && blob.size() < 48 + 16 + 64, "blob is a bounded header + ciphertext + tag");
	CHECK(std::memcmp(blob.data(), "VLT1", 4) == 0, "blob carries the magic");
	CHECK(std::memcmp(blob.data() + 4, "\x01", 1) == 0, "blob declares suite 0x01");
	/* the store name is in the header */
	CHECK(std::memcmp(blob.data() + 6, "context/ring", 12) == 0, "blob names the store");

	CHECK(writeText(ctl1, "start proto=aead role=decrypt store=context/ring\n", false), "aead decrypt start");
	CHECK(writeBytes(data1, blob, false), "blob written");
	auto plain = readAll(data1.c_str(), 4096);
	CHECK(plain == secret, "aead round trip restores the plaintext");
	/* tampered ciphertext -> err decrypt-failed */
	std::vector<uint8_t> badBlob = blob;
	badBlob[blob.size() - 20] ^= 0x01;
	CHECK(writeText(ctl1, "start proto=aead role=decrypt store=context/ring\n", false), "decrypt restart");
	CHECK(writeBytes(data1, badBlob, false), "tampered blob written");
	CHECK(readAll(data1.c_str(), 16).empty(), "tampered blob output empty");
	CHECK(readText(ctl1.c_str(), 32) == "err decrypt-failed\n", "tampered blob is err decrypt-failed");
	/* wrong store key -> err decrypt-failed */
	CHECK(writeText(ctl1, "start proto=aead role=decrypt store=context/counters\n", false), "wrong-store decrypt start");
	CHECK(writeBytes(data1, blob, false), "blob written for wrong store");
	CHECK(readAll(data1.c_str(), 16).empty(), "wrong-store output empty");
	CHECK(readText(ctl1.c_str(), 32) == "err decrypt-failed\n", "wrong store is err decrypt-failed");
	/* associated data: context binding */
	CHECK(writeText(ctl1, "start proto=aead role=encrypt store=context/ring context=cafe\n", false), "encrypt with context");
	CHECK(writeBytes(data1, secret, false), "plaintext with context");
	auto blob2 = readAll(data1.c_str(), 4096);
	CHECK(blob2 != blob, "bound context changes the blob");
	CHECK(writeText(ctl1, "start proto=aead role=decrypt store=context/ring context=cafe\n", false), "decrypt with matching context");
	CHECK(writeBytes(data1, blob2, false), "context blob written");
	CHECK(readAll(data1.c_str(), 4096) == secret, "context round trip restores");
	CHECK(writeText(ctl1, "start proto=aead role=decrypt store=context/ring\n", false), "decrypt without the context");
	CHECK(writeBytes(data1, blob2, false), "context blob for unbound decrypt");
	CHECK(readAll(data1.c_str(), 16).empty(), "unbound decrypt output empty");
	CHECK(readText(ctl1.c_str(), 32) == "err decrypt-failed\n", "unbound decrypt fails");
	/* the master key persisted */
	{
		struct stat st;
		std::string mkPath = std::string(root) + "/sys/factotum/master.key";
		CHECK(stat(mkPath.c_str(), &st) == 0 && st.st_size == 32, "master.key is 32 bytes");
	}

	/* ---- clone reads never clobber the listing -------------------- */
	std::string ctlAgain = readText("factotum/ctl", 512);
	CHECK(ctlAgain == ctl, "ctl listing is stable after session traffic");

	/* ---- the keyring (factotum.h free functions) ------------------ */
	{
		uint8_t id1[64], id2[64], seed[32], salt1[32], salt2[32];
		CHECK(factotum_keyring_identity(root, id1) == 0, "keyring identity loads");
		CHECK(factotum_keyring_identity(root, id2) == 0, "keyring identity re-loads");
		CHECK(std::memcmp(id1, id2, 64) == 0, "identity is stable across loads");
		CHECK(factotum_keyring_owner_seed(root, seed) == 0, "owner seed loads");
		CHECK(std::memcmp(seed, id1 + 32, 32) == 0, "owner seed is the identity's signing half");
		CHECK(factotum_keyring_salt(root, salt1) == 0, "namespace salt loads");
		CHECK(factotum_keyring_salt(root, salt2) == 0, "namespace salt re-loads");
		CHECK(std::memcmp(salt1, salt2, 32) == 0, "namespace salt is stable across loads");
		struct stat st;
		std::string saltPath = std::string(root) + "/sys/factotum/ns.salt";
		CHECK(stat(saltPath.c_str(), &st) == 0 && st.st_size == 32, "ns.salt is 32 bytes");
		CHECK((st.st_mode & 0777) == 0600, "ns.salt is 0600");
		std::string idPath = std::string(root) + "/sys/rns/identity.key";
		CHECK(stat(idPath.c_str(), &st) == 0 && (st.st_mode & 0777) == 0600, "identity.key is 0600");
		CHECK(factotum_keyring_identity(NULL, id1) == -1, "keyring rejects a null root");
		/* a second data root mints distinct material */
		std::string other = std::string(root) + "-other";
		mkdir(other.c_str(), 0755);
		uint8_t id3[64], salt3[32];
		CHECK(factotum_keyring_identity(other.c_str(), id3) == 0, "second root mints an identity");
		CHECK(std::memcmp(id1, id3, 64) != 0, "distinct roots mint distinct identities");
		CHECK(factotum_keyring_salt(other.c_str(), salt3) == 0, "second root mints a salt");
		CHECK(std::memcmp(salt1, salt3, 32) != 0, "distinct roots mint distinct salts");
		for(int i = 0; i < 64; i++) id1[i] = id2[i] = id3[i] = 0;
		for(int i = 0; i < 32; i++) seed[i] = salt1[i] = salt2[i] = salt3[i] = 0;
	}

	factotum_free(handle);
	if(failures) {
		printf("factotum-native: %d FAILURES\n", failures);
		return 1;
	}
	printf("factotum-native: all green\n");
	return 0;
}
