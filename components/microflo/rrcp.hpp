/* Volvelle platform components — rrcp group (the mesh spool bridge).
 * SPDX-License-Identifier: EUPL-1.2
 *
 * C++ (MicroFlo) variant of the platform component set, docs/components.md
 * §6: rrcp/Enqueue, rrcp/Drain and rrcp/Receive wrap the vendored RRCP
 * library's spool and dispatcher (vendor/rrcp). The spool directories
 * live under the working root on a native filesystem — RRCP's atomic
 * rename/fsync/mtime semantics exceed the VolvelleFs vtable, so these
 * components require env.rootPath (host binding). A per-spool registry
 * mirrors the web variant's env.rrcpSpools.
 *
 * The Dacar policy is fail-closed: without a bound policy the Receive
 * component rejects every job with an authorization error, and Enqueue
 * emits an error for share-scoped commands (no minter to mint the cap).
 */
#ifndef VOLVELLE_COMPONENTS_RRCP_H
#define VOLVELLE_COMPONENTS_RRCP_H

#include "microflo/component.hpp"
#include "microflo/packet.hpp"
#include "microflo/msgpack.hpp"
#include "volvelle_env.h"
#include "msgfile.hpp"
#include "Rrcp.h"
#include "Rrcp/Envelope.h"
#include "Rrcp/Spool.h"
#include "Rrcp/Dispatcher.h"
#include "Rrcp/Auth.h"

#include <map>
#include <memory>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

