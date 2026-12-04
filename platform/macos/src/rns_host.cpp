/* Host-side Reticulum instance: C++ implementation of rns_host.h.
 * SPDX-License-Identifier: EUPL-1.2
 */
#include "rns_host.h"

#include "microReticulum.h"
#include "microReticulum/Destination.h"
#include "microReticulum/Identity.h"
#include "microReticulum/Reticulum.h"
#include "microReticulum/Transport.h"
#include "UDPInterface.h"
#include "microStore/FileSystem.h"
#include "microStore/Adapters/UniversalFileSystem.h"

#include <cstdio>
#include <cstring>
#include <ctime>
#include <string>
#include <sys/time.h>

namespace {

struct HostRns {
	RNS::Reticulum reticulum{RNS::Type::NONE};
	RNS::Identity identity{RNS::Type::NONE};
	RNS::Destination destination{RNS::Type::NONE};
	bool running = false;
	int destinations = 0;
};

HostRns hostRns;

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

extern "C" int volvelle_rns_host_start(int localPort, int remotePort)
{
	if (hostRns.running) {
		return 0;
	}
	try {
		// Reticulum::start() requires a registered filesystem (microStore)
		microStore::FileSystem filesystem{microStore::Adapters::UniversalFileSystem()};
		RNS::Utilities::OS::register_filesystem(filesystem);
		addUdpLeg(localPort, remotePort);
		hostRns.reticulum = RNS::Reticulum();
		hostRns.reticulum.transport_enabled(false);
		hostRns.reticulum.start();
		hostRns.identity = RNS::Identity();
		hostRns.destination = RNS::Destination(hostRns.identity,
		    RNS::Type::Destination::IN, RNS::Type::Destination::SINGLE,
		    "volvelle", "fbp.runtime");
		hostRns.destination.set_proof_strategy(RNS::Type::Destination::PROVE_ALL);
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

extern "C" long long volvelle_rns_host_announce(const char *aspect, const char *nodeName)
{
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

extern "C" void volvelle_rns_host_loop(void)
{
	if (hostRns.running) {
		hostRns.reticulum.loop();
	}
}
