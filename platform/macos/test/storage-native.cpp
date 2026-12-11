/* Runner-specific conformance test for the volvelle storage group
 * (C++/MicroFlo variant) over a real POSIX working root.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Mirrors platform/web/test/storage.test.mjs (the JS variant) case for
 * case; the shared fbp-spec suites stay filesystem-free per
 * docs/components.md §10, so the environment-bound behaviour is pinned by
 * these per-platform tests instead.
 *
 * Exit code 0 = all green.
 */
#include "microflo/microflo.h"
#include "components/components.hpp"
#include "microflo/io.hpp"
#include "volvelle_env.h"
#include "fs_port_posix.h"

#include <cassert>
#include <utility>
#include <vector>
#include <cstdio>
#include <cstring>
#include <string>

extern bool registerVolvelleComponents(ComponentRegistry &registry);

static int failures;

#define CHECK(cond, msg)                                                     \
	do {                                                                 \
		if (!(cond)) {                                               \
			printf("FAIL: %s\n", msg);                           \
			failures++;                                          \
		}                                                            \
	} while (0)

// Drives one case: fresh network, one node, posts inputs in order,
// returns the packets captured per outport name.
struct Captured {
	std::vector<Packet> packets;
};

class Capture : public NetworkNotificationHandler {
public:
	std::vector<std::pair<MicroFlo::PortId, Packet>> records;
	virtual void packetSent(const Message &m, const Component *, MicroFlo::PortId senderPort) {
		records.push_back({ senderPort, m.pkg });
	}
	virtual void emitDebug(DebugLevel, DebugId) {}
};

static std::vector<Captured>
drive(const char *component, ComponentRegistry &registry, NullIO &io,
      const std::vector<std::pair<const char *, Packet>> &inputs,
      const char *const *outNames, int outCount)
{
	FixedMessageQueue queue;
	Network network(&io, &queue, &registry);
	MicroFlo::NodeId nodeId = 0;
	const int added = network.addNode(component, &nodeId);
	assert(added == MicroFlo::ErrorOk);
	Capture capture;
	network.setNotificationHandler(&capture);
	for (int o = 0; o < outCount; o++) {
		network.subscribeToPort(nodeId, (MicroFlo::PortId)o, true);
	}
	network.start();
	for (const auto &in : inputs) {
		const MicroFlo::PortId port = network.inPortIndex(nodeId, in.first);
		assert(port >= 0);
		assert(network.sendMessageTo(nodeId, port, in.second) == MicroFlo::ErrorOk);
		network.runTick();
		network.runTick();
	}
	std::vector<Captured> out((size_t)outCount);
	for (const auto &r : capture.records) {
		for (int o = 0; o < outCount; o++) {
			if (r.first == (MicroFlo::PortId)o) {
				out[(size_t)o].packets.push_back(r.second);
			}
		}
	}
	return out;
}

static bool packetIs(const Packet &p, bool v) { return p.isBool() && p.asBool() == v; }
static bool packetIs(const Packet &p, int32_t v) { return p.isInt() && p.asInt() == v; }
static bool packetIs(const Packet &p, const char *v)
{
	return p.isStr() && strlen(v) == p.strLength() && memcmp(p.asStr(), v, p.strLength()) == 0;
}

