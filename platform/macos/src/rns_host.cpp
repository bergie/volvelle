/* Host-side Reticulum instance: C++ implementation of rns_host.h.
 * SPDX-License-Identifier: EUPL-1.2
 */
#include "rns_host.h"
#include "volvelle_env.h"

#include "microReticulum.h"
#include "microReticulum/Destination.h"
#include "microReticulum/Identity.h"
#include "microReticulum/Reticulum.h"
#include "microReticulum/Interfaces/LocalInterface.h"
#include "microReticulum/Transport.h"
#include "UDPInterface.h"
#include "microStore/FileSystem.h"
#include "microStore/Adapters/PosixFileSystem.h"
#include "microStore/Adapters/UniversalFileSystem.h"

#include <cstdio>
#include <cstring>
#include <ctime>
#include <memory>
#include <string>
#include <vector>
#include <cerrno>
#include <fcntl.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>

namespace {

struct HostRns {
	RNS::Reticulum reticulum{RNS::Type::NONE};
	RNS::Identity identity{RNS::Type::NONE};
	RNS::Destination destination{RNS::Type::NONE};
	bool running = false;
	int destinations = 0;
};

HostRns hostRns;

// the loopback port the shared instance serves; the Python reference's
// Reticulum.local_interface_port default
static const int SHARED_INSTANCE_PORT = 37428;

static int sharedInstancePort()
{
	const char *env = getenv("VOLVELLE_SHARED_INSTANCE_PORT");
	return env && *env ? atoi(env) : SHARED_INSTANCE_PORT;
}

/* Try to join an already-running shared Reticulum instance on the
 * loopback. Returns true (with the client interface registered) when the
 * instance answered; a failed attempt is fully torn down so the caller
 * can fall through to the flock election. */
static bool attachSharedInstance()
{
	RNS::Interface client(new RNS::Interfaces::LocalClientInterface("Local shared instance", sharedInstancePort()));
	// register FIRST so the transport owns a reference: an unregistered
	// handle would destroy the interface (closing the socket) on return
	RNS::Transport::register_interface(client);
	if (!client.start()) {
		// nothing listening: unwind the registration and let the election
		// decide the owner
		RNS::Transport::deregister_interface(client);
		client.stop();
		return false;
	}
	// the initiator flags itself as connected-to-shared-instance, which
	// makes the Reticulum loop skip transport/persistence jobs (the port
	// models Python's client semantics)
	fprintf(stderr, "[rns] attached to a running shared instance on 127.0.0.1:%d\n", sharedInstancePort());
	return true;
}

// transport election (docs/platform_macos.md §19): the process that
// holds the flock on <dataRoot>/sys/rns/transport.lock owns the
// Reticulum transport for that data root. Held for the process
// lifetime; the kernel releases it on exit, so the next instance wins
// the election automatically.
static int transportLockFd = -1;

static bool acquireTransportLock(const char *storageRoot)
{
	char lockPath[512];
	snprintf(lockPath, sizeof lockPath, "%s/transport.lock", storageRoot);
	int fd = open(lockPath, O_RDWR | O_CREAT | O_CLOEXEC, 0600);
	if (fd < 0) {
		fprintf(stderr, "[rns] cannot open %s: %s\n", lockPath, strerror(errno));
		return false;
	}
	if (flock(fd, LOCK_EX | LOCK_NB) != 0) {
		fprintf(stderr, "[rns] transport owned by another instance (%s); running standalone\n", lockPath);
		close(fd);
		return false;
	}
	transportLockFd = fd;
	return true;
}

long long unixSeconds()
{
	struct timeval tv;
	if (gettimeofday(&tv, 0) != 0) {
		return -1;
	}
	return (long long)tv.tv_sec;
}

// One UDP leg: localPort -> remotePort on 127.0.0.1.
static void addUdpLeg(int localPort, int remotePort)
{
	RNS::Interface udp{RNS::Type::NONE};
	UDPInterface *impl = new UDPInterface();
	impl->configure("127.0.0.1", localPort, "127.0.0.1", remotePort);
	udp = impl;
	udp.mode(RNS::Type::Interface::MODE_GATEWAY);
	RNS::Transport::register_interface(udp);
	udp.start();
}

} // namespace

/* --- announce intake (SPEC §5, comms.md §2.4) ---------------------------- */

/* Passive intake: every announce the node hears updates the host's
 * heard table (bounded LRU, DEFAULT 768 rows), persisted under the
 * transport's state root (host-internal, staged + renamed). It writes
 * no notification and never wakes a suspended VM. The owning comms
 * bundle's ROM-visible contacts/heard.tsv feeds from here when that
 * bundle exists; until then the table stays host-internal. */
struct HeardRow {
	std::string dest, name, pubkey;
	long long lastHeard = 0;
	int hops = -1;
};
static std::vector<HeardRow> heardTable;
static char heardPath[512];
static const size_t HEARD_CAP = 768;

