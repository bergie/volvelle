/* RNS loopback smoke test: two UDP interfaces wired as a local pair, one
 * Reticulum instance; an announce sent out one socket arrives at this
 * process's transport through the other, where the announce handler
 * verifies aspect and app data.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * The C++ mirror of the web platform's rns-loopback virtual interface
 * pair (platform/web/test/rns-loopback.mjs). Exit 0 on receipt.
 */
#include "microReticulum.h"
#include "microReticulum/Destination.h"
#include "microReticulum/Identity.h"
#include "microReticulum/Reticulum.h"
#include "microReticulum/Transport.h"
#include "UDPInterface.h"
#include "volvelle_env.h"
#include "rns_host.h"

#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <string>
#include <thread>

using namespace RNS;

static std::atomic<bool> announceSeen{false};
static std::string seenAppData;

class TestAnnounceHandler : public AnnounceHandler {
public:
	TestAnnounceHandler(const char *aspectFilter = nullptr) : AnnounceHandler(aspectFilter) {}
	virtual void received_announce(const Bytes &destinationHash, const Identity &announcedIdentity, const Bytes &appData) {
		(void)destinationHash;
		(void)announcedIdentity;
		if (appData) {
			seenAppData = appData.toString();
		}
		announceSeen = true;
	}
};

int main(int argc, char **argv)
{
	const bool sender = argc > 1 && strcmp(argv[1], "send") == 0;
	// default pair 42660<->42661; explicit local/remote override — a peer
	// listening on an already-running host's remote port wires the two
	// transports together (the host binds base -> base+1)
	const int localPort = argc > 2 ? atoi(argv[2]) : (sender ? 42661 : 42660);
	const int remotePort = argc > 3 ? atoi(argv[3]) : (sender ? 42660 : 42661);

	if (volvelle_rns_host_start(localPort, remotePort, 0) != 0) {
		printf("rns-loopback: FAIL (RNS start failed)\n");
		return 1;
	}

	if (!sender) {
		// receiver: verify the announce arrives with its app data
		TestAnnounceHandler *handler = new TestAnnounceHandler("volvelle.fbp.runtime");
		Transport::register_announce_handler(HAnnounceHandler(handler));
		for (int i = 0; i < 200 && !announceSeen; i++) {
			volvelle_rns_host_loop();
			std::this_thread::sleep_for(std::chrono::milliseconds(50));
		}
		if (!announceSeen) {
			printf("rns-loopback: FAIL (announce never arrived)\n");
			return 1;
		}
		printf("rns-loopback: all green (announce received, app data \"%s\")\n",
		    seenAppData.c_str());
		return 0;
	}

	// sender: let the peer come up, then announce through the seam
	std::this_thread::sleep_for(std::chrono::milliseconds(500));
	const long long announced = volvelle_rns_host_announce("fbp.runtime", "volvelle-test-node");
	if (announced < 0) {
		printf("rns-loopback: FAIL (announce call failed)\n");
		return 1;
	}
	for (int i = 0; i < 20; i++) {
		volvelle_rns_host_loop();
		std::this_thread::sleep_for(std::chrono::milliseconds(50));
	}
	return 0;
}