int main(int argc, char **argv)
{
	const char *root = argc > 1 ? argv[1] : ".";
	const VolvelleFs *fs = fs_port_posix(root);
	assert(fs);
	VolvelleEnv env;
	env.fs = fs;
	volvelle_set_env(&env);

	ComponentRegistry registry;
	if (!registerVolvelleComponents(registry)) {
		fprintf(stderr, "registration failed\n");
		return 2;
	}
	NullIO io;

	// WriteKV then ReadKV round-trips wire-safe values
	{
		const char *outs[] = { "written", "error" };
		auto w1 = drive("storage/WriteKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("volume") },
			    { "value", Packet::makeInt(7) } },
			outs, 2);
		CHECK(w1[0].packets.size() == 1 && packetIs(w1[0].packets[0], "volume"),
		    "WriteKV emits the written key");
		CHECK(w1[1].packets.empty(), "WriteKV emits no error");
	}
	{
		const char *outs[] = { "written" };
		drive("storage/WriteKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("flag") },
			    { "value", Packet::makeBool(true) } },
			outs, 1);
		drive("storage/WriteKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("label") },
			    { "value", Packet::makeStr("hello") } },
			outs, 1);
	}
	{
		const char *outs[] = { "value", "missing", "error" };
		auto r1 = drive("storage/ReadKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("volume") } },
			outs, 3);
		CHECK(r1[0].packets.size() == 1 && packetIs(r1[0].packets[0], (int32_t)7),
		    "ReadKV round-trips an int");
		auto r2 = drive("storage/ReadKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("flag") } },
			outs, 3);
		CHECK(r2[0].packets.size() == 1 && packetIs(r2[0].packets[0], true),
		    "ReadKV round-trips a bool");
		auto r3 = drive("storage/ReadKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("label") } },
			outs, 3);
		CHECK(r3[0].packets.size() == 1 && packetIs(r3[0].packets[0], "hello"),
		    "ReadKV round-trips a string");
	}
	// ReadKV emits missing for absent keys
	{
		const char *outs[] = { "value", "missing", "error" };
		auto r = drive("storage/ReadKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("absent") } },
			outs, 3);
		CHECK(r[1].packets.size() == 1 && r[1].packets[0].isBool() && r[1].packets[0].asBool(),
		    "ReadKV emits missing (true) for absent keys");
		CHECK(r[0].packets.empty(), "ReadKV emits no value for absent keys");
	}
	// An unlatched namespace falls back to '' and is invalid, like on NoFlo
	{
		const char *wouts[] = { "written", "error" };
		auto w = drive("storage/WriteKV", registry, io,
			{ { "ns", Packet::makeStr("") },
			    { "key", Packet::makeStr("bare") },
			    { "value", Packet::makeStr("root") } },
			wouts, 2);
		CHECK(w[1].packets.size() == 1 && w[1].packets[0].isBytes(),
		    "an empty namespace is invalid, like on the JS variant");
		CHECK(w[0].packets.empty(), "no write emitted for an empty namespace");
	}
	// WriteKV overwrites and DeleteKV removes; absent keys delete cleanly
	{
		const char *wouts[] = { "written", "error" };
		drive("storage/WriteKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("volume") },
			    { "value", Packet::makeInt(11) } },
			wouts, 2);
		const char *routs[] = { "value", "missing", "error" };
		auto r = drive("storage/ReadKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("volume") } },
			routs, 3);
		CHECK(r[0].packets.size() == 1 && packetIs(r[0].packets[0], (int32_t)11),
		    "WriteKV overwrites");
		const char *douts[] = { "deleted", "error" };
		auto d = drive("storage/DeleteKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("volume") } },
			douts, 2);
		CHECK(d[0].packets.size() == 1 && packetIs(d[0].packets[0], "volume"),
		    "DeleteKV emits the deleted key");
		auto r2 = drive("storage/ReadKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("volume") } },
			routs, 3);
		CHECK(r2[1].packets.size() == 1 && r2[1].packets[0].isBool() && r2[1].packets[0].asBool(),
		    "deleted key reads back as missing (true)");
		auto d2 = drive("storage/DeleteKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("volume") } },
			douts, 2);
		CHECK(d2[0].packets.size() == 1, "DeleteKV reports success for absent keys");
	}
	// Unbound environment degrades with an error envelope, not a crash
	{
		volvelle_set_env(0);
		const char *wouts[] = { "written", "error" };
		auto w = drive("storage/WriteKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("x") },
			    { "value", Packet::makeInt(1) } },
			wouts, 2);
		CHECK(w[1].packets.size() == 1 && w[1].packets[0].isBytes(),
		    "unbound env yields an error envelope");
		const char *routs[] = { "value", "missing", "error" };
		auto r = drive("storage/ReadKV", registry, io,
			{ { "ns", Packet::makeStr("prefs") },
			    { "key", Packet::makeStr("x") } },
			routs, 3);
		CHECK(r[2].packets.size() == 1 && r[2].packets[0].isBytes(),
		    "unbound env yields an error envelope on read");
		volvelle_set_env(&env);
	}

	if (failures) {
		printf("storage-native: %d failure(s)\n", failures);
		return 1;
	}
	printf("storage-native: all green\n");
	return 0;
}
