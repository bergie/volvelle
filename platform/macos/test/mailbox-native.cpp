/* Runner-specific conformance test for the volvelle mailbox group
 * (C++/MicroFlo variant) over a real POSIX spool tree.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Mirrors platform/web/test/mailbox.test.mjs case for case: drain/empty/
 * malformed/schema-mismatch flows for Watch, publish/counter flows for
 * Publish, and a Watch->Publish round trip. Exit code 0 = all green.
 */
#include "microflo/microflo.h"
#include "components/components.hpp"
#include "microflo/io.hpp"
#include "msgfile.hpp"
#include "volvelle_env.h"
#include "fs_port_posix.h"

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

class Capture : public NetworkNotificationHandler {
public:
	std::vector<std::pair<MicroFlo::PortId, Packet>> records;
	virtual void packetSent(const Message &m, const Component *, MicroFlo::PortId senderPort) {
		records.push_back({ senderPort, m.pkg });
	}
	virtual void emitDebug(DebugLevel, DebugId) {}
};

// Drive: one component instance, fresh network per case (fresh component
// per case, per the shared suite conventions).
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
	for (int o = 0; o < meta->outPortCount; o++) {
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
	return capture;
}

static std::string slurp(const VolvelleFs *fs, const char *path)
{
	uint8_t buf[4096];
	const long n = fs->read(fs->ud, path, buf, sizeof buf);
	if (n < 0) {
		return std::string();
	}
	return std::string((const char *)buf, (size_t)n);
}

