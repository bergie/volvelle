/* Volvelle platform components — rrcp sync group (folder sync).
 * SPDX-License-Identifier: EUPL-1.2
 *
 * C++ (MicroFlo) variant of the platform component set, docs/components.md
 * §6: rrcp/ScanTree and rrcp/ApplyDelta wrap the vendored RRCP sync
 * engine. The share state (the `.rrcp-index` ndb file) lives in the
 * share root on the native filesystem — the components need
 * env.rootPath. The per-share registry mirrors the web variant's
 * openShare().
 */
#ifndef VOLVELLE_COMPONENTS_RRCP_SYNC_H
#define VOLVELLE_COMPONENTS_RRCP_SYNC_H

#include "microflo/component.hpp"
#include "microflo/packet.hpp"
#include "microflo/msgpack.hpp"
#include "volvelle_env.h"
#include "Rrcp.h"
#include "Rrcp/Sync/Engine.h"
#include "Rrcp/Sync/Index.h"
#include "Rrcp/Sync/Scanner.h"

#include <map>
#include <memory>
#include <stdio.h>
#include <string.h>

namespace Volvelle {
namespace Components {

/* The per-share registry: one SyncEngine per (rootPath, shareRoot)
 * pair, with the index persisted to `.rrcp-index` in the share root. */
struct RrcpShareEntry {
	std::unique_ptr<Rrcp::PosixFs> fs;
	std::unique_ptr<Rrcp::SyncIndex> index;
	std::unique_ptr<Rrcp::SyncEngine> engine;
	std::string persistPath;
		std::string shareAbs;
};
inline std::map<std::string, RrcpShareEntry> &rrcpShares()
{
	static std::map<std::string, RrcpShareEntry> registry;
	return registry;
}

/* The share name: the last path component of the root. */
inline std::string rrcpShareName(const std::string &root)
{
	const size_t p = root.rfind('/');
	return p == std::string::npos ? root : root.substr(p + 1);
}

/* Loads (or creates) the SyncEngine for a share root. */
inline RrcpShareEntry &rrcpShareFor(const char *rootPath, const char *shareRoot)
{
	std::string key = std::string(rootPath ? rootPath : ".") + "\x1f" + shareRoot;
	auto &entry = rrcpShares()[key];
	if(!entry.engine) {
		const std::string root = rootPath && *rootPath ? rootPath : ".";
		entry.fs = std::unique_ptr<Rrcp::PosixFs>(new Rrcp::PosixFs());
		const std::string shareAbs = root + "/" + shareRoot;
		entry.persistPath = shareAbs + "/.rrcp-index";
		entry.shareAbs = shareAbs;

		/* load the persisted index, or create a fresh one */
		const std::string shareName = rrcpShareName(shareRoot);
		char nodeName[80];
		snprintf(nodeName, sizeof nodeName, "volvelle-node");
		Rrcp::SyncIndex idx(shareName, shareAbs, nodeName);
		bool have = false;
		try {
			Rrcp::Bytes stored = entry.fs->readFile(entry.persistPath);
			idx = Rrcp::SyncIndex::parse(stored);
			have = true;
		} catch(const Rrcp::Error &) {
			have = false;
		}
		(void)have;

		entry.index = std::unique_ptr<Rrcp::SyncIndex>(new Rrcp::SyncIndex(idx));
		entry.engine = std::unique_ptr<Rrcp::SyncEngine>(new Rrcp::SyncEngine(
		    *entry.index, shareAbs, entry.fs.get(), -1, entry.persistPath));
	}
	return entry;
}

inline void rrcpSharePersist(RrcpShareEntry &entry)
{
	entry.engine->persist();
}

/* The wire-safe route-name validation shared by both components. */
inline bool rrcpValidRoot(const char *s, size_t len)
{
	if(len == 0) return false;
	size_t start = 0;
	for(size_t i = 0; i <= len; i++) {
		if(i == len || s[i] == '/') {
			if(i - start == 2 && s[start] == '.' && s[start + 1] == '.') return false;
			start = i + 1;
		}
	}
	return true;
}

/* A valid share-index node name (alphanumeric first, then [A-Za-z0-9_-]). */
inline bool rrcpValidNodeId(const char *s, size_t len)
{
	if(len == 0) return false;
	if(!(s[0] >= '0' && s[0] <= '9') && !(s[0] >= 'A' && s[0] <= 'Z') && !(s[0] >= 'a' && s[0] <= 'z'))
		return false;
	for(size_t i = 1; i < len; i++) {
		const char c = s[i];
		if(!((c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')
		    || c == '_' || c == '-'))
			return false;
	}
	return true;
}

/* The classifies-delivery-payload helper (delta / manifest / pull). */
enum class RrcpDeliveryShape { Delta, Manifest, Pull };
inline RrcpDeliveryShape rrcpDeliveryShape(const uint8_t *data, size_t len)
{
	std::string first;
	for(size_t i = 0; i < len && data[i] != '\n'; i++)
		first += (char)data[i];
	if(first.rfind("#! ", 0) == 0) return RrcpDeliveryShape::Delta;
	if(first.rfind("path=", 0) == 0) return RrcpDeliveryShape::Manifest;
	return RrcpDeliveryShape::Pull;
}

/* Builds a MsgPack map {cmd, share, payload} for rrcp/Enqueue. */
inline Packet rrcpSyncJob(const char *cmd, const std::string &share,
    const uint8_t *payload, size_t plen)
{
	uint8_t buf[MICROFLO_MAX_PACKET_BYTES * 2];
	MsgPack::Writer w(buf, sizeof buf);
	w.putMapHeader(3);
	const char cmd0 = cmd[0];
	w.putStr("cmd", 3);
	w.putStr(cmd, strlen(cmd));
	(void)cmd0;
	w.putStr("share", 5);
	w.putStr(share.c_str(), share.size());
	w.putStr("payload", 7);
	w.putBin(payload, plen);
	return w.ok() ? Packet::makeBytes(buf, w.size()) : Packet();
}

/* ---- rrcp/ScanTree ------------------------------------------------------ */

const MicroFlo::PortMeta ScanTreePorts[] = {
    { "root", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "nodeId", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "scan", MicroFlo::WireType::Bang, MicroFlo::PortDisposition::Trigger },
    { "manifest", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "pending", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta ScanTreeMeta = {
    "rrcp/ScanTree",
    "Scans a share root and emits the sync-manifest item for rrcp/Enqueue (side effects: writes the share index)",
    3, 3, ScanTreePorts
};
class ScanTree : public TriggeredComponent<3> {
	public:
		ScanTree() : TriggeredComponent<3>(ScanTreeMeta) {}
		virtual void onTrigger(Packet in, MicroFlo::PortId port) {
			(void)in;
			(void)port;
			const Packet rootP = latched(0, Packet::makeStr(""));
			const Packet nodeP = latched(1, Packet::makeStr(""));
			if(!rootP.isStr() || !rrcpValidRoot(rootP.asStr(), rootP.strLength())) {
				send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "rrcp/ScanTree",
				     "root must be a non-empty path without traversal"), outPortIndex("error"));
				return;
			}
			if(!nodeP.isStr() || !rrcpValidNodeId(nodeP.asStr(), nodeP.strLength())) {
				send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "rrcp/ScanTree",
				     "nodeId must be a share-index node name"), outPortIndex("error"));
				return;
			}
			const VolvelleEnv *env = volvelle_env();
			if(!env || !env->rootPath) {
				send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "rrcp/ScanTree",
				     "no filesystem bound"), outPortIndex("error"));
				return;
			}
			auto &share = rrcpShareFor(env->rootPath, rootP.asStr());
			try {
				const Rrcp::ScanResult result = share.engine->scan();
				rrcpSharePersist(share);
				const std::string shareName = rrcpShareName(rootP.asStr());
				Rrcp::Bytes manifest = share.engine->manifestPayload();
					/* the scan's changed entries may land in the index after the
				   engine's internal persist — re-read them (manifests never
				   silently drop entries) */
				if(manifest.empty() && !share.index->entries.empty()) {
					std::vector<Rrcp::FileEntry> entries;
					for(const auto &e : share.index->entries)
						entries.push_back(e.second);
					manifest = Rrcp::SyncEngine(*share.index, share.shareAbs, share.fs.get()).manifestPayload();
				}
				send(rrcpSyncJob("sync-manifest", shareName, manifest.data(), manifest.size()),
				    outPortIndex("manifest"));
				send(Packet::makeInt((int32_t)result.changed.size()), outPortIndex("pending"));
			} catch(const Rrcp::Error &e) {
				send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "rrcp/ScanTree", e.what()),
				    outPortIndex("error"));
			}
		}
};

