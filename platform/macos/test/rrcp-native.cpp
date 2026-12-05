/* Runner-specific conformance test for the volvelle rrcp group
 * (C++/MicroFlo variant) over real spool directories.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Drives rrcp/Enqueue and rrcp/Receive through the MicroFlo network
 * machinery with a real Dacar ShareAuthority minting caps and a
 * SharePolicy authorizing (the upstream dispatcher fixture's setup).
 * The shared fbp-spec suites stay filesystem-free per components.md §10.
 *
 * Exit code 0 = all green.
 */
#include "microflo/microflo.h"
#include "components/components.hpp"
#include "microflo/io.hpp"
#include "volvelle_env.h"
#include "fs_port_posix.h"
#include "rrcp.hpp"

#include <cassert>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <utility>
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
	for(int o = 0; o < meta->outPortCount; o++) {
		network.subscribeToPort(nodeId, (MicroFlo::PortId)o, true);
	}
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
	uint8_t buf[MICROFLO_MAX_PACKET_BYTES];
	MsgPack::Writer w(buf, sizeof buf);
	w.putMapHeader(kv.size());
	for(const auto &p : kv) {
		w.putStr(p.first.c_str(), p.first.size());
		w.putStr(p.second.data(), p.second.size());
	}
	return Packet::makeBytes(buf, w.size());
}

/* The upstream dispatcher fixture's provisioning (test_dispatcher.cpp). */
static Rrcp::Bytes testHex(const char *hex)
{
	Rrcp::Bytes out;
	(void)Rrcp::hexToBytes(hex, out);
	return out;
}

