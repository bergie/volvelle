/* Runner-specific conformance test for the rrcp sync group
 * (C++/MicroFlo variant): rrcp/ScanTree + rrcp/ApplyDelta over a real
 * share directory.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Mirrors the web platform's rrcp-spool.test.mjs two-share sync round
 * trip: scan → manifest → receive manifest → pull → apply delta → scan
 * → convergence. Exit code 0 = all green.
 */
#include "microflo/microflo.h"
#include "components/components.hpp"
#include "microflo/io.hpp"
#include "volvelle_env.h"
#include "msgfile.hpp"
#include "rrcp_sync.hpp"

#include <cassert>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <utility>
#include <sys/stat.h>
#include <vector>

extern bool registerVolvelleComponents(ComponentRegistry &registry);

static int failures;

#define CHECK(cond, msg)                                                     \
	do {                                                                 \
		if(!(cond)) {                                                \
			printf("FAIL: %s\n", msg);                           \
			failures++;                                          \
		}                                                            \
	} while(0)

class Capture : public NetworkNotificationHandler {
	public:
		std::vector<std::pair<MicroFlo::PortId, Packet>> records;
		virtual void packetSent(const Message &m, const Component *, MicroFlo::PortId senderPort) {
			records.push_back({ senderPort, m.pkg });
		}
		virtual void emitDebug(DebugLevel, DebugId) {}
};

static Capture
drive(const char *component, ComponentRegistry &registry, NullIO &io,
      const std::vector<std::pair<const char *, Packet>> &inputs)
{
	FixedMessageQueue queue;
	Network network(&io, &queue, &registry);
	MicroFlo::NodeId nodeId = 0;
	assert(network.addNode(component, &nodeId) == MicroFlo::ErrorOk);
	Capture capture;
	network.setNotificationHandler(&capture);
	const MicroFlo::ComponentMeta *meta = registry.find(component);
	assert(meta);
	for(int o = 0; o < meta->outPortCount; o++)
		network.subscribeToPort(nodeId, (MicroFlo::PortId)o, true);
	network.start();
	for(const auto &in : inputs) {
		const MicroFlo::PortId port = network.inPortIndex(nodeId, in.first);
		assert(port >= 0);
		assert(network.sendMessageTo(nodeId, port, in.second) == MicroFlo::ErrorOk);
		network.runTick();
		network.runTick();
	}
	return capture;
}

/* Builds a MsgPack map packet from string pairs. */
static Packet
strMap(const std::vector<std::pair<std::string, std::string>> &kv)
{
	uint8_t buf[MICROFLO_MAX_PACKET_BYTES * 2];
	MsgPack::Writer w(buf, sizeof buf);
	w.putMapHeader(kv.size());
	for(const auto &p : kv) {
		w.putStr(p.first.c_str(), p.first.size());
		w.putStr(p.second.data(), p.second.size());
	}
	return Packet::makeBytes(buf, w.size());
}

/* Extracts a field's raw content (Str or Bin) as a byte string. */
static std::string mapFieldRaw(const Packet &p, const char *key)
{
	if(!p.isBytes()) return "";
	Volvelle::MsgFile::MapReader r(p.asBytes(), p.bytesLength());
	char k[Volvelle::MsgFile::MAX_KEY];
	const uint8_t *v = 0;
	size_t vlen = 0;
	while(r.next(k, sizeof k, v, vlen)) {
		if(strcmp(k, key) == 0) {
			MsgPack::Reader vr(v, vlen);
			const MsgPack::Type t = vr.peek();
			if(t == MsgPack::Type::Str) {
				const char *s = 0;
				size_t slen = 0;
				if(vr.readStr(s, slen))
					return std::string(s, slen);
			} else if(t == MsgPack::Type::Bin) {
				const uint8_t *b = 0;
				size_t blen = 0;
				if(vr.readBin(b, blen))
					return std::string((const char *)b, blen);
			}
			return "";
		}
	}
	return "";
}

/* Extracts a string field from a MsgPack map packet. */
static std::string mapField(const Packet &p, const char *key)
{
	return mapFieldRaw(p, key);
}
static std::string slurp(const char *path)
{
	std::ifstream f(path, std::ios::binary);
	if(!f) return "";
	std::string out;
	char buf[4096];
	while(f.read(buf, sizeof buf) || f.gcount() > 0)
		out.append(buf, (size_t)f.gcount());
	return out;
}

