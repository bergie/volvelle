/* Native conformance test for Factotum-backed RRCP node provisioning
 * (factotum-like.md §5): the owner device mints share grants from its
 * Factotum keyring (identity signing half + namespace salt), and a peer
 * provisioned with those tokens verifies them — the full mint → verify
 * path ShareAuthority/ProvisionedCaps run inside the node daemon.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Exit code 0 = all green. usage: rrcp-provision-native <scratch-root>
 */
#include "../src/factotum.h"

#include "Rrcp/Auth.h"
#include "Rrcp/Bytes.h"
#include "Rrcp/Error.h"

#include "microReticulum/Identity.h"

#include <cstdio>
#include <cstring>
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

static std::string
toHex(const Rrcp::Bytes &bytes)
{
	static const char *digits = "0123456789abcdef";
	std::string out;
	for(uint8_t b : bytes) {
		out.push_back(digits[b >> 4]);
		out.push_back(digits[b & 0x0f]);
	}
	return out;
}

int
main(int argc, char **argv)
{
	const char *root = argc > 1 ? argv[1] : ".";

	/* the owner's keyring material (the Factotum service would mint
	   these files on first boot) */
	uint8_t id[64], seed[32], salt[32];
	CHECK(factotum_keyring_identity(root, id) == 0, "owner identity from the keyring");
	CHECK(factotum_keyring_owner_seed(root, seed) == 0, "owner seed from the keyring");
	CHECK(factotum_keyring_salt(root, salt) == 0, "namespace salt from the keyring");

	/* the owner's RNS identity: the 64-byte private key loads into an
	   RNS identity whose public key anchors the grants */
	RNS::Identity owner;
	owner.load_private_key(RNS::Bytes(id, 64));
	RNS::Bytes ownerPub = owner.get_public_key();
	CHECK(ownerPub.size() == 64, "owner public key is 64 bytes");
	Rrcp::Bytes ownerHash = Rrcp::ownerHashFromPublicKey(
	    Rrcp::Bytes(ownerPub.data(), ownerPub.data() + ownerPub.size()));

	/* the peer: a second RNS identity (16-byte hash = the grantee) */
	RNS::Identity peer;
	RNS::Bytes peerHashRns = peer.hash();
	Rrcp::Bytes peerHash(peerHashRns.data(), peerHashRns.data() + peerHashRns.size());
	CHECK(peerHash.size() == 16, "peer identity hash is 16 bytes");

	/* the owner mints read + write grants on the notes share */
	try {
		Rrcp::ShareAuthority authority("notes",
		    Rrcp::Bytes(seed, seed + 32), ownerHash,
		    Rrcp::Bytes(salt, salt + 32));
		std::string readToken = authority.mint("read", peerHash);
		std::string writeToken = authority.mint("write", peerHash);
		CHECK(!readToken.empty() && !writeToken.empty(), "authority mints tokens");
		printf("rrcp-provision: read token %zu bytes, write token %zu bytes\n",
		    readToken.size(), writeToken.size());

		/* provision mode on the peer: parse --cap tokens, verify. The
		   ProvisionedCaps constructor fail-fasts through SharePolicy
		   (signature, namespace salt, grantee identity). */
		/* SharePolicy/ProvisionedCaps take the Ed25519 half (32 bytes),
		   exactly what Rrcp::Node strips from the 64-byte RNS key */
		Rrcp::Bytes ownerEdPub(ownerPub.data() + 32, ownerPub.data() + ownerPub.size());
		{
			Rrcp::ParsedCaps parsed = Rrcp::parseCaps(
			    {"read=" + readToken, "write=" + writeToken});
			CHECK(parsed.unlabeled.size() == 2, "caps parse into relations");
			Rrcp::ProvisionedCaps provisioned(ownerHash,
			    Rrcp::Bytes(salt, salt + 32), ownerEdPub, peerHash,
			    "notes", parsed.unlabeled);
			/* the provisioned node can re-emit the token for its jobs */
			std::string reMinted = provisioned.mint("read", peerHash);
			CHECK(reMinted == readToken, "provisioned node replays the token");
		}
		/* a tampered token is rejected at provisioning time */
		{
			std::string tampered = readToken;
			tampered[tampered.size() / 2] =
			    tampered[tampered.size() / 2] == 'A' ? 'B' : 'A';
			bool threw = false;
			try {
				Rrcp::ParsedCaps parsed = Rrcp::parseCaps({"read=" + tampered});
				Rrcp::ProvisionedCaps provisioned(ownerHash,
				    Rrcp::Bytes(salt, salt + 32), ownerEdPub, peerHash,
				    "notes", parsed.unlabeled);
				(void)provisioned;
			} catch(const Rrcp::Error &) {
				threw = true;
			}
			CHECK(threw, "tampered token fails closed");
		}
		/* the wrong namespace salt is rejected */
		{
			uint8_t wrongSalt[32];
			for(int i = 0; i < 32; i++) wrongSalt[i] = (uint8_t)(salt[i] ^ 0x5a);
			bool threw = false;
			try {
				Rrcp::ParsedCaps parsed = Rrcp::parseCaps({"read=" + readToken});
				Rrcp::ProvisionedCaps provisioned(ownerHash,
				    Rrcp::Bytes(wrongSalt, wrongSalt + 32), ownerEdPub,
				    peerHash, "notes", parsed.unlabeled);
				(void)provisioned;
			} catch(const Rrcp::Error &) {
				threw = true;
			}
			CHECK(threw, "wrong namespace salt fails closed");
		}
		/* a third party cannot replay the peer's grant */
		{
			RNS::Identity outsider;
			RNS::Bytes outsiderHashRns = outsider.hash();
				Rrcp::Bytes outsiderHash(outsiderHashRns.data(), outsiderHashRns.data() + outsiderHashRns.size());
			bool threw = false;
			try {
				Rrcp::ParsedCaps parsed = Rrcp::parseCaps({"read=" + readToken});
				Rrcp::ProvisionedCaps provisioned(ownerHash,
				    Rrcp::Bytes(salt, salt + 32), ownerEdPub,
				    outsiderHash, "notes", parsed.unlabeled);
				(void)provisioned;
			} catch(const Rrcp::Error &) {
				threw = true;
			}
			CHECK(threw, "grant does not transfer to another identity");
		}
	} catch(const Rrcp::Error &e) {
		printf("FAIL: rrcp error: %s\n", e.what());
		failures++;
	}

	/* the node daemon's provisioning glue reads the same keyring: the
	   owner seed hex and salt hex round-trip through the hex codec */
	{
		std::string seedHex = toHex(Rrcp::Bytes(seed, seed + 32));
		std::string saltHex = toHex(Rrcp::Bytes(salt, salt + 32));
		CHECK(seedHex.size() == 64, "owner seed hex is 64 chars");
		CHECK(saltHex.size() == 64, "namespace salt hex is 64 chars");
		Rrcp::Bytes back;
		CHECK(Rrcp::hexToBytes(seedHex, back) && back.size() == 32 &&
		    std::memcmp(back.data(), seed, 32) == 0, "seed hex round-trips");
	}

	for(int i = 0; i < 64; i++) id[i] = 0;
	for(int i = 0; i < 32; i++) seed[i] = salt[i] = 0;

	if(failures) {
		printf("rrcp-provision-native: %d FAILURES\n", failures);
		return 1;
	}
	printf("rrcp-provision-native: all green\n");
	return 0;
}
