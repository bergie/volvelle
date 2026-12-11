/* Volvelle platform components — mailbox group (the spool bridge).
 * SPDX-License-Identifier: EUPL-1.2
 *
 * C++ (MicroFlo) variant of the platform component set, docs/components.md
 * §4. mailbox/Watch drains spool/out/<port>/<seq>.msg job files into
 * MsgPack map records; mailbox/Publish serializes records into
 * spool/in/<port>/<seq>.msg responses. One file per poll; sequence
 * counters live in the host-managed .seq dotfiles. The shared fbp-spec
 * suites cover the filesystem-free validation; the spool behaviour is
 * pinned by runner-specific tests (mailbox-native here, the web's
 * mailbox.test.mjs there).
 */
#ifndef VOLVELLE_COMPONENTS_MAILBOX_H
#define VOLVELLE_COMPONENTS_MAILBOX_H

#include "microflo/component.hpp"
#include "microflo/packet.hpp"
#include "msgfile.hpp"
#include "volvelle_env.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

namespace Volvelle {
namespace Components {

// The route name: non-empty, no ".." segment (docs/components.md §4).
inline bool validRoute(const char *s, size_t len)
{
	if (len == 0) {
		return false;
	}
	size_t start = 0;
	for (size_t i = 0; i <= len; i++) {
		if (i == len || s[i] == '/') {
			if (i - start == 2 && s[start] == '.' && s[start + 1] == '.') {
				return false;
			}
			start = i + 1;
		}
	}
	return true;
}

inline Packet routeError(const char *source)
{
	return Packet::makeError(ErrorCode::ERR_BAD_INPUT, source,
	    "port must be a non-empty route name");
}

// Counts the pending .msg files of a route directory.
inline long pendingCount(const VolvelleFs &fs, const char *dir)
{
	VolvelleFsEntry entries[MsgFile::MSG_MAX_PENDING + 1];
	const long n = fs.list(fs.ud, dir, entries, MsgFile::MSG_MAX_PENDING + 1);
	if (n < 0) {
		return 0; // absent directory: nothing pending
	}
	long count = 0;
	for (long i = 0; i < n; i++) {
		const size_t len = strlen(entries[i].name);
		if (len > 4 && strcmp(entries[i].name + len - 4, ".msg") == 0) {
			count++;
		}
	}
	return count;
}

const MicroFlo::PortMeta WatchPorts[] = {
    { "port", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "schema", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "poll", MicroFlo::WireType::Bang, MicroFlo::PortDisposition::Trigger },
    { "record", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "empty", MicroFlo::WireType::Bool, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta WatchMeta = {
    "mailbox/Watch",
    "Drains a spool/out route into decoded MsgPack records (side effects: reads and deletes spool files)",
    3, 3, WatchPorts
};
class Watch : public TriggeredComponent<3> {
public:
	Watch() : TriggeredComponent<3>(WatchMeta) {}
	virtual void onTrigger(Packet in, MicroFlo::PortId port) {
		(void)in;
		(void)port;
		if(getenv("VOLVELLE_MAILBOX_DEBUG")) {
			const Packet dbgP = latched(0, Packet::makeStr(""));
			fprintf(stderr, "[watch] trigger port=%d route='%.*s'\n", (int)port,
			    dbgP.isStr() ? (int)dbgP.strLength() : 0, dbgP.isStr() ? dbgP.asStr() : "");
		}
		const Packet route = latched(0, Packet::makeStr(""));
		const Packet schema = latched(1, Packet::makeStr(""));
		if (!route.isStr() || !validRoute(route.asStr(), route.strLength())) {
			send(routeError("mailbox/Watch"), outPortIndex("error"));
			return;
		}
		const VolvelleEnv *env = volvelle_env();
		if (!env || !env->fs) {
			send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "mailbox/Watch",
			     "no filesystem bound"), outPortIndex("error"));
			return;
		}
		const VolvelleFs &fs = *env->fs;

		char dir[224];
		snprintf(dir, sizeof dir, "spool/out/%.*s", (int)route.strLength(), route.asStr());

		// one pending file per poll, in filename order
		VolvelleFsEntry entries[MsgFile::MSG_MAX_PENDING + 1];
		const long n = fs.list(fs.ud, dir, entries, MsgFile::MSG_MAX_PENDING + 1);
		const char *picked = 0;
		for (long i = 0; i < n; i++) {
			const size_t len = strlen(entries[i].name);
			if (len > 4 && strcmp(entries[i].name + len - 4, ".msg") == 0) {
				picked = entries[i].name;
				break;
			}
		}
		if (!picked) {
			if(getenv("VOLVELLE_MAILBOX_DEBUG")) fprintf(stderr, "[watch] empty\n");
			send(Packet::makeBool(true), outPortIndex("empty"));
			return;
		}
		if(getenv("VOLVELLE_MAILBOX_DEBUG")) fprintf(stderr, "[watch] picked %s\n", picked);

		char path[256];
		snprintf(path, sizeof path, "%s/%s", dir, picked);

		uint8_t file[MsgFile::MSG_MAX_BYTES + 1];
		const long flen = readFileBounded(fs, path, file);
		if (flen == -1) {
			send(Packet::makeError(ErrorCode::ERR_PARSE, "mailbox/Watch",
			     "cannot read spool file"), outPortIndex("error"));
			return;
		}
		if (flen == -2) {
			fs.remove(fs.ud, path); // consumed either way: no loops
			send(Packet::makeError(ErrorCode::ERR_PARSE, "mailbox/Watch",
			     "message exceeds the limit"), outPortIndex("error"));
			return;
		}

		// the record's identity: the filename minus .msg
		char seq[64];
		snprintf(seq, sizeof seq, "%.*s", (int)(strlen(picked) - 4), picked);

		char perr[96];
		uint8_t map[MICROFLO_MAX_PACKET_BYTES];
		const size_t mlen = MsgFile::parse(file, (size_t)flen, map, sizeof map,
		    perr, sizeof perr, seq);
		if (mlen == 0) {
			// drop malformed files rather than looping on them
			fs.remove(fs.ud, path);
			send(Packet::makeError(ErrorCode::ERR_PARSE, "mailbox/Watch", perr),
			    outPortIndex("error"));
			return;
		}

		// optional schema gate; a mismatched job is drained and rejected
		if (schema.isStr() && schema.strLength() > 0) {
			const uint8_t *sv = 0;
			size_t svlen = 0;
			bool mismatch = true;
			char got[80];
			if (MsgFile::mapFind(map, mlen, "schema", sv, svlen)) {
				MsgPack::Reader vr(sv, svlen);
				const char *s = 0;
				size_t slen = 0;
				if (vr.readStr(s, slen)) {
					const size_t want = schema.strLength();
					if (slen == want && memcmp(s, schema.asStr(), slen) == 0) {
						mismatch = false;
					} else {
						snprintf(got, sizeof got, "schema mismatch: %.*s",
						    (int)(slen < 60 ? slen : 60), s);
					}
				} else {
					snprintf(got, sizeof got, "schema mismatch: none");
				}
			} else {
				snprintf(got, sizeof got, "schema mismatch: none");
			}
			if (mismatch) {
				fs.remove(fs.ud, path);
				send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "mailbox/Watch", got),
				    outPortIndex("error"));
				return;
			}
		}

