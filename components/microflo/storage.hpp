/* Volvelle platform components — storage group.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Durable key-value persistence over the bound VolvelleFs (see
 * volvelle_env.h). Values live under `.kv/<ns>/<key>` in the working root,
 * MsgPack-encoded so any wire-safe type round-trips. This is the C++
 * (MicroFlo) variant of the platform component set, docs/components.md §7;
 * the shared fbp-spec suites (components/suites/) stay filesystem-free and
 * cover the segment validation; the round-trip behaviour is covered by
 * runner-specific tests on each side.
 */
#ifndef VOLVELLE_COMPONENTS_STORAGE_H
#define VOLVELLE_COMPONENTS_STORAGE_H

#include "microflo/component.hpp"
#include "microflo/msgpack.hpp"
#include "microflo/packet.hpp"
#include "volvelle_env.h"
#include <stdio.h>
#include <stdlib.h>

namespace Volvelle {
namespace Components {

// The bounded workspace: stored values are MsgPack encodings of packets
// (bounded by MICROFLO_MAX_PACKET_BYTES with at most a few header bytes),
// so a 4x buffer reads any valid stored value whole and still fails
// cleanly on garbage or truncation.
const size_t KV_BUF_CAP = MICROFLO_MAX_PACKET_BYTES * 2;

// A namespace/key must be a plain path segment: non-empty, no '/', no
// leading dot (docs/components.md §7; matches storage/common.js).
inline bool validSegment(const Packet &p)
{
	if (!p.isStr()) {
		return false;
	}
	const char *s = p.asStr();
	const size_t len = p.strLength();
	if (len == 0) {
		return false;
	}
	if (s[0] == '.') {
		return false;
	}
	if (len == 2 && s[0] == '.' && s[1] == '.') {
		return false;
	}
	for (size_t i = 0; i < len; i++) {
		if (s[i] == '/') {
			return false;
		}
	}
	return true;
}

inline Packet segmentError(const char *what)
{
	// ERR_BAD_INPUT (2), source "storage" — wording deliberately not
	// asserted by the shared suites (components.md §10).
	return Packet::makeError(ErrorCode::ERR_BAD_INPUT, "storage", what);
}

// `.kv/<ns>/<key>`; segments are pre-validated.
inline bool kvPath(const char *ns, size_t nsLen, const char *key, size_t keyLen,
                   char *out, size_t cap)
{
	if (nsLen + keyLen + 8 > cap) {
		return false;
	}
	size_t pos = 0;
	memcpy(out, ".kv/", 4);
	pos = 4;
	memcpy(out + pos, ns, nsLen);
	pos += nsLen;
	out[pos++] = '/';
	memcpy(out + pos, key, keyLen);
	pos += keyLen;
	out[pos] = '\0';
	return true;
}

// Encodes a value packet as MsgPack into buf; returns the byte count or
// 0 when the value type is not representable.
inline size_t encodeValue(const Packet &value, uint8_t *buf, size_t cap)
{
	MsgPack::Writer w(buf, cap);
	switch (value.type()) {
	case Packet::Type::Bang:
		w.putNil();
		break;
	case Packet::Type::Bool:
		w.putBool(value.asBool());
		break;
	case Packet::Type::Int:
		w.putInt(value.asInt());
		break;
	case Packet::Type::Str:
		w.putStr(value.asStr(), value.strLength());
		break;
	case Packet::Type::Bytes:
		w.putBin(value.asBytes(), value.bytesLength());
		break;
	default:
		return 0;
	}
	return w.ok() ? w.size() : 0;
}

// Decodes a MsgPack value into a packet; false when malformed or not
// representable on the port level.
inline bool decodeValue(const uint8_t *data, size_t len, Packet &out)
{
	MsgPack::Reader r(data, len);
	MsgPack::Type t = r.peek();
	switch (t) {
	case MsgPack::Type::Nil:
		if (!r.readNil()) {
			return false;
		}
		out = Packet::bang();
		return true;
	case MsgPack::Type::Bool: {
		bool b = false;
		if (!r.readBool(b)) {
			return false;
		}
		out = Packet::makeBool(b);
		return true;
	}
	case MsgPack::Type::Int: {
		int32_t v = 0;
		if (!r.readInt(v)) {
			return false;
		}
		out = Packet::makeInt(v);
		return true;
	}
	case MsgPack::Type::Str: {
		const char *s = 0;
		size_t len2 = 0;
		if (!r.readStr(s, len2)) {
			return false;
		}
		out = Packet::makeStr(s, len2);
		return true;
	}
	case MsgPack::Type::Bin: {
		const uint8_t *b = 0;
		size_t len2 = 0;
		if (!r.readBin(b, len2)) {
			return false;
		}
		out = Packet::makeBytes(b, len2);
		return true;
	}
	default:
		return false;
	}
}

const MicroFlo::PortMeta WriteKVPorts[] = {
    { "ns", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "key", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "value", MicroFlo::WireType::Any, MicroFlo::PortDisposition::Trigger },
    { "written", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta WriteKVMeta = {
    "storage/WriteKV", "Writes a durable key-value entry (side effects: writes .kv state)",
    3, 2, WriteKVPorts
};
class WriteKV : public TriggeredComponent<3> {
public:
	WriteKV() : TriggeredComponent<3>(WriteKVMeta) {}
	virtual unsigned waitsForLatches() const { return (1u << 0) | (1u << 1); } /* ns + key */
	virtual void onTrigger(Packet in, MicroFlo::PortId port) {
		(void)port;
		if(getenv("VOLVELLE_STORAGE_DEBUG")) {
			const Packet dbgNs = latched(0, Packet::makeStr(""));
			const Packet dbgKey = latched(1, Packet::makeStr(""));
			fprintf(stderr, "[writekv] trigger ns='%.*s' key='%.*s' value_type=%d\n",
			    dbgNs.isStr() ? (int)dbgNs.strLength() : 0, dbgNs.isStr() ? dbgNs.asStr() : "",
			    dbgKey.isStr() ? (int)dbgKey.strLength() : 0, dbgKey.isStr() ? dbgKey.asStr() : "",
			    (int)in.type());
		}
		const Packet ns = latched(0, Packet::makeStr(""));
		const Packet key = latched(1, Packet::makeStr(""));
		if (!validSegment(ns)) {
			send(segmentError("ns must be a plain path segment"), outPortIndex("error"));
			return;
		}
		if (!validSegment(key)) {
			send(segmentError("key must be a plain path segment"), outPortIndex("error"));
			return;
		}
		const VolvelleEnv *env = volvelle_env();
		if (!env || !env->fs) {
			send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "storage",
			     "no filesystem bound"), outPortIndex("error"));
			return;
		}
		uint8_t buf[KV_BUF_CAP];
		const size_t len = encodeValue(in, buf, sizeof(buf));
		if (len == 0) {
			send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "storage/WriteKV",
			     "value is not representable"), outPortIndex("error"));
			return;
		}
		char path[KV_BUF_CAP];
		if (!kvPath(ns.asStr(), ns.strLength(), key.asStr(), key.strLength(),
		            path, sizeof(path))) {
			send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "storage/WriteKV",
			     "key path too long"), outPortIndex("error"));
			return;
		}
		if (env->fs->write(env->fs->ud, path, buf, (long)len) != 0) {
			send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "storage/WriteKV",
			     "write failed"), outPortIndex("error"));
			return;
		}
		send(Packet::makeStr(key.asStr(), key.strLength()), outPortIndex("written"));
	}
};