/* ---- rrcp/ApplyDelta ----------------------------------------------------- */

const MicroFlo::PortMeta ApplyDeltaPorts[] = {
    { "root", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "nodeId", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "delivery", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "enqueue", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "conflict", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "synced", MicroFlo::WireType::Int, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta ApplyDeltaMeta = {
    "rrcp/ApplyDelta",
    "Applies inbound folder-sync deliveries and answers with sync jobs (side effects: writes the share)",
    3, 4, ApplyDeltaPorts
};
class ApplyDelta : public TriggeredComponent<3> {
	public:
		ApplyDelta() : TriggeredComponent<3>(ApplyDeltaMeta) {}
		virtual void onTrigger(Packet in, MicroFlo::PortId port) {
			(void)port;
			const Packet rootP = latched(0, Packet::makeStr(""));
			const Packet nodeP = latched(1, Packet::makeStr(""));
			if(!in.isBytes() || in.bytesLength() == 0) {
				send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "rrcp/ApplyDelta",
				     "delivery must be a non-empty payload"), outPortIndex("error"));
				return;
			}
			if(!rootP.isStr() || !rrcpValidRoot(rootP.asStr(), rootP.strLength())) {
				send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "rrcp/ApplyDelta",
				     "root must be a non-empty path without traversal"), outPortIndex("error"));
				return;
			}
			if(!nodeP.isStr() || !rrcpValidNodeId(nodeP.asStr(), nodeP.strLength())) {
				send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "rrcp/ApplyDelta",
				     "nodeId must be a share-index node name"), outPortIndex("error"));
				return;
			}
			const VolvelleEnv *env = volvelle_env();
			if(!env || !env->rootPath) {
				send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "rrcp/ApplyDelta",
				     "no filesystem bound"), outPortIndex("error"));
				return;
			}
			auto &share = rrcpShareFor(env->rootPath, rootP.asStr());
			const std::string shareName = rrcpShareName(rootP.asStr());
			const RrcpDeliveryShape shape = rrcpDeliveryShape(in.asBytes(), in.bytesLength());

			try {
				if(shape == RrcpDeliveryShape::Delta) {
					const Rrcp::ApplyResult result = share.engine->applyDelta(
					    Rrcp::Bytes(in.asBytes(), in.asBytes() + in.bytesLength()));
					rrcpSharePersist(share);
					send(Packet::makeInt(
					        (int32_t)(result.written.size() + result.deleted.size())),
					    outPortIndex("synced"));
					if(!result.conflicts.empty()) {
						std::string paths;
						for(const auto &c : result.conflicts)
							paths += c.second + "\n";
						send(rrcpSyncJob("conflict", shareName,
						        (const uint8_t *)paths.data(), paths.size()),
						    outPortIndex("conflict"));
					}
					return;
				}
				if(shape == RrcpDeliveryShape::Manifest) {
					const Rrcp::ManifestDecision decision = share.engine->receiveManifest(
					    Rrcp::Bytes(in.asBytes(), in.asBytes() + in.bytesLength()));
					rrcpSharePersist(share);
					if(!decision.pull.empty()) {
						std::string pull;
						for(const auto &p : decision.pull)
							pull += p + "\n";
						send(rrcpSyncJob("sync-pull", shareName,
						        (const uint8_t *)pull.data(), pull.size()),
						    outPortIndex("enqueue"));
					}
					if(decision.delta.size() > 0) {
						send(rrcpSyncJob("sync-delta", shareName,
						        decision.delta.data(), decision.delta.size()),
						    outPortIndex("enqueue"));
					}
					if(!decision.conflicts.empty()) {
						std::string paths;
						for(const auto &c : decision.conflicts)
							paths += c + "\n";
						send(rrcpSyncJob("conflict", shareName,
						        (const uint8_t *)paths.data(), paths.size()),
						    outPortIndex("conflict"));
					}
					return;
				}
				/* sync-pull request: answer with the file delta for the paths */
				{
					std::vector<std::string> paths;
					{
						std::string text((const char *)in.asBytes(), in.bytesLength());
						size_t start = 0;
						while(start < text.size()) {
							const size_t nl = text.find('\n', start);
							std::string line = text.substr(start,
							    nl == std::string::npos ? std::string::npos : nl - start);
							/* trim */
							while(!line.empty() && (line.front() == ' ' || line.front() == '\t')) line.erase(0, 1);
							while(!line.empty() && (line.back() == ' ' || line.back() == '\t')) line.pop_back();
							if(!line.empty()) paths.push_back(line);
							if(nl == std::string::npos) break;
							start = nl + 1;
						}
					}
					if(paths.empty()) {
						send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "rrcp/ApplyDelta",
						     "pull delivery carries no paths"), outPortIndex("error"));
						return;
					}
					Rrcp::Bytes delta = share.engine->buildPullDelta(paths);
					if(delta.size() > 0) {
						send(rrcpSyncJob("sync-delta", shareName, delta.data(), delta.size()),
						    outPortIndex("enqueue"));
					}
				}
			} catch(const Rrcp::Error &e) {
				send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "rrcp/ApplyDelta", e.what()),
				    outPortIndex("error"));
			}
		}
};

} // namespace Components
} // namespace Volvelle

#endif