int main(int argc, char **argv)
{
	const char *root = argc > 1 ? argv[1] : ".";
	ComponentRegistry registry;
	if(!registerVolvelleComponents(registry)) {
		fprintf(stderr, "registration failed\n");
		return 2;
	}
	static VolvelleEnv env;
	static VolvelleRns rns;
	env.fs = 0;
	env.clock = 0;
	env.rns = &rns;
	env.rootPath = root;
	volvelle_set_env(&env);
	NullIO io;

	std::string pullPayload;
	/* Two shares: notes (local edits) and notes-remote (the peer's copy) */
	char shareA[512], shareB[512];
	snprintf(shareA, sizeof shareA, "%s/notes", root);
	snprintf(shareB, sizeof shareB, "%s/notes-remote", root);
	/* mkdir with parents */
	for(const char *path : { shareA, shareB }) {
		char tmp[512];
		snprintf(tmp, sizeof tmp, "%s", path);
		for(char *p = tmp + 1; *p; p++) {
			if(*p == '/') {
				*p = '\0';
				mkdir(tmp, 0755);
				*p = '/';
			}
		}
		mkdir(tmp, 0755);
	}

	/* node A edits a file, scans, emits the sync-manifest job */
	{
		const std::string entry = "hello mesh\n";
		std::ofstream f(std::string(shareA) + "/todo.md", std::ios::binary);
		f.write(entry.data(), (long)entry.size());
		f.close();
	}
	std::string manifestPayload;
	{
		auto cap = drive("rrcp/ScanTree", registry, io, {
		    { "root", Packet::makeStr("notes") },
		    { "nodeId", Packet::makeStr("lilleoe") },
		    { "scan", Packet::bang() },
		});
		bool manifestSeen = false;
		int pendingCount = -1;
		bool errored = false;
		for(auto &r : cap.records) {
			if(r.first == 0) {
				manifestSeen = true;
				manifestPayload = mapField(r.second, "payload");
			}
			if(r.first == 1) pendingCount = r.second.asInt();
			if(r.first == 2) errored = true;
		}
		CHECK(!errored, "ScanTree emits no error");
		CHECK(manifestSeen, "ScanTree emits the manifest job");
		CHECK(pendingCount == 1, "one pending change after the first scan");
		CHECK(!manifestPayload.empty()
		    && manifestPayload.find("todo.md") != std::string::npos,
		    "the manifest carries the changed path");
	}

	/* node B receives the manifest, pulls, and applies the delta */
	{
		/* receiveManifest: the manifest payload classifies as Manifest
		   (its first line starts with path=) */
		auto cap = drive("rrcp/ApplyDelta", registry, io, {
		    { "root", Packet::makeStr("notes-remote") },
		    { "nodeId", Packet::makeStr("tdeck") },
		    { "delivery", Packet::makeBytes(
		          (const uint8_t *)manifestPayload.data(), manifestPayload.size()) },
		});
		int pulls = 0;
		for(auto &r : cap.records) {
			if(r.first == 0) { /* enqueue */
				const std::string cmd = mapField(r.second, "cmd");
				if(cmd == "sync-pull") {
					pulls++;
					pullPayload = mapField(r.second, "payload");
				}
			}
		}
		CHECK(pulls == 1, "node B pulls the changed path");
		CHECK(pullPayload.find("todo.md") != std::string::npos,
		    "the pull names the path");
	}

	/* node A answers the pull with the file delta (the pull request's
	   payload is the path list — classified as Pull shape) */
	std::string deltaContent;
	{
		auto cap = drive("rrcp/ApplyDelta", registry, io, {
		    { "root", Packet::makeStr("notes") },
		    { "nodeId", Packet::makeStr("lilleoe") },
		    { "delivery", Packet::makeBytes(
		          (const uint8_t *)pullPayload.data(), pullPayload.size()) },
		});
		int deltas = 0;
		for(auto &r : cap.records) {
			if(r.first == 0) {
				const std::string cmd = mapField(r.second, "cmd");
				if(cmd == "sync-delta") {
					deltas++;
					deltaContent = mapField(r.second, "payload");
				}
			}
		}
		CHECK(deltas == 1, "node A answers the pull with the delta");
	}

	/* node B applies the delta: the file appears in notes-remote */
	{
			const Packet deliveryPkt = Packet::makeBytes(
		    (const uint8_t *)deltaContent.data(), deltaContent.size());
		auto cap = drive("rrcp/ApplyDelta", registry, io, {
		    { "root", Packet::makeStr("notes-remote") },
		    { "nodeId", Packet::makeStr("tdeck") },
		    { "delivery", deliveryPkt },
		});
		int synced = -1;
		bool errored = false;
		for(auto &r : cap.records) {
			if(r.first == 2) synced = r.second.asInt();
			if(r.first == 3) errored = true;
		}
		CHECK(synced == 1, "node B applies one file");
		const std::string applied = slurp((std::string(shareB) + "/todo.md").c_str());
		CHECK(applied == "hello mesh\n", "the applied file carries the content");
	}

	if(failures) {
		printf("rrcp-sync-native: %d failure(s)\n", failures);
		return 1;
	}
	printf("rrcp-sync-native: all green\n");
	return 0;
}