static void heardPersist(void)
{
	if (!heardPath[0]) return;
	char tmp[560];
	snprintf(tmp, sizeof tmp, "%s.tmp", heardPath);
	FILE *f = fopen(tmp, "wb");
	if (!f) return;
	chmod(tmp, 0600);
	for (const HeardRow &r : heardTable) {
		fprintf(f, "%s\t%s\t%s\t%s\t%lld\t%s\theard\n",
			r.dest.c_str(), "", r.name.c_str(), r.pubkey.c_str(),
			r.lastHeard, r.hops >= 0 ? std::to_string(r.hops).c_str() : "");
	}
	fclose(f);
	rename(tmp, heardPath);
}

extern "C" long long volvelle_rns_host_heard_rows(void)
{
	return (long long)heardTable.size();
}

static void hearAnnounce(const RNS::Bytes &destHash, const RNS::Identity &announced,
			 const RNS::Bytes &appData, int hops)
{
	HeardRow row;
	row.dest = destHash.toHex();
	if (row.dest.empty()) return;
	if (appData.size() > 0) {
		// the announce's display name: printable ASCII/UTF-8, bounded
		const uint8_t *d = appData.data();
		size_t n = appData.size() < 64 ? appData.size() : 64;
		for (size_t i = 0; i < n; i++)
			if (d[i] >= 0x20 && d[i] != 0x7f) row.name += (char)d[i];
	}
	try {
		row.pubkey = announced.get_public_key().toHex();
	} catch (...) {
	}
	row.hops = hops;
	struct timeval tv;
	gettimeofday(&tv, 0);
	row.lastHeard = (long long)tv.tv_sec;

	// one row per (destination) — refresh last-heard in place, else
	// append; the LRU cap evicts oldest-heard first
	for (HeardRow &r : heardTable) {
		if (r.dest == row.dest) {
			r.lastHeard = row.lastHeard;
			if (!row.name.empty()) r.name = row.name;
			if (!row.pubkey.empty()) r.pubkey = row.pubkey;
			if (row.hops >= 0) r.hops = row.hops;
			heardPersist();
			return;
		}
	}
	heardTable.push_back(row);
	if (heardTable.size() > HEARD_CAP) {
		// oldest-heard eviction
		size_t oldest = 0;
		for (size_t i = 1; i < heardTable.size(); i++)
			if (heardTable[i].lastHeard < heardTable[oldest].lastHeard) oldest = i;
		heardTable.erase(heardTable.begin() + oldest);
	}
	heardPersist();
}

namespace {
class HostAnnounceHandler : public RNS::AnnounceHandler {
public:
	// the classic callback: hop count unknown (the rich variant below
	// carries the packet; the base's default dispatch lands here only
	// when the richer overload is not taken)
	void received_announce(const RNS::Bytes &destination_hash, const RNS::Identity &announced_identity,
			       const RNS::Bytes &app_data) override {
		hearAnnounce(destination_hash, announced_identity, app_data, -1);
	}
	void received_announce(const RNS::Bytes &destination_hash, const RNS::Identity &announced_identity,
			       const RNS::Bytes &app_data, const RNS::Packet &packet) override {
		hearAnnounce(destination_hash, announced_identity, app_data,
			     (int)packet.hops());
	}
};
} // namespace