namespace Volvelle {
namespace Components {

const char RRCP_DEFAULT_SPOOL[] = "spool/rrcp";
const size_t RRCP_LINK_MDU = 431; /* envelopes above this go out as Resources */
const char RRCP_BLOB_DIR[] = "blobs/rrcp";

/* The grade letter for a numeric grade 0..3 (0=flash, A, G, W). */
inline char rrcpGradeLetter(int grade)
{
	static const char letters[4] = { '0', 'A', 'G', 'W' };
	return grade >= 0 && grade <= 3 ? letters[grade] : 'G';
}

/* The rank of a grade letter (priority order). */
inline int rrcpGradeRank(char grade)
{
	switch(grade) {
	case '0': return 0;
	case 'A': return 1;
	case 'G': return 2;
	default: return 3;
	}
}

/* The per-spool registry: PosixFs rooted at the working root, one Spool
 * per (root, spoolDir) pair, plus the bound Dacar policy (fail-closed
 * when absent). The host binds provisioning through rrcpBindPolicy. */
struct RrcpSpoolEntry {
	std::unique_ptr<Rrcp::PosixFs> fs;
	std::unique_ptr<Rrcp::Spool> spool;
	Rrcp::SharePolicy *policy; /* unowned; the host owns provisioning */
	Rrcp::CapMinter *minter;   /* unowned; mint caps for share-scoped cmds */
};
inline std::map<std::string, RrcpSpoolEntry> &rrcpSpools()
{
	static std::map<std::string, RrcpSpoolEntry> registry;
	return registry;
}

/* Binds (or replaces) the Dacar policy + minter for a spool key. The
 * host owns the policy/minter lifetime (provisioning state). */
inline void rrcpBindPolicy(const std::string &key, Rrcp::SharePolicy *policy, Rrcp::CapMinter *minter)
{
	rrcpSpools()[key].policy = policy;
	rrcpSpools()[key].minter = minter;
}

/* The spool entry for a (rootPath, spoolDir) pair; creates on first use. */
inline RrcpSpoolEntry &rrcpSpoolFor(const char *rootPath, const char *spoolDir)
{
	std::string key = std::string(rootPath ? rootPath : ".") + std::string(1, '\x1f') + spoolDir;
	
	auto &entry = rrcpSpools()[key];
	if(!entry.spool) {
		const std::string root = rootPath && *rootPath ? rootPath : ".";
		entry.fs = std::unique_ptr<Rrcp::PosixFs>(new Rrcp::PosixFs());
		entry.spool = std::unique_ptr<Rrcp::Spool>(new Rrcp::Spool(entry.fs.get(), root + "/" + spoolDir));
	}
	return entry;
}

/* Error envelope helper with a numeric code. */
inline Packet rrcpError(uint8_t code, const char *source, const char *message)
{
	return Packet::makeError(code, source, message);
}

/* Decodes a MsgPack map packet into key/value string pairs (values:
 * scalar strings; the item model's payload/args/share are strings on
 * the wire — binary payloads ride as Bytes). Returns false when the
 * packet is not a map. */
inline bool rrcpDecodeItem(const Packet &in, std::map<std::string, std::string> &item,
    std::string &payloadStr)
{
	if(!in.isBytes()) {
		return false;
	}
	Volvelle::MsgFile::MapReader r(in.asBytes(), in.bytesLength());
	if(!r.ok()) {
		return false;
	}
	char key[Volvelle::MsgFile::MAX_KEY];
	const uint8_t *value = 0;
	size_t vlen = 0;
	while(r.next(key, sizeof key, value, vlen)) {
		MsgPack::Reader vr(value, vlen);
		if(vr.peek() == MsgPack::Type::Str) {
			const char *s = 0;
			size_t slen = 0;
			if(vr.readStr(s, slen)) {
				item[key] = std::string(s, slen);
			}
		} else if(vr.peek() == MsgPack::Type::Bin) {
			const uint8_t *b = 0;
			size_t blen = 0;
			if(vr.readBin(b, blen)) {
				if(strcmp(key, "payload") == 0) {
					payloadStr.assign((const char *)b, blen);
				} else {
					item[key] = std::string((const char *)b, blen);
				}
			}
		}
	}
	return true;
}

/* Encodes a string map as a MsgPack Bytes packet. */
inline Packet rrcpEncodeMap(const std::map<std::string, std::string> &m)
{
	uint8_t buf[MICROFLO_MAX_PACKET_BYTES];
	MsgPack::Writer w(buf, sizeof buf);
	w.putMapHeader(m.size());
	for(const auto &kv : m) {
		w.putStr(kv.first.c_str(), kv.first.size());
		w.putStr(kv.second.data(), kv.second.size());
	}
	return w.ok() ? Packet::makeBytes(buf, w.size()) : Packet();
}

/* 8 lowercase hex chars of job id (random). */
inline std::string rrcpJobId()
{
	static bool seeded;
	if(!seeded) {
		unsigned int seed = (unsigned int)time(0);
		seed ^= (unsigned int)(uintptr_t)&seeded;
		srand(seed);
		seeded = true;
	}
	char out[9];
	snprintf(out, sizeof out, "%08x", (unsigned)rand() & 0xffffffff);
	return out;
}

/* ---- rrcp/Enqueue ------------------------------------------------------ */

const MicroFlo::PortMeta EnqueuePorts[] = {
    { "spoolDir", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "grade", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Latch },
    { "ttl", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Latch },
    { "item", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "id", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Trigger },
    { "state", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta EnqueueMeta = {
    "rrcp/Enqueue",
    "Persists an outbound RRCP item into the durable spool (side effects: writes the spool)",
    4, 3, EnqueuePorts
};
class Enqueue : public TriggeredComponent<4> {
	public:
		Enqueue() : TriggeredComponent<4>(EnqueueMeta) {}

		virtual void onTrigger(Packet in, MicroFlo::PortId port) {
			(void)port;
			const Packet spoolDir = latched(0, Packet::makeStr(RRCP_DEFAULT_SPOOL));
			const Packet gradeP = latched(1, Packet::makeInt(2));
			const Packet ttlP = latched(2, Packet::makeInt(604800));
			if(!spoolDir.isStr() || !in.isBytes()) {
				send(rrcpError(ErrorCode::ERR_BAD_INPUT, "rrcp/Enqueue", "item must be a MsgPack map"),
				    outPortIndex("error"));
				return;
			}
			const VolvelleEnv *env = volvelle_env();
			if(!env || !env->rootPath) {
				send(rrcpError(ErrorCode::ERR_UNKNOWN, "rrcp/Enqueue", "no filesystem bound"),
				    outPortIndex("error"));
				return;
			}
			std::map<std::string, std::string> item;
			std::string payload;
			if(!rrcpDecodeItem(in, item, payload)) {
				send(rrcpError(ErrorCode::ERR_BAD_INPUT, "rrcp/Enqueue", "item is not a MsgPack map"),
				    outPortIndex("error"));
				return;
			}
			const auto cmd = item.find("cmd");
			if(cmd == item.end() || cmd->second.empty()) {
				send(rrcpError(ErrorCode::ERR_BAD_INPUT, "rrcp/Enqueue", "item.cmd must be a non-empty command name"),
				    outPortIndex("error"));
				return;
			}
			const auto dst = item.find("dst");
			if(dst == item.end() || dst->second.size() != 32) {
				send(rrcpError(ErrorCode::ERR_BAD_INPUT, "rrcp/Enqueue", "item.dst must be a 32-hex identity hash"),
				    outPortIndex("error"));
				return;
			}
			const VolvelleRns *rns = env->rns;
			if(!rns || !rns->identityHash) {
				send(rrcpError(ErrorCode::ERR_UNKNOWN, "rrcp/Enqueue", "rrcp/Enqueue requires env.rns (the envelope src and cap)"),
				    outPortIndex("error"));
				return;
			}
			char srcHex[80];
			if(rns->identityHash(rns->ud, srcHex, sizeof srcHex) != 0) {
				send(rrcpError(ErrorCode::ERR_UNKNOWN, "rrcp/Enqueue", "no RNS identity"),
				    outPortIndex("error"));
				return;
			}
			auto &entry = rrcpSpoolFor(env->rootPath, spoolDir.asStr());

			/* the share-scoped commands need a minted cap; without a bound
			   minter this node cannot originate the job */
			const char *relation = Rrcp::requiredRelation(cmd->second);
			std::string cap;
			if(relation) {
				if(!entry.minter) {
					send(rrcpError(ErrorCode::ERR_UNKNOWN, "rrcp/Enqueue", "no capability authority bound for this share"),
					    outPortIndex("error"));
					return;
				}
				{
				/* the cap proves the sender holds the grant: the grantee is
				   our own identity hash (the Dacar model, upstream fixture
				   minting mirrors the sender check) */
				Rrcp::Bytes self;
				for(int i = 0; srcHex[i] && srcHex[i + 1]; i += 2) {
					char hi = srcHex[i], lo = srcHex[i + 1];
					auto nib = [](char c) -> int {
						return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1;
					};
					self.push_back((uint8_t)((nib(hi) << 4) | nib(lo)));
				}
				cap = entry.minter->mint(relation, self);
			}
			}

			Rrcp::Envelope envelope;
			envelope.fields["v"] = "1";
			envelope.fields["id"] = rrcpJobId();
			envelope.fields["grade"] = std::string(1, rrcpGradeLetter(gradeP.isInt() ? (int)gradeP.asInt() : 2));
			envelope.fields["src"] = srcHex;
			envelope.fields["dst"] = dst->second;
			envelope.fields["created"] = std::to_string(time(0));
			envelope.fields["ttl"] = std::to_string(ttlP.isInt() ? (long)ttlP.asInt() : 604800);
			envelope.fields["cmd"] = cmd->second;
			{
				const auto args = item.find("args");
				const auto share = item.find("share");
				std::string a = args != item.end() && !args->second.empty() ? args->second
				    : share != item.end() && !share->second.empty() ? "share=" + share->second
				    : "";
				if(!a.empty()) envelope.fields["args"] = a;
			}
			envelope.fields["flags"] = "custody,report-deliv";
			envelope.fields["cap"] = cap;
			envelope.payload.assign(payload.begin(), payload.end());

			try {
				entry.spool->enqueue(envelope);
			} catch(const Rrcp::Error &e) {
				send(rrcpError(ErrorCode::ERR_BAD_INPUT, "rrcp/Enqueue", e.what()), outPortIndex("error"));
				return;
			}
			send(Packet::makeStr(envelope.id().c_str()), outPortIndex("id"));
			std::map<std::string, std::string> state;
			state["id"] = envelope.id();
			state["grade"] = envelope.grade();
			state["filename"] = envelope.filename();
			{
				char created[16];
				snprintf(created, sizeof created, "%u", (unsigned)envelope.created());
				state["created"] = created;
				char ttl[16];
				snprintf(ttl, sizeof ttl, "%u", envelope.ttl());
				state["ttl"] = ttl;
				char bytes[16];
				snprintf(bytes, sizeof bytes, "%zu", envelope.payload.size() + envelope.serialize().size());
				state["bytes"] = bytes;
			}
			send(rrcpEncodeMap(state), outPortIndex("state"));
		}
};

/* ---- rrcp/Receive ------------------------------------------------------ */

/* Builds the compressed custody signal (SPEC.md §4.2): a grade-0
 * administrative record replying to one received job. */
inline Packet rrcpCustodySignal(const std::string &ourHex, const std::string &peerHex,
    const std::string &jobId, bool accepted, const std::string &reason)
{
	char created[16];
	snprintf(created, sizeof created, "%u", (unsigned)time(0));
	char id[9];
	snprintf(id, sizeof id, "%08x", (unsigned)rand() & 0xffffffff);
	std::string payload = accepted ? "accepted=" + jobId
	    : "rejected=" + jobId + ":" + reason;
	std::string wire = std::string("v=1\nid=") + id + "\ngrade=0\nsrc=" + ourHex
	    + "\ndst=" + peerHex + "\ncreated=" + created + "\nttl=604800\ncmd=rrcp-ccs"
	    + "\n\n" + payload + "\n";
	return Packet::makeBytes((const uint8_t *)wire.data(), wire.size());
}

const MicroFlo::PortMeta ReceivePorts[] = {
    { "spoolDir", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "senderHash", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "packetIn", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "reply", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "delivered", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta ReceiveMeta = {
    "rrcp/Receive",
    "Receives RRCP envelopes: ingest, authorize, commit, and signal custody (side effects: rx/ and seen/ writes)",
    3, 3, ReceivePorts
};
class Receive : public TriggeredComponent<3> {
	public:
		Receive() : TriggeredComponent<3>(ReceiveMeta) {}
		virtual void onTrigger(Packet in, MicroFlo::PortId port) {
			(void)port;
			const Packet spoolDir = latched(0, Packet::makeStr(RRCP_DEFAULT_SPOOL));
			const Packet senderHash = latched(1, Packet::makeStr(""));
			if(!in.isBytes()) {
				send(rrcpError(ErrorCode::ERR_BAD_INPUT, "rrcp/Receive", "packetIn must be envelope bytes"),
				    outPortIndex("error"));
				return;
			}
			const VolvelleEnv *env = volvelle_env();
			if(!env || !env->rootPath) {
				send(rrcpError(ErrorCode::ERR_UNKNOWN, "rrcp/Receive", "no filesystem bound"),
				    outPortIndex("error"));
				return;
			}
			auto &entry = rrcpSpoolFor(env->rootPath, spoolDir.asStr());
			if(!entry.policy) {
				/* fail closed: the Dacar policy is the receiver's provisioning */
				send(rrcpError(ErrorCode::ERR_UNKNOWN, "rrcp/Receive", "no Dacar policy bound for this share"),
				    outPortIndex("error"));
				return;
			}
			char ourHex[80] = "";
			if(env->rns && env->rns->identityHash)
				env->rns->identityHash(env->rns->ud, ourHex, sizeof ourHex);

			/* ingest into rx/ (parse + integrity + ingest bound) */
			Rrcp::Envelope envelope;
			try {
				envelope = entry.spool->receive(
				    Rrcp::Bytes(in.asBytes(), in.asBytes() + in.bytesLength()));
			} catch(const Rrcp::Error &e) {
				send(rrcpError(ErrorCode::ERR_BAD_INPUT, "rrcp/Receive", e.what()),
				    outPortIndex("error"));
				return;
			}

			/* dispatch rx/: replay, expiry, Dacar authorization, handler */
			std::map<std::string, Rrcp::Handler> handlers;
			handlers["sync-manifest"] = [](const Rrcp::Envelope &, const std::map<std::string, std::string> &, const Rrcp::HandlerContext &) {};
			handlers["sync-delta"] = [](const Rrcp::Envelope &, const std::map<std::string, std::string> &, const Rrcp::HandlerContext &) {};
			handlers["sync-pull"] = [](const Rrcp::Envelope &, const std::map<std::string, std::string> &, const Rrcp::HandlerContext &) {};
			Rrcp::Dispatcher dispatcher(entry.spool.get(), entry.policy, handlers);
			Rrcp::Bytes senderBytes;
			if(senderHash.isStr() && senderHash.strLength() >= 32) {
				const char *h = senderHash.asStr();
				for(int i = 0; i + 1 < (int)senderHash.strLength(); i += 2) {
					auto nib = [](char c) -> int {
						return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1;
					};
					senderBytes.push_back((uint8_t)((nib(h[i]) << 4) | nib(h[i + 1])));
				}
			}
			try {
				auto receipts = dispatcher.processRx("-", time(0), senderBytes, Rrcp::Bytes());
				for(const auto &receipt : receipts) {
					if(receipt.id != envelope.id()) continue;
					const bool ok = receipt.status == "delivered" || receipt.status == "duplicate";
					send(rrcpCustodySignal(ourHex, envelope.fields.count("src") ? envelope.fields["src"] : "",
					        receipt.id, ok,
					        ok ? "" : (receipt.reason.empty() ? receipt.status : receipt.reason)),
					    outPortIndex("reply"));
					if(receipt.status == "delivered") {
						std::map<std::string, std::string> record;
						record["id"] = receipt.id;
						record["cmd"] = receipt.cmd;
						record["src"] = receipt.src;
						(void)record;
						{
							const auto args = envelope.fields.find("args");
							if(args != envelope.fields.end()) record["args"] = args->second;
						}
						record["payload"] = std::string((const char *)envelope.payload.data(),
						    envelope.payload.size());
						send(rrcpEncodeMap(record), outPortIndex("delivered"));
					} else {
						std::string msg = "job " + receipt.id + ": " + receipt.status;
						if(!receipt.reason.empty()) msg += ": " + receipt.reason;
						send(rrcpError(ErrorCode::ERR_UNKNOWN, "rrcp/Receive", msg.c_str()),
						    outPortIndex("error"));
					}
				}
			} catch(const Rrcp::Error &e) {
				send(rrcpError(ErrorCode::ERR_UNKNOWN, "rrcp/Receive", e.what()), outPortIndex("error"));
			}
		}
};

/* ---- rrcp/Drain -------------------------------------------------------- */

const MicroFlo::PortMeta DrainPorts[] = {
    { "spoolDir", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "minBytes", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Latch },
    { "maxAge", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Latch },
    { "availGrade", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Latch },
    { "tick", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
    { "flush", MicroFlo::WireType::Bang, MicroFlo::PortDisposition::Trigger },
    { "custodyIn", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "demand", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
    { "dest", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Trigger },
    { "packetOut", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "resourceOut", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Trigger },
    { "state", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta DrainMeta = {
    "rrcp/Drain",
    "Drains the RRCP outbound queue over an RNS link (side effects: spool custody moves)",
    7, 6, DrainPorts
};
class Drain : public TriggeredComponent<7> {
	public:
		Drain() : TriggeredComponent<7>(DrainMeta) {}
		virtual void onTrigger(Packet in, MicroFlo::PortId port) {
			const VolvelleEnv *env = volvelle_env();
			if(!env || !env->rootPath) {
				send(rrcpError(ErrorCode::ERR_UNKNOWN, "rrcp/Drain", "no filesystem bound"),
				    outPortIndex("error"));
				return;
			}
			auto &entry = rrcpSpoolFor(env->rootPath,
			    latched(0, Packet::makeStr(RRCP_DEFAULT_SPOOL)).asStr());

			if(port == 6) { /* custodyIn: a CCS releasing custody jobs */
				processCcs(entry, in);
				return;
			}
			/* tick/flush: evaluate the queue */
			const int availGrade = latched(3, Packet::makeInt(3)).isInt()
			    ? (int)latched(3, Packet::makeInt(3)).asInt() : 3;
			try {
				auto jobs = entry.spool->jobs("tx");
				int eligible = 0;
				for(const auto &job : jobs)
					if(rrcpGradeRank(job.first.grade().c_str()[0]) <= availGrade) eligible++;
				send(Packet::makeInt(eligible > 0 ? 1 : 0), outPortIndex("demand"));
				if(eligible == 0) return;

				/* the highest-priority eligible job (jobs() is sorted) */
				for(const auto &job : jobs) {
					if(rrcpGradeRank(job.first.grade().c_str()[0]) > availGrade) continue;
					Rrcp::Envelope env2 = job.first;
					Rrcp::Bytes wire = env2.serialize();
					send(Packet::makeStr(env2.fields.count("dst") ? env2.fields["dst"].c_str() : ""),
					    outPortIndex("dest"));
					if(wire.size() <= RRCP_LINK_MDU) {
						send(Packet::makeBytes(wire.data(), wire.size()), outPortIndex("packetOut"));
					} else {
						/* oversized: a blob Resource for rns/SendResource */
						const std::string blobDir = std::string(RRCP_BLOB_DIR);
						entry.spool->fs()->mkdirs(blobDir);
						const std::string blobPath = blobDir + "/" + env2.filename();
						entry.spool->fs()->writeFile(blobPath, wire);
						send(Packet::makeStr(blobPath.c_str()), outPortIndex("resourceOut"));
					}
					entry.spool->toCustody(env2);
					std::map<std::string, std::string> state;
					state["id"] = env2.id();
					state["grade"] = env2.grade();
					state["status"] = "custody";
					state["filename"] = env2.filename();
					send(rrcpEncodeMap(state), outPortIndex("state"));
					return; /* one job per evaluation */
				}
			} catch(const Rrcp::Error &e) {
				send(rrcpError(ErrorCode::ERR_UNKNOWN, "rrcp/Drain", e.what()), outPortIndex("error"));
			}
		}

	private:
		void processCcs(RrcpSpoolEntry &entry, const Packet &in) {
			/* a CCS administrative record: header fields, blank line,
			   payload lines accepted=<id>… / rejected=<id>:<reason>… */
			std::string text((const char *)in.asBytes(), in.bytesLength());
			const size_t split = text.find("\n\n");
			if(split == std::string::npos) {
				send(rrcpError(ErrorCode::ERR_BAD_INPUT, "rrcp/Drain", "CCS carries no receipt ids"),
				    outPortIndex("error"));
				return;
			}
			std::map<std::string, std::string> fields;
			{
				size_t start = 0;
				while(start < split) {
					const size_t nl = text.find('\n', start);
					const size_t end = nl == std::string::npos || nl > split ? split : nl;
					const size_t eq = text.find('=', start);
					if(eq > start && eq < end) fields[text.substr(start, eq - start)] = text.substr(eq + 1, end - eq - 1);
					start = end + 1;
				}
			}
			if(fields["cmd"] != "rrcp-ccs") return;
			std::vector<std::string> ids;
			{
				const std::string payload = text.substr(split + 2);
				size_t start = 0;
				while(start < payload.size()) {
					const size_t nl = payload.find('\n', start);
					const std::string line = payload.substr(start,
					    nl == std::string::npos ? std::string::npos : nl - start);
					if(line.rfind("accepted=", 0) == 0) {
						std::string list = line.substr(9);
						size_t p = 0;
						while(p < list.size()) {
							const size_t comma = list.find(',', p);
							std::string token = list.substr(p, comma == std::string::npos ? std::string::npos : comma - p);
							if(!token.empty()) ids.push_back(token);
							if(comma == std::string::npos) break;
							p = comma + 1;
						}
					} else if(line.rfind("rejected=", 0) == 0) {
						std::string list = line.substr(9);
						size_t p = 0;
						while(p < list.size()) {
							const size_t comma = list.find(',', p);
							std::string token = list.substr(p, comma == std::string::npos ? std::string::npos : comma - p);
							if(!token.empty()) ids.push_back(token.substr(0, token.find(':')));
							if(comma == std::string::npos) break;
							p = comma + 1;
						}
					}
					if(nl == std::string::npos) break;
					start = nl + 1;
				}
			}
			if(ids.empty()) {
				send(rrcpError(ErrorCode::ERR_BAD_INPUT, "rrcp/Drain", "CCS carries no receipt ids"),
				    outPortIndex("error"));
				return;
			}
			entry.spool->clearCustody(ids);
		}
};

} // namespace Components
} // namespace Volvelle

#endif