int main(int argc, char **argv)
{
	const char *root = argc > 1 ? argv[1] : ".";
	const VolvelleFs *fs = fs_port_posix(root);
	assert(fs);
	VolvelleEnv env;
	env.fs = fs;
	env.clock = 0;
	volvelle_set_env(&env);

	ComponentRegistry registry;
	if (!registerVolvelleComponents(registry)) {
		fprintf(stderr, "registration failed\n");
		return 2;
	}
	NullIO io;

	auto write = [&](const char *path, const char *text) {
		assert(fs->write(fs->ud, path, (const uint8_t *)text, (long)strlen(text)) == 0);
	};
	auto listCount = [&](const char *dir) {
		VolvelleFsEntry entries[64];
		const long n = fs->list(fs->ud, dir, entries, 64);
		return n < 0 ? 0 : n;
	};

	// Watch drains a valid message and deletes the file
	{
		write("spool/out/mail/imap/00000001.msg",
		    "schema: mail/imap\n\naction: fetch\nn: 5\n--end--\n");
		auto cap = drive("mailbox/Watch", registry, io,
		    { { "port", Packet::makeStr("mail/imap") },
		        { "poll", Packet::bang() } });
		int record = 0, empty = 0, error = 0;
		for (auto &r : cap.records) {
			if (r.first == 0) record++;
			if (r.first == 1) empty++;
			if (r.first == 2) error++;
		}
		CHECK(record == 1 && empty == 0 && error == 0, "Watch emits one record");
		CHECK(listCount("spool/out/mail/imap") == 0, "the drained file was deleted");
	}
	// Watch emits empty when the route has no files
	{
		auto cap = drive("mailbox/Watch", registry, io,
		    { { "port", Packet::makeStr("mail/imap") },
		        { "poll", Packet::bang() } });
		int record = 0, empty = 0;
		for (auto &r : cap.records) {
			if (r.first == 0) record++;
			if (r.first == 1) empty++;
		}
		CHECK(empty == 1 && record == 0, "Watch emits empty for a drained route");
	}
	// Watch drains in filename order, one per poll; the record carries seq
	{
		write("spool/out/mail/imap/00000002.msg", "schema: mail/imap\n\naction: b\n--end--\n");
		write("spool/out/mail/imap/00000001.msg", "schema: mail/imap\n\naction: a\n--end--\n");
		for (int round = 0; round < 2; round++) {
			auto cap = drive("mailbox/Watch", registry, io,
			    { { "port", Packet::makeStr("mail/imap") },
			        { "poll", Packet::bang() } });
			Packet rec;
			for (auto &r : cap.records) {
				if (r.first == 0) {
					rec = r.second;
				}
			}
			CHECK(rec.isBytes(), "Watch emits a record per poll");
			const uint8_t *vbuf = 0;
			size_t vlen = 0;
			char seq[32] = "";
			if (rec.isBytes() && Volvelle::MsgFile::mapFind(rec.asBytes(), rec.bytesLength(), "seq", vbuf, vlen)) {
				MsgPack::Reader vr(vbuf, vlen);
				const char *s = 0;
				size_t slen = 0;
				if (vr.readStr(s, slen)) {
					memcpy(seq, s, slen < 31 ? slen : 31);
					seq[slen < 31 ? slen : 31] = '\0';
				}
			}
			CHECK(strcmp(seq, round == 0 ? "00000001" : "00000002") == 0,
			    "records drain in filename order with the seq id");
		}
		auto cap = drive("mailbox/Watch", registry, io,
		    { { "port", Packet::makeStr("mail/imap") }, { "poll", Packet::bang() } });
		int rec = 0, errp = 0;
		for (auto &r : cap.records) {
			if (r.first == 0) rec++;
			if (r.first == 2) errp++;
		}
		CHECK(rec == 0 && errp == 0, "route is empty after draining");
	}
	// Watch drops malformed files with an error envelope (code 5)
	{
		write("spool/out/mail/imap/00000001.msg", "garbage without terminator");
		auto cap = drive("mailbox/Watch", registry, io,
		    { { "port", Packet::makeStr("mail/imap") }, { "poll", Packet::bang() } });
		uint8_t code = 0;
		char src[64], msg[128];
		bool got = false;
		for (auto &r : cap.records) {
			if (r.first == 2 && Packet::errorEnvelope(r.second, code, src, sizeof src, msg, sizeof msg)) {
				got = true;
			}
		}
		CHECK(got && code == 5, "malformed file yields ERR_PARSE");
		CHECK(listCount("spool/out/mail/imap") == 0, "the malformed file was consumed");
		auto cap2 = drive("mailbox/Watch", registry, io,
		    { { "port", Packet::makeStr("mail/imap") }, { "poll", Packet::bang() } });
		bool emptySeen = false;
		for (auto &r : cap2.records) {
			if (r.first == 1) {
				emptySeen = true;
			}
		}
		CHECK(emptySeen, "the next poll is empty after the drop");
	}
	// Watch rejects schema mismatches without emitting a record
	{
		write("spool/out/mail/imap/00000001.msg", "schema: other/route\n\naction: x\n--end--\n");
		auto cap = drive("mailbox/Watch", registry, io,
		    { { "port", Packet::makeStr("mail/imap") },
		        { "schema", Packet::makeStr("mail/imap") },
		        { "poll", Packet::bang() } });
		uint8_t code = 0;
		char src[64], msg[128];
		bool got = false;
		for (auto &r : cap.records) {
			if (r.first == 2 && Packet::errorEnvelope(r.second, code, src, sizeof src, msg, sizeof msg)) {
				got = true;
			}
		}
		CHECK(got && code == 2, "schema mismatch yields ERR_BAD_INPUT");
		CHECK(listCount("spool/out/mail/imap") == 0, "the mismatched file was consumed");
	}
	// Watch parses tab-delimited body rows into nested arrays
	{
		write("spool/out/mail/imap/00000001.msg", "schema: mail/imap\n\nrows:\ta\tb\nrows:\tc\td\n--end--\n");
		auto cap = drive("mailbox/Watch", registry, io,
		    { { "port", Packet::makeStr("mail/imap") }, { "poll", Packet::bang() } });
		const uint8_t *vbuf = 0;
		size_t vlen = 0;
		bool ok = false;
		for (auto &r : cap.records) {
			if (r.first == 0 && Volvelle::MsgFile::mapFind(r.second.asBytes(), r.second.bytesLength(), "rows", vbuf, vlen)) {
				MsgPack::Reader vr(vbuf, vlen);
				size_t n = 0;
				ok = vr.readArrayHeader(n) && n == 2;
				if (ok) {
					for (size_t i = 0; i < n && ok; i++) {
						size_t cn = 0;
						ok = vr.readArrayHeader(cn) && cn == 2;
						for (size_t c = 0; c < cn && ok; c++) {
							const char *s = 0;
							size_t slen = 0;
							ok = vr.readStr(s, slen) && slen == 1;
						}
					}
				}
			}
		}
		CHECK(ok, "tab rows decode as [[a,b],[c,d]]");
	}
	// Publish writes a plaintext message and advances the counter
	{
		// build the record map: {schema, dest, text}
		uint8_t map[256];
		MsgPack::Writer w(map, sizeof map);
		w.putMapHeader(3);
		w.putStr("schema", 6); w.putStr("lxmf/send", 9);
		w.putStr("dest", 4); w.putStr("abc", 3);
		w.putStr("text", 4); w.putStr("hello", 5);
		auto cap = drive("mailbox/Publish", registry, io,
		    { { "port", Packet::makeStr("lxmf/send") },
		        { "record", Packet::makeBytes(map, w.size()) } });
		std::string sent;
		for (auto &r : cap.records) {
			if (r.first == 0 && r.second.isStr()) {
				sent = std::string(r.second.asStr(), r.second.strLength());
			}
		}
		CHECK(sent == "00000001", "Publish emits the eight-digit seq");
		const std::string msg = slurp(fs, "spool/in/lxmf/send/00000001.msg");
		CHECK(!msg.empty(), "the message file was written");
		CHECK(msg.find("schema: lxmf/send") != std::string::npos
		    && msg.find("dest: abc") != std::string::npos
		    && msg.find("text: hello") != std::string::npos
		    && msg.find("--end--") != std::string::npos,
		    "the message carries headers, body and terminator");
		const std::string seqFile = slurp(fs, "spool/in/lxmf/send/.seq");
		char trimmed[16] = "";
		sscanf(seqFile.c_str(), "%15s", trimmed);
		CHECK(strcmp(trimmed, "00000001") == 0, "the .seq counter advanced");
	}
	// Publish numbers messages sequentially
	{
		uint8_t map[64];
		MsgPack::Writer w(map, sizeof map);
		w.putMapHeader(1);
		w.putStr("schema", 6); w.putStr("lxmf/send", 9);
		for (int round = 0; round < 2; round++) {
			auto cap = drive("mailbox/Publish", registry, io,
			    { { "port", Packet::makeStr("lxmf/send") },
			        { "record", Packet::makeBytes(map, w.size()) } });
			std::string sent;
			for (auto &r : cap.records) {
				if (r.first == 0 && r.second.isStr()) {
					sent = std::string(r.second.asStr(), r.second.strLength());
				}
			}
			CHECK(sent == (round == 0 ? "00000002" : "00000003"),
			    "the sequence continues across publishes");
		}
	}
	// Watch -> Publish round trip through the spool
	{
		// drain a job...
		write("spool/out/mail/imap/00000001.msg", "schema: mail/imap\n\naction: reply\ntext: ping\n--end--\n");
		auto cap = drive("mailbox/Watch", registry, io,
		    { { "port", Packet::makeStr("mail/imap") }, { "poll", Packet::bang() } });
		Packet rec;
		for (auto &r : cap.records) {
			if (r.first == 0) {
				rec = r.second;
			}
		}
		CHECK(rec.isBytes(), "the round trip drains a record");
		// ...and republish it on another route
		auto cap2 = drive("mailbox/Publish", registry, io,
		    { { "port", Packet::makeStr("lxmf/send") },
		        { "record", rec } });
		std::string sent;
		for (auto &r : cap2.records) {
			if (r.first == 0 && r.second.isStr()) {
				sent = std::string(r.second.asStr(), r.second.strLength());
			}
		}
		CHECK(!sent.empty(), "Publish accepts the drained record");
		const std::string msg = slurp(fs, "spool/in/lxmf/send/00000004.msg");
		CHECK(!msg.empty(), "the republished file exists");
		CHECK(msg.find("schema: mail/imap") != std::string::npos
		    && msg.find("action: reply") != std::string::npos
		    && msg.find("text: ping") != std::string::npos,
		    "the round trip preserves the record fields");
	}

	if (failures) {
		printf("mailbox-native: %d failure(s)\n", failures);
		return 1;
	}
	printf("mailbox-native: all green\n");
	return 0;
}