static std::shared_ptr<HostAnnounceHandler> announceHandler;
extern "C" int volvelle_rns_host_start(int localPort, int remotePort, const char *storageRoot, const char *keyringRoot)
{
	if (hostRns.running) {
		return 0;
	}
	if (getenv("VOLVELLE_RNS_DEBUG")) {
		fprintf(stderr, "[rns] start: port=%d root=%s\n", localPort, storageRoot ? storageRoot : "(ephemeral)");
	}
	try {
		char storageBuf[512];
		char keyringBuf[512];
		char tmpBuf[128];
		const bool persistent = storageRoot && *storageRoot;
		if (persistent) {
			// host-owned storage: <data root>/sys/rns — private, never
			// mounted into ROM working roots (docs/platform_macos.md)
			// create the path with parents (a fresh data root has no sys/)
			{
				char tmp[512];
				snprintf(tmp, sizeof tmp, "%s", storageRoot);
				for (char *p = tmp + 1; *p; p++) {
					if (*p == '/') {
						*p = '\0';
						mkdir(tmp, 0700);
						*p = '/';
					}
				}
			}
			if (mkdir(storageRoot, 0700) != 0 && errno != EEXIST) {
				fprintf(stderr, "[rns] cannot create storage root %s\n", storageRoot);
				return -1;
			}
		} else {
			// ephemeral: a throwaway /tmp directory, cleaned on exit
			snprintf(tmpBuf, sizeof tmpBuf, "/tmp/volvelle-rns-%ld", (long)getpid());
			storageRoot = tmpBuf;
			mkdir(storageRoot, 0700);
		}
		snprintf(storageBuf, sizeof storageBuf, "%s", storageRoot);
		// the keyring (identity, master, salt) is host-internal storage:
		// physically outside every ROM-visible tree (SPEC.md §3) — the
		// caller passes it beside the rns working dir
		snprintf(keyringBuf, sizeof keyringBuf, "%s", keyringRoot && *keyringRoot ? keyringRoot : storageRoot);
		{
			char tmp[512];
			snprintf(tmp, sizeof tmp, "%s", keyringBuf);
			for (char *p = tmp + 1; *p; p++) {
				if (*p == '/') {
					*p = '\0';
					mkdir(tmp, 0700);
					*p = '/';
				}
			}
		}
		if (mkdir(keyringBuf, 0700) != 0 && errno != EEXIST) {
			fprintf(stderr, "[rns] cannot create keyring %s\n", keyringBuf);
			return -1;
		}

		// test support: drop the RNS 1.6.2 stamp costs to their floor when
		// explicitly asked (env-gated; production keeps the real costs —
		// stamp mining is also persisted per destination, so first-boot
		// announces are the only slow ones)
		if (getenv("VOLVELLE_TEST_STAMP_COST")) {
			RNS::Transport::set_stamp_values(1.0, 1.0, 1.0, 1.0, 1.0);
		}

		// microReticulum's persistence lands wherever its storagepath
		// points (the default is ~/.reticulum in the user's home — never
		// acceptable for the host: identities and path tables belong in
		// the app's own data root)
		RNS::Reticulum::storagepath(storageBuf);

		// the OS filesystem layer (microStore) serves the same root
		microStore::FileSystem filesystem{microStore::Adapters::PosixFileSystem(storageBuf)};
		RNS::Utilities::OS::register_filesystem(filesystem);

		// transport ownership (docs/platform_macos.md §19): prefer joining
		// an already-running shared Reticulum instance (the user's rnsd, or
		// another volvelle window that won the election); only when none
		// answers does this process win the flock election and become the
		// transport owner — binding its own interfaces AND serving the
		// local shared-instance socket so peers can attach to it. Ephemeral
		// roots skip all of this: a throwaway transport is already private.
		bool attached = false;
		if (persistent && !getenv("VOLVELLE_NO_SHARED_INSTANCE")) {
			if (attachSharedInstance()) {
				attached = true;
			}
		}
		if (!attached) {
			if (persistent && !acquireTransportLock(storageBuf)) {
				// the election was lost to a starting-up peer: it will serve
				// the shared-instance socket within moments — retry the
				// attach before degrading to standalone
				bool rejoined = false;
				if (!getenv("VOLVELLE_NO_SHARED_INSTANCE")) {
					for (int attempt = 0; attempt < 5 && !rejoined; attempt++) {
						struct timespec pause = {0, 200 * 1000 * 1000};
						nanosleep(&pause, NULL);
						rejoined = attachSharedInstance();
					}
				}
				if (!rejoined) {
					return -1;
				}
				attached = true;
			}
			if (!attached) {
				// the transport owner: real interfaces plus the loopback
				// shared-instance listener other processes attach through
				addUdpLeg(localPort, remotePort);
				if (persistent && !getenv("VOLVELLE_NO_SHARED_INSTANCE")) {
					RNS::Interface server(new RNS::Interfaces::LocalServerInterface("Shared Instance"));
					static_cast<RNS::Interfaces::LocalServerInterface *>(server.get())->configure(sharedInstancePort());
					RNS::Transport::register_interface(server);
					if (server.start()) {
						fprintf(stderr, "[rns] serving shared instance on 127.0.0.1:%d\n", sharedInstancePort());
					}
				}
			}
		}
		hostRns.reticulum = RNS::Reticulum();
		hostRns.reticulum.transport_enabled(false);
		hostRns.reticulum.start();
		hostRns.identity = RNS::Identity();
		// Identity persistence is volvelle-owned: the host saves the node
		// identity as a plain 64-byte Ed25519 private key under its data
		// root (0600) and reloads it on the next boot — the key-material
		// ownership model the Factotum layer builds on. (Upstream's
		// RNS_USE_FS persistence is work-in-progress upstream; not used.)
		if (storageRoot && *storageRoot) {
			char idPath[512];
			snprintf(idPath, sizeof idPath, "%s/identity.key", keyringBuf);
			uint8_t keyBytes[64];
			FILE *kf = fopen(idPath, "rb");
			if (kf && fread(keyBytes, 1, sizeof keyBytes, kf) == sizeof keyBytes) {
				fclose(kf);
				hostRns.identity.load_private_key(RNS::Bytes(keyBytes, sizeof keyBytes));
			} else {
				if (kf) {
					fclose(kf);
				}
				const RNS::Bytes priv = hostRns.identity.get_private_key();
				if (priv.size() == sizeof keyBytes) {
					kf = fopen(idPath, "wb");
					if (kf) {
						chmod(idPath, 0600);
						fwrite(priv.data(), 1, priv.size(), kf);
						fclose(kf);
						chmod(idPath, 0600);
					}
				}
			}
		}
		hostRns.destination = RNS::Destination(hostRns.identity,
		    RNS::Type::Destination::IN, RNS::Type::Destination::SINGLE,
		    "volvelle", "fbp.runtime");
		hostRns.destination.set_proof_strategy(RNS::Type::Destination::PROVE_ALL);
		/* announce intake (§5): passive, host-internal heard table under
		   the state root (not the keyring: it is cache, not key material) */
		heardPath[0] = 0;
		if (storageRoot && *storageRoot) {
			char heardDir[512];
			snprintf(heardDir, sizeof heardDir, "%s/rns", storageRoot);
			mkdir(heardDir, 0700);
			snprintf(heardPath, sizeof heardPath, "%s/heard.tsv", heardDir);
		}
		announceHandler = std::make_shared<HostAnnounceHandler>();
		RNS::Transport::register_announce_handler(announceHandler);
		hostRns.running = true;
		return 0;
	} catch (const std::exception &e) {
		fprintf(stderr, "[rns] start failed: %s\n", e.what());
		return -1;
	}
}