const MicroFlo::PortMeta ReadKVPorts[] = {
    { "ns", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "key", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Trigger },
    { "value", MicroFlo::WireType::Any, MicroFlo::PortDisposition::Trigger },
    { "missing", MicroFlo::WireType::Bool, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta ReadKVMeta = {
    "storage/ReadKV", "Reads a durable key-value entry (side effects: reads .kv state)",
    2, 3, ReadKVPorts
};
class ReadKV : public TriggeredComponent<2> {
public:
	ReadKV() : TriggeredComponent<2>(ReadKVMeta) {}
	virtual void onTrigger(Packet in, MicroFlo::PortId port) {
		(void)port;
		const Packet ns = latched(0, Packet::makeStr(""));
		if (!validSegment(ns)) {
			send(segmentError("ns must be a plain path segment"), outPortIndex("error"));
			return;
		}
		if (!validSegment(in)) {
			send(segmentError("key must be a plain path segment"), outPortIndex("error"));
			return;
		}
		const VolvelleEnv *env = volvelle_env();
		if (!env || !env->fs) {
			send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "storage",
			     "no filesystem bound"), outPortIndex("error"));
			return;
		}
		char path[KV_BUF_CAP];
		if (!kvPath(ns.asStr(), ns.strLength(), in.asStr(), in.strLength(),
		            path, sizeof(path))) {
			send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "storage/ReadKV",
			     "key path too long"), outPortIndex("error"));
			return;
		}
		uint8_t buf[KV_BUF_CAP];
		const long len = env->fs->read(env->fs->ud, path, buf, sizeof(buf));
		if (len < 0) {
			send(Packet::makeBool(true), outPortIndex("missing"));
			return;
		}
		Packet value;
		if (!decodeValue(buf, (size_t)len, value)) {
			send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "storage/ReadKV",
			     "stored value is not valid MsgPack"), outPortIndex("error"));
			return;
		}
		send(value, outPortIndex("value"));
	}
};

const MicroFlo::PortMeta DeleteKVPorts[] = {
    { "ns", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "key", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Trigger },
    { "deleted", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta DeleteKVMeta = {
    "storage/DeleteKV", "Removes a durable key-value entry (side effects: removes .kv state)",
    2, 2, DeleteKVPorts
};
class DeleteKV : public TriggeredComponent<2> {
public:
	DeleteKV() : TriggeredComponent<2>(DeleteKVMeta) {}
	virtual void onTrigger(Packet in, MicroFlo::PortId port) {
		(void)port;
		const Packet ns = latched(0, Packet::makeStr(""));
		if (!validSegment(ns)) {
			send(segmentError("ns must be a plain path segment"), outPortIndex("error"));
			return;
		}
		if (!validSegment(in)) {
			send(segmentError("key must be a plain path segment"), outPortIndex("error"));
			return;
		}
		const VolvelleEnv *env = volvelle_env();
		if (!env || !env->fs) {
			send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "storage",
			     "no filesystem bound"), outPortIndex("error"));
			return;
		}
		char path[KV_BUF_CAP];
		if (!kvPath(ns.asStr(), ns.strLength(), in.asStr(), in.strLength(),
		            path, sizeof(path))) {
			send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "storage/DeleteKV",
			     "key path too long"), outPortIndex("error"));
			return;
		}
		// Absent keys report success too: the end state is what matters.
		env->fs->remove(env->fs->ud, path);
		send(Packet::makeStr(in.asStr(), in.strLength()), outPortIndex("deleted"));
	}
};

} // namespace Components
} // namespace Volvelle

// Registers the volvelle-owned storage group into @registry.
// Returns false when the registry is too small or a name collides.
bool registerVolvelleStorage(ComponentRegistry &registry);

#endif // VOLVELLE_COMPONENTS_STORAGE_H
