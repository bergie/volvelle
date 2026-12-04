/* Runner-specific conformance test for the volvelle clock group
 * (C++/MicroFlo variant) with a deterministic virtual clock.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Mirrors the timing semantics the web side exercises at the graph level
 * (clock/Tick -> mailbox/Watch): ticks fire only while enabled, pace on
 * the IO virtual clock (drift-corrected), and stamp unix seconds from the
 * bound env clock. The shared suites stay timing-free per
 * docs/components.md §10.
 *
 * Exit code 0 = all green.
 */
#include "microflo/microflo.h"
#include "components/components.hpp"
#include "microflo/io.hpp"
#include "volvelle_env.h"

#include <cassert>
#include <cstdio>
#include <cstring>
#include <utility>
#include <vector>

extern bool registerVolvelleComponents(ComponentRegistry &registry);

static int failures;

#define CHECK(cond, msg)                                                     \
	do {                                                                 \
		if (!(cond)) {                                               \
			printf("FAIL: %s\n", msg);                           \
			failures++;                                          \
		}                                                            \
	} while (0)

// Deterministic IO clock: the test advances it explicitly.
class FakeIO : public NullIO {
public:
	long ms = 0;
	void advance(long delta) { ms += delta; }
	long TimerCurrentMs() { return ms; }
};

// Deterministic env clock: unix seconds under test control.
static long long fakeUnixMs;

static long long fakeUnixMsFn(void *)
{
	return fakeUnixMs;
}

static VolvelleClock fakeClock = { 0, fakeUnixMsFn, 0, 0 };

class Capture : public NetworkNotificationHandler {
public:
	std::vector<std::pair<MicroFlo::PortId, Packet>> records;
	virtual void packetSent(const Message &m, const Component *, MicroFlo::PortId senderPort) {
		records.push_back({ senderPort, m.pkg });
	}
	virtual void emitDebug(DebugLevel, DebugId) {}
};

int main()
{
	ComponentRegistry registry;
	if (!registerVolvelleComponents(registry)) {
		fprintf(stderr, "registration failed\n");
		return 2;
	}

	VolvelleEnv env;
	env.fs = 0;
	env.clock = &fakeClock;
	volvelle_set_env(&env);

	// clock/Tick: silent until enable, fires per interval, stamps unix.
	// Emissions land one runTick later (queue delivery), so each step
	// settles with a second tick — the same convention the storage and
	// fbp-spec runners use.
	{
		FakeIO io;
		FixedMessageQueue queue;
		Network network(&io, &queue, &registry);
		MicroFlo::NodeId id = 0;
		assert(network.addNode("clock/Tick", &id) == MicroFlo::ErrorOk);
		Capture capture;
		network.setNotificationHandler(&capture);
		network.subscribeToPort(id, 0, true); // tick
		network.subscribeToPort(id, 1, true); // pulse
		network.start();

		auto step = [&](long deltaMs) {
			io.advance(deltaMs);
			network.runTick();
			network.runTick();
		};
		auto count = [&](MicroFlo::PortId port) {
			int n = 0;
			for (auto &r : capture.records) {
				if (r.first == port) {
					n++;
				}
			}
			return n;
		};
		auto lastTick = [&]() {
			Packet p;
			for (auto &r : capture.records) {
				if (r.first == 0) {
					p = r.second;
				}
			}
			return p;
		};

		// enable=true arms the timer; the first tick only baselines
		assert(network.sendMessageTo(id, 1, Packet::makeBool(true)) == MicroFlo::ErrorOk);
		step(0);
		step(100);
		CHECK(count(1) == 0, "silent before the first interval elapses");

		// intervalMs latched to 500: one pulse after one interval
		assert(network.sendMessageTo(id, 0, Packet::makeInt(500)) == MicroFlo::ErrorOk);
		step(0);
		step(600);
		CHECK(count(1) == 1, "one pulse after one interval");
		CHECK(count(0) == 1 && lastTick().isInt(), "one tick with the unix stamp");

		// two more intervals -> two more pulses, unix seconds advance
		fakeUnixMs = 1'700'000'000'000LL;
		step(500);
		step(500);
		CHECK(count(1) == 3, "pulse per interval");
		CHECK(count(0) == 3 && lastTick().asInt() == 1700000000,
		    "tick stamps unix seconds from the env clock");

		// enable=false stops it
		assert(network.sendMessageTo(id, 1, Packet::makeBool(false)) == MicroFlo::ErrorOk);
		step(0);
		step(10000);
		CHECK(count(1) == 3, "no pulses while disabled");

		// re-enabling re-baselines: no immediate pulse
		assert(network.sendMessageTo(id, 1, Packet::makeBool(true)) == MicroFlo::ErrorOk);
		step(0);
		step(100);
		CHECK(count(1) == 3, "no pulse right after re-enable");

		// intervalMs=0 clamps to 1ms: fires again on the next step
		assert(network.sendMessageTo(id, 0, Packet::makeInt(0)) == MicroFlo::ErrorOk);
		step(0);
		step(2);
		CHECK(count(1) >= 4, "zero interval clamps to the minimum");
	}
	// clock/ReadTime: packages the adapter-formatted time; CLOCK_UNSET
	// when no clock is bound
	{
		fakeUnixMs = 1'700'000'000'123LL;
		FixedMessageQueue queue;
		NullIO io;
		Network network(&io, &queue, &registry);
		MicroFlo::NodeId id = 0;
		assert(network.addNode("clock/ReadTime", &id) == MicroFlo::ErrorOk);
		Capture capture;
		network.setNotificationHandler(&capture);
		for (MicroFlo::PortId p = 0; p < 4; p++) {
			network.subscribeToPort(id, p, true);
		}
		network.start();
		assert(network.sendMessageTo(id, 0, Packet::bang()) == MicroFlo::ErrorOk);
		network.runTick();
		network.runTick();

		std::vector<Packet> unix, iso;
		for (auto &r : capture.records) {
			if (r.first == 0) {
				unix.push_back(r.second);
			}
			if (r.first == 1) {
				iso.push_back(r.second);
			}
		}
		(void)iso; // the fake clock has no formatters; unix is the assertion
		CHECK(unix.size() == 1 && unix[0].asInt() == 1700000000,
		    "ReadTime emits unix seconds");

		// unbound clock -> error envelope with CLOCK_UNSET (7)
		volvelle_set_env(0);
		FixedMessageQueue queue2;
		Network network2(&io, &queue2, &registry);
		MicroFlo::NodeId id2 = 0;
		assert(network2.addNode("clock/ReadTime", &id2) == MicroFlo::ErrorOk);
		Capture capture2;
		network2.setNotificationHandler(&capture2);
		network2.subscribeToPort(id2, 3, true); // error
		network2.start();
		assert(network2.sendMessageTo(id2, 0, Packet::bang()) == MicroFlo::ErrorOk);
		network2.runTick();
		network2.runTick();
		CHECK(capture2.records.size() == 1 && capture2.records[0].second.isBytes(),
		    "no clock bound yields an error envelope");
		uint8_t code = 0;
		char src[64], msg[128];
		if (!capture2.records.empty()) {
			(void)Packet::errorEnvelope(capture2.records[0].second, code, src, sizeof src, msg, sizeof msg);
		}
		CHECK(code == 7, "CLOCK_UNSET is code 7");
		volvelle_set_env(&env);
	}

	if (failures) {
		printf("clock-native: %d failure(s)\n", failures);
		return 1;
	}
	printf("clock-native: all green\n");
	return 0;
}