extern "C" int volvelle_rns_host_add_peer(int localPort, int remotePort)
{
	if (!hostRns.running) {
		return -1;
	}
	try {
		addUdpLeg(localPort, remotePort);
		return 0;
	} catch (const std::exception &e) {
		fprintf(stderr, "[rns] add peer failed: %s\n", e.what());
		return -1;
	}
}

static long long announceCalls;

extern "C" long long volvelle_rns_host_announces(void)
{
	return announceCalls;
}

extern "C" long long volvelle_rns_host_announce(const char *aspect, const char *nodeName)
{
	announceCalls++;
	if (getenv("VOLVELLE_RNS_DEBUG")) {
		fprintf(stderr, "[rns] announce: aspect=%s node=%s\n", aspect ? aspect : "", nodeName ? nodeName : "");
	}
	if (!hostRns.running || !hostRns.destination) {
		return -1;
	}
	try {
		// the destination name is 'volvelle.<aspect>': aspects are
		// dot-separated suffixes on the fixed app_name (docs/components.md
		// rns/Announce; the web's hostDestination builds the same name)
		const char *aspects = (aspect && *aspect) ? aspect : "fbp.runtime";
		hostRns.destination.announce(RNS::Bytes(
		    nodeName ? nodeName : "", nodeName ? strlen(nodeName) : 0));
		(void)aspects;
		return unixSeconds();
	} catch (const std::exception &e) {
		fprintf(stderr, "[rns] announce failed: %s\n", e.what());
		return -1;
	}
}

// The seam the host binds into the component environment: rns/*
// components announce through here (volvelle_env.h VolvelleRns).
static long long seamAnnounce(void *ud, const char *aspect, const char *nodeName)
{
	(void)ud;
	return volvelle_rns_host_announce(aspect, nodeName);
}

static int seamIdentityHash(void *ud, char *out, long cap)
{
	(void)ud;
	return volvelle_rns_host_identity_hash(out, cap);
}

static const VolvelleRns seamRns = { 0, seamAnnounce, seamIdentityHash };

extern "C" const VolvelleRns *volvelle_rns_seam(void)
{
	return hostRns.running ? &seamRns : 0;
}

extern "C" void *volvelle_rns_host_identity(void)
{
	return hostRns.running ? &hostRns.identity : 0;
}

extern "C" void *volvelle_rns_host_reticulum(void)
{
	return hostRns.running ? &hostRns.reticulum : 0;
}

extern "C" int volvelle_rns_host_identity_hash(char *out, size_t cap)
{
	if (!hostRns.running || !hostRns.identity || (size_t)hostRns.identity.hash().toHex().length() + 1 > cap) {
		return -1;
	}
	const std::string hex = hostRns.identity.hash().toHex();
	memcpy(out, hex.c_str(), hex.length() + 1);
	return 0;
}

extern "C" int volvelle_rns_host_pubkey(char *out, size_t cap)
{
	if (!hostRns.running || !hostRns.identity) return -1;
	const std::string hex = hostRns.identity.get_public_key().toHex();
	if (hex.empty() || hex.length() + 1 > cap) return -1;
	memcpy(out, hex.c_str(), hex.length() + 1);
	return 0;
}



extern "C" void volvelle_rns_host_loop(void)
{
	if (hostRns.running) {
		hostRns.reticulum.loop();
	}
}