int main(int argc, char **argv)
{
	const char *root = argc > 1 ? argv[1] : ".";
	Rrcp::Bytes salt = testHex("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f");
	Rrcp::Bytes ownerKey = testHex(
	    "e8e9eaebecedeeeff0f1f2f3f4f5f6f7f8f9fafbfcfdfeff0001020304050607");
	Rrcp::Bytes ownerHash = testHex("abd754a99553f44dd1d8c5dff43b00a4");
	Rrcp::Bytes ownerPub = testHex(
	    "de8f149f39bde3c99971dc6141dda6afc1a185de14af7c52f702ff5aaaf51ae8");

	static Rrcp::ShareAuthority authority("notes", ownerKey, ownerHash, salt);
	static Rrcp::SharePolicy policy(ownerHash, salt, ownerPub);

	ComponentRegistry registry;
	if(!registerVolvelleComponents(registry)) {
		fprintf(stderr, "registration failed\n");
		return 2;
	}

	/* the env: the working root is the POSIX fs root, the RNS seam
	   reports our test identity hash */
	static VolvelleEnv env;
	static const VolvelleFs *fs = fs_port_posix(root);
	env.fs = fs;
	env.clock = 0;
	static VolvelleRns rns;
	static char testIdentity[] = "4d12e8a1b2c3d4e5f60718293a4b5c6d";
	rns.announce = 0;
	rns.identityHash = [](void *, char *out, long cap) -> int {
		snprintf(out, (size_t)cap, "%s", testIdentity);
		return 0;
	};
	env.rns = &rns;
	env.rootPath = root;
	volvelle_set_env(&env);

	/* bind the Dacar authority + policy for the "notes" share */
	Volvelle::Components::rrcpBindPolicy(
	    std::string(root) + "\x1f" + "spool/rrcp", &policy, &authority);

	NullIO io;

	/* Enqueue queues a share-scoped job with a minted cap */
	{
		auto cap = drive("rrcp/Enqueue", registry, io, {
		    { "spoolDir", Packet::makeStr("spool/rrcp") },
		    { "item", strMap({
		          { "cmd", "sync-delta" },
		          { "dst", "8f3a1c9b2e4d7011aabbccddeeff0011" },
		          { "args", "share=notes" },
		          { "payload", "delta-bytes" },
		      }) },
		});
		std::string id, state;
		int errors = 0;
		for(auto &r : cap.records) {
			if(r.first == 0) id = std::string(r.second.asStr(), r.second.strLength());
			if(r.first == 1) state = std::string((const char *)r.second.asBytes(), r.second.bytesLength());
			if(r.first == 2) {
				errors++;
				uint8_t code = 0;
				char src2[64], msg[128];
				if(Packet::errorEnvelope(r.second, code, src2, sizeof src2, msg, sizeof msg))
					printf("  [debug] enqueue error: %d %s: %s\n", code, src2, msg);
			}
		}
		CHECK(errors == 0, "Enqueue emits no error");
		CHECK(id.size() == 8, "Enqueue emits an 8-hex job id");
		CHECK(state.size() > 0, "state carries the job record");

		/* the envelope landed in the spool's tx/ — the §2.1 filename
		   convention is grade-timestamp-id.rrcp; read it back */
		{
			VolvelleFsEntry entries[64];
			const long n = fs->list(fs->ud, "spool/rrcp/tx", entries, 64);
			bool found = false;
			for(long i = 0; i < n; i++)
				if(strstr(entries[i].name, id.c_str())) found = true;
			CHECK(found, "the queued job sits in spool/rrcp/tx/");
		}
	}
	/* Enqueue without a bound minter: share-scoped commands fail */
	{
		Volvelle::Components::rrcpBindPolicy(
		    std::string(root) + "\x1f" + "spool/rrcp", &policy, (Rrcp::CapMinter *)0);
		auto cap = drive("rrcp/Enqueue", registry, io, {
		    { "item", strMap({
		          { "cmd", "sync-delta" },
		          { "dst", "8f3a1c9b2e4d7011aabbccddeeff0011" },
		      }) },
		});
		bool errored = false;
		for(auto &r : cap.records)
			if(r.first == 2) errored = true;
		CHECK(errored, "Enqueue without a minter emits an error envelope");
		Volvelle::Components::rrcpBindPolicy(
		    std::string(root) + "\x1f" + "spool/rrcp", &policy, &authority);
	}
	/* Enqueue rejects a malformed dst */
	{
		auto cap = drive("rrcp/Enqueue", registry, io, {
		    { "item", strMap({ { "cmd", "sync-delta" }, { "dst", "nothex" } }) },
		});
		bool errored = false;
		for(auto &r : cap.records)
			if(r.first == 2) errored = true;
		CHECK(errored, "Enqueue rejects a malformed dst");
	}

	/* Receive: ingest + authorize + commit, emitting the CCS + record */
	{
		/* find the queued job and read its wire form */
		std::string txDir = std::string(root) + "/spool/rrcp/tx";
		VolvelleFsEntry entries[64];
		const long n = fs->list(fs->ud, "spool/rrcp/tx", entries, 64);
		assert(n > 0);
		std::string wirePath = std::string("spool/rrcp/tx/") + entries[0].name;
		uint8_t wire[65536];
		const long wlen = fs->read(fs->ud, wirePath.c_str(), wire, sizeof wire);
		assert(wlen > 0);

		auto cap = drive("rrcp/Receive", registry, io, {
		    { "spoolDir", Packet::makeStr("spool/rrcp") },
		    { "senderHash", Packet::makeStr(testIdentity) },
		    { "packetIn", Packet::makeBytes(wire, (size_t)wlen) },
		});
		bool replySeen = false, deliveredSeen = false, errorSeen = false;
		std::string replyText;
		for(auto &r : cap.records) {
			if(r.first == 0) {
				replySeen = true;
				replyText.assign((const char *)r.second.asBytes(), r.second.bytesLength());
			}
			if(r.first == 1) deliveredSeen = true;
			if(r.first == 2) errorSeen = true;
		}
		CHECK(!errorSeen, "Receive emits no error for an authorized job");
		CHECK(replySeen && replyText.find("cmd=rrcp-ccs") != std::string::npos
		    && replyText.find("accepted=") != std::string::npos,
		    "Receive emits the CCS with an accepted line");
		CHECK(deliveredSeen, "Receive emits the delivered record");
	}
	/* Receive fail-closed without a policy */
	{
		Volvelle::Components::rrcpBindPolicy(
		    std::string(root) + "\x1f" + "spool/rrcp", (Rrcp::SharePolicy *)0, (Rrcp::CapMinter *)0);
		auto cap = drive("rrcp/Receive", registry, io, {
		    { "packetIn", Packet::makeBytes((const uint8_t *)"v=1\nid=abc\nttl=x", 16) },
		});
		bool errored = false;
		for(auto &r : cap.records)
			if(r.first == 2) errored = true;
		CHECK(errored, "Receive without a bound policy emits an error envelope");
		Volvelle::Components::rrcpBindPolicy(
		    std::string(root) + "\x1f" + "spool/rrcp", &policy, &authority);
	}

	if(failures) {
		printf("rrcp-native: %d failure(s)\n", failures);
		return 1;
	}
	printf("rrcp-native: all green\n");
	return 0;
}