		fs.remove(fs.ud, path);
		send(Packet::makeBytes(map, mlen), outPortIndex("record"));
	}

private:
	static long readFileBounded(const VolvelleFs &fs, const char *path, uint8_t *buf)
	{
		const long n = fs.read(fs.ud, path, buf, MsgFile::MSG_MAX_BYTES + 1);
		if (n < 0) {
			return -1;
		}
		if (n > (long)MsgFile::MSG_MAX_BYTES) {
			return -2;
		}
		return n;
	}
};

const MicroFlo::PortMeta PublishPorts[] = {
    { "port", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "schema", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Latch },
    { "retain", MicroFlo::WireType::Bool, MicroFlo::PortDisposition::Latch },
    { "record", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
    { "sent", MicroFlo::WireType::Str, MicroFlo::PortDisposition::Trigger },
    { "error", MicroFlo::WireType::Bytes, MicroFlo::PortDisposition::Trigger },
};
const MicroFlo::ComponentMeta PublishMeta = {
    "mailbox/Publish",
    "Publishes a record as a plaintext spool message in spool/in (side effects: writes spool files)",
    4, 2, PublishPorts
};
class Publish : public TriggeredComponent<4> {
public:
	Publish() : TriggeredComponent<4>(PublishMeta) {}
	virtual void onTrigger(Packet in, MicroFlo::PortId port) {
		(void)port;
		const Packet route = latched(0, Packet::makeStr(""));
		const Packet schema = latched(1, Packet::makeStr(""));
		const Packet retainP = latched(2, Packet::makeBool(false));
		if (!route.isStr() || !validRoute(route.asStr(), route.strLength())) {
			send(routeError("mailbox/Publish"), outPortIndex("error"));
			return;
		}
		if (!in.isBytes()) {
			if(getenv("VOLVELLE_MAILBOX_DEBUG")) fprintf(stderr, "[publish] record is not Bytes (type %d)\n", (int)in.type());
			send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "mailbox/Publish",
			     "payload is not a MsgPack map"), outPortIndex("error"));
			return;
		}
		const VolvelleEnv *env = volvelle_env();
		if (!env || !env->fs) {
			send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "mailbox/Publish",
			     "no filesystem bound"), outPortIndex("error"));
			return;
		}
		const VolvelleFs &fs = *env->fs;

		char dir[224];
		snprintf(dir, sizeof dir, "spool/in/%.*s", (int)route.strLength(), route.asStr());

		if (pendingCount(fs, dir) >= MsgFile::MSG_MAX_PENDING) {
			send(Packet::makeError(ErrorCode::ERR_LIMIT, "mailbox/Publish",
			     "route is full"), outPortIndex("error"));
			return;
		}

		// advance the host-managed sequence counter
		char seqPath[256];
		snprintf(seqPath, sizeof seqPath, "%s/.seq", dir);
		uint8_t seqRaw[16];
		const long slen = fs.read(fs.ud, seqPath, seqRaw, sizeof seqRaw - 1);
		long last = 0;
		if (slen > 0) {
			seqRaw[slen] = '\0';
			char *endp = 0;
			const long v = strtol((char *)seqRaw, &endp, 10);
			if (endp != (char *)seqRaw && v >= 0 && v < 99999999) {
				last = v;
			}
		}
		char seq[12];
		snprintf(seq, sizeof seq, "%08ld", last + 1);
		uint8_t seqText[12];
		const int stlen = snprintf((char *)seqText, sizeof seqText, "%s\n", seq);

		char serr[96];
		char text[MsgFile::MSG_MAX_BYTES + 1];
		const size_t tlen = MsgFile::serialize(in.asBytes(), in.bytesLength(),
		    text, sizeof text, retainP.isBool() && retainP.asBool(),
		    schema.isStr() ? schema.asStr() : "", serr, sizeof serr);
		if (tlen == 0) {
			send(Packet::makeError(ErrorCode::ERR_BAD_INPUT, "mailbox/Publish", serr),
			    outPortIndex("error"));
			return;
		}

		char path[256];
		snprintf(path, sizeof path, "%s/%s.msg", dir, seq);
		const int seqW = fs.write(fs.ud, seqPath, seqText, stlen);
		const int msgW = fs.write(fs.ud, path, (const uint8_t *)text, (long)tlen);
		if (getenv("VOLVELLE_MAILBOX_DEBUG")) fprintf(stderr, "[publish] seqW=%d msgW=%d path=%s\n", seqW, msgW, path);
		if (seqW != 0 || msgW != 0) {
			send(Packet::makeError(ErrorCode::ERR_UNKNOWN, "mailbox/Publish",
			     "write failed"), outPortIndex("error"));
			return;
		}
		send(Packet::makeStr(seq), outPortIndex("sent"));
	}
};

} // namespace Components
} // namespace Volvelle

#endif // VOLVELLE_COMPONENTS_MAILBOX_H
