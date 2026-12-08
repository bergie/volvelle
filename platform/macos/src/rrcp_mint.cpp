/* rrcp-mint: the out-of-band provisioning step for the RRCP node daemon
 * (factotum-like.md §4.5, RRCP SPEC §9.4). Reads the owner's Factotum
 * keyring and the peer's RNS identity, and prints a sys/rrcp/provision
 * file for the peer — the owner public key, the namespace salt, and the
 * read/write grants. Provisioning is deliberately a manual step: trust
 * anchors and the namespace salt never travel in-band.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * usage: rrcp-mint --hash <dataRoot>
 *        rrcp-mint <ownerRoot> <peerRoot> [share]
 */
#include "factotum.h"

#include "Rrcp/Auth.h"
#include "Rrcp/Bytes.h"

#include "microReticulum/Identity.h"
#include "microReticulum/Destination.h"
#include "microReticulum/Link.h"
#include "microReticulum/Log.h"

#include <cstdio>
#include <cstring>
#include <string>

static std::string
toHex(const uint8_t *bytes, size_t len)
{
	static const char *digits = "0123456789abcdef";
	std::string out;
	for(size_t i = 0; i < len; i++) {
		out.push_back(digits[bytes[i] >> 4]);
		out.push_back(digits[bytes[i] & 0x0f]);
	}
	return out;
}

static std::string
identityHashHex(const char *dataRoot)
{
	std::string path = std::string(dataRoot) + "/state/keyring/identity.key";
	FILE *f = fopen(path.c_str(), "rb");
	if(!f) return "";
	uint8_t key[64];
	size_t n = fread(key, 1, sizeof key, f);
	fclose(f);
	if(n != sizeof key) return "";
	RNS::Identity id;
	id.load_private_key(RNS::Bytes(key, sizeof key));
	RNS::Bytes hash = id.hash();
	for(int i = 0; i < 64; i++) key[i] = 0;
	return toHex(hash.data(), hash.size());
}

/* the data root's RRCP transport destination hash (32 hex): what the
 * peer's daemon dials (NodeOptions.peer is a destination hash, not an
 * identity hash) */
static std::string
transportDestHex(const char *dataRoot)
{
	std::string path = std::string(dataRoot) + "/state/keyring/identity.key";
	FILE *f = fopen(path.c_str(), "rb");
	if(!f) return "";
	uint8_t key[64];
	size_t n = fread(key, 1, sizeof key, f);
	fclose(f);
	if(n != sizeof key) return "";
	RNS::Identity id;
	id.load_private_key(RNS::Bytes(key, sizeof key));
	RNS::Destination dest(id, RNS::Type::Destination::IN,
	    RNS::Type::Destination::SINGLE, "rrcp", "transport");
	RNS::Bytes hash = dest.hash();
	for(int i = 0; i < 64; i++) key[i] = 0;
	return toHex(hash.data(), hash.size());
}

int
main(int argc, char **argv)
{
	/* stdout is the tool's output channel (hashes, provision lines):
	   microReticulum's own log chatter must never reach it */
	RNS::loglevel(RNS::LOG_ERROR);
	/* --hash / --dest: print the data root's identity / RRCP transport
	   destination hash */
	if(argc == 3 && !strcmp(argv[1], "--hash")) {
		std::string hash = identityHashHex(argv[2]);
		if(hash.empty()) {
			fprintf(stderr, "rrcp-mint: no identity in %s\n", argv[2]);
			return 1;
		}
		printf("%s\n", hash.c_str());
		return 0;
	}
	if(argc == 3 && !strcmp(argv[1], "--dest")) {
		std::string hash = transportDestHex(argv[2]);
		if(hash.empty()) {
			fprintf(stderr, "rrcp-mint: no identity in %s\n", argv[2]);
			return 1;
		}
		printf("%s\n", hash.c_str());
		return 0;
	}

	if(argc < 3) {
		fprintf(stderr,
		    "usage: rrcp-mint --hash <dataRoot>\n"
		    "       rrcp-mint --dest <dataRoot>\n"
		    "       rrcp-mint <ownerRoot> <peerRoot> [share]\n");
		return 1;
	}
	const char *ownerRoot = argv[1];
	const char *peerRoot = argv[2];
	std::string share = argc > 3 ? argv[3] : "notes";

	/* the peer must have booted once (its transport identity exists) */
	std::string peerHash = identityHashHex(peerRoot);
	if(peerHash.empty()) {
		fprintf(stderr, "rrcp-mint: no peer identity in %s\n", peerRoot);
		return 1;
	}

	uint8_t id[64], seed[32], salt[32];
	if(factotum_keyring_identity(ownerRoot, id) != 0) {
		fprintf(stderr, "rrcp-mint: cannot read the owner keyring in %s\n", ownerRoot);
		return 1;
	}
	if(factotum_keyring_owner_seed(ownerRoot, seed) != 0 ||
	    factotum_keyring_salt(ownerRoot, salt) != 0) {
		fprintf(stderr, "rrcp-mint: incomplete keyring in %s\n", ownerRoot);
		return 1;
	}

	RNS::Identity owner;
	owner.load_private_key(RNS::Bytes(id, sizeof id));
	RNS::Bytes ownerPub = owner.get_public_key();

	try {
		Rrcp::Bytes ownerHash = Rrcp::ownerHashFromPublicKey(
		    Rrcp::Bytes(ownerPub.data(), ownerPub.data() + ownerPub.size()));
		RNS::Bytes peerHashBytes;
		peerHashBytes.assignHex(peerHash.c_str());
		Rrcp::ShareAuthority authority(share,
		    Rrcp::Bytes(seed, seed + 32), ownerHash,
		    Rrcp::Bytes(salt, salt + 32));
		std::string readToken = authority.mint("read",
		    Rrcp::Bytes(peerHashBytes.data(), peerHashBytes.data() + peerHashBytes.size()));
		std::string writeToken = authority.mint("write",
		    Rrcp::Bytes(peerHashBytes.data(), peerHashBytes.data() + peerHashBytes.size()));

		/* the peer's provision file (sys/rrcp/provision): owner, salt,
		   grants — the peer line is appended by the provisioner */
		printf("owner=%s\n", toHex(ownerPub.data(), ownerPub.size()).c_str());
		printf("salt=%s\n", toHex(salt, 32).c_str());
		printf("read=%s\n", readToken.c_str());
		printf("write=%s\n", writeToken.c_str());
	} catch(const Rrcp::Error &e) {
		fprintf(stderr, "rrcp-mint: %s\n", e.what());
		return 1;
	}

	for(int i = 0; i < 64; i++) id[i] = 0;
	for(int i = 0; i < 32; i++) seed[i] = salt[i] = 0;
	return 0;
}
