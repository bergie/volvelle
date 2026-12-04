/* Volvelle platform components — plaintext spool message codec.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * C++ (MicroFlo) variant of the spool file format (docs/utility.md §7.6,
 * platform/web/noflo/lib/msgfile.js): `key: value` headers, one blank
 * line, flat body (`key: value`, single-space continuation lines,
 * `key:<TAB>cell<TAB>cell` rows), final `--end--` line. Limits: 2048
 * bytes per message, 32 pending files per directory.
 *
 * The codec streams between the plaintext bytes and a MsgPack map
 * {key: scalar | rows} with bounded stack buffers and no heap: entries
 * are held in one pending slot (only the most recent key can receive
 * continuations) and flushed into the map as new keys arrive. Later
 * duplicate keys are skipped (first wins); spool writers do not emit
 * them.
 */
#ifndef VOLVELLE_MSGFILE_H
#define VOLVELLE_MSGFILE_H

#include "microflo/msgpack.hpp"

#include <stdio.h>
#include <string.h>

namespace Volvelle {
namespace MsgFile {

const size_t MSG_MAX_BYTES = 2048;
const int MSG_MAX_PENDING = 32;
const char END_MARKER[] = "--end--";

const int MAX_FIELDS = 24; // per message, both sections

// Re-export of the fs entry shape for component code (avoids including
// volvelle_env.h here); the real type lives there.

const int MAX_KEY = 32;
const int MAX_TEXT = 256;  // scalar value incl. folded continuations
const int MAX_ROWS = 8;
const int MAX_CELLS = 8;
const int MAX_CELL = 64;

struct Pending {
	bool has;
	char key[MAX_KEY];
	bool isRows;
	char text[MAX_TEXT]; // scalar form
	int textLen;
	char rows[MAX_ROWS][MAX_CELLS][MAX_CELL];
	int rowLen[MAX_ROWS][MAX_CELLS];
	int cellCount[MAX_ROWS];
	int nrows;
};

// A MsgPack map encoder over a caller-owned buffer, with backpatching
// for the (count-unknown-upfront) map header.
class MapBuilder {
public:
	MapBuilder(uint8_t *buf, size_t cap)
	    : buf_(buf), cap_(cap), len_(0), ok_(true), entries_(0), patch_(0)
	{
		// map16 header with a patched count
		emit(0xDE);
		emit(0);
		emit(0);
		patch_ = 1;
	}

	bool ok() const { return ok_; }
	size_t size() const { return ok_ ? len_ : 0; }

	bool putStr(const char *s, size_t len)
	{
		if (len <= 31) {
			if (!emit(0xA0 | (uint8_t)len)) return false;
		} else if (len <= 255) {
			if (!emit(0xD9) || !emit((uint8_t)len)) return false;
		} else {
			ok_ = false;
			return false;
		}
		return raw(s, len);
	}

	bool putArrayHeader(size_t count)
	{
		if (count > 15) {
			ok_ = false;
			return false;
		}
		return emit(0x90 | (uint8_t)count);
	}

	bool finish()
	{
		if (!ok_) return false;
		buf_[patch_] = (uint8_t)(entries_ >> 8);
		buf_[patch_ + 1] = (uint8_t)(entries_ & 0xFF);
		return true;
	}

	// an encoded entry = key + value; counted for the patched header
	void entry() { entries_++; }

private:
	bool emit(uint8_t b)
	{
		if (len_ >= cap_) {
			ok_ = false;
			return false;
		}
		buf_[len_++] = b;
		return true;
	}
	bool raw(const char *s, size_t len)
	{
		if (len_ + len > cap_) {
			ok_ = false;
			return false;
		}
		memcpy(buf_ + len_, s, len);
		len_ += len;
		return true;
	}

private:
	int entries_;
	uint8_t *buf_;
	size_t cap_;
	size_t len_;
	bool ok_;
	size_t patch_;
};

// A map reader walking {str key: value} entries of an encoded record.
class MapReader {
public:
	MapReader(const uint8_t *buf, size_t len)
	    : buf_(buf), len_(len), pos_(0), count_(0), seen_(0), ok_(true)
	{
		if (len < 1) {
			ok_ = false;
			return;
		}
		const uint8_t b = buf_[0];
		if ((b & 0xF0) == 0x80) {
			count_ = b & 0x0F;
			pos_ = 1;
		} else if (b == 0xDE) {
			if (len < 3) {
				ok_ = false;
				return;
			}
			count_ = ((size_t)buf_[1] << 8) | buf_[2];
			pos_ = 3;
		} else {
			ok_ = false;
		}
	}

	bool ok() const { return ok_; }

	// Next entry: key (NUL-terminated into keyBuf) and the value's raw
	// MsgPack span [vbuf, vlen). Returns false at the end.
	bool next(char *keyBuf, size_t keyCap, const uint8_t *&vbuf, size_t &vlen)
	{
		if (!ok_ || seen_ >= count_) {
			return false;
		}
		MsgPack::Reader r(buf_ + pos_, len_ - pos_);
		const char *k = 0;
		size_t klen = 0;
		if (!r.readStr(k, klen) || klen + 1 > keyCap) {
			ok_ = false;
			return false;
		}
		memcpy(keyBuf, k, klen);
		keyBuf[klen] = '\0';
		// the value starts after the key's encoded form
		const size_t keyEnd = r.position();
		MsgPack::Reader v(buf_ + pos_ + keyEnd, len_ - pos_ - keyEnd);
		const size_t vStart = v.position();
		if (!v.skip()) {
			ok_ = false;
			return false;
		}
		vbuf = buf_ + pos_ + keyEnd + vStart;
		vlen = v.position() - vStart;
		pos_ += keyEnd + v.position();
		seen_++;
		return true;
	}

private:
	const uint8_t *buf_;
	size_t len_;
	size_t pos_;
	size_t count_;
	size_t seen_;
	bool ok_;
};

// Flushes the pending field into the map (scalar or rows form).
inline bool flushPending(MapBuilder &map, Pending &p)
{
	if (!p.has) {
		return true;
	}
	if (!map.putStr(p.key, strlen(p.key))) {
		return false;
	}
	if (!p.isRows) {
		return map.putStr(p.text, (size_t)p.textLen) && (map.entry(), true);
	}
	if (!map.putArrayHeader((size_t)p.nrows)) {
		return false;
	}
	for (int r = 0; r < p.nrows; r++) {
		if (!map.putArrayHeader((size_t)p.cellCount[r])) {
			return false;
		}
		for (int c = 0; c < p.cellCount[r]; c++) {
			if (!map.putStr(p.rows[r][c], (size_t)p.rowLen[r][c])) {
				return false;
			}
		}
	}
	map.entry();
	return true;
}

// Starts a new pending field.
inline void startPending(Pending &p, const char *key, size_t keyLen)
{
	p.has = true;
	p.isRows = false;
	p.nrows = 0;
	p.textLen = 0;
	const size_t n = keyLen < MAX_KEY - 1 ? keyLen : MAX_KEY - 1;
	memcpy(p.key, key, n);
	p.key[n] = '\0';
}

inline int findDuplicate(const char seen[][MAX_KEY], int n, const char *key)
{
	for (int i = 0; i < n; i++) {
		if (strcmp(seen[i], key) == 0) {
			return i;
		}
	}
	return -1;
}

typedef bool (*LineSink)(Pending &pending, MapBuilder &map, char (*seen)[MAX_KEY],
    int &nseen, const char *line, char *err, size_t errCap);

// Parses one section line into the pending/map stream.
inline bool parseLine(Pending &pending, MapBuilder &map, char (*seen)[MAX_KEY],
    int &nseen, const char *line, char *err, size_t errCap)
{
	const size_t lineLen = strlen(line);
	if (lineLen == 0) {
		return true;
	}
	// single-space continuation of the previous scalar value
	if (line[0] == ' ') {
		if (!pending.has || pending.isRows) {
			snprintf(err, errCap, "continuation before any key");
			return false;
		}
		if (pending.textLen + lineLen >= MAX_TEXT) {
			snprintf(err, errCap, "value too long");
			return false;
		}
		pending.text[pending.textLen++] = '\n';
		memcpy(pending.text + pending.textLen, line + 1, lineLen - 1);
		pending.textLen += (int)(lineLen - 1);
		return true;
	}
	// tab-delimited row under its key: `key:<TAB>cell...`
	const char *tab = strchr(line, '\t');
	const char *colon = strchr(line, ':');
	if (colon && tab && tab > colon && tab == colon + 1) {
		const size_t keyLen = (size_t)(colon - line);
		char rowKey[MAX_KEY];
		if (keyLen == 0 || keyLen >= MAX_KEY) {
			snprintf(err, errCap, "empty or over-long key");
			return false;
		}
		memcpy(rowKey, line, keyLen);
		rowKey[keyLen] = '\0';
		if (pending.has && strcmp(pending.key, rowKey) == 0 && pending.isRows) {
			// consecutive rows under the same key: append
			if (pending.nrows >= MAX_ROWS) {
				snprintf(err, errCap, "too many rows");
				return false;
			}
			const int r = pending.nrows;
			int c = 0;
			const char *cells = tab + 1;
			while (*cells && c < MAX_CELLS) {
				const char *next = strchr(cells, '\t');
				const size_t n = next ? (size_t)(next - cells) : strlen(cells);
				if (n >= MAX_CELL) {
					snprintf(err, errCap, "cell too long");
					return false;
				}
				memcpy(pending.rows[r][c], cells, n);
				pending.rowLen[r][c] = (int)n;
				pending.cellCount[r] = ++c;
				if (!next) break;
				cells = next + 1;
			}
			pending.nrows++;
			return true;
		}
		if (findDuplicate(seen, nseen, rowKey) >= 0) {
			snprintf(err, errCap, "duplicate key");
			return false;
		}
		if (pending.has && !flushPending(map, pending)) {
			snprintf(err, errCap, "value too long");
			return false;
		}
		memcpy(seen[nseen], rowKey, keyLen);
		seen[nseen][keyLen] = '\0';
		nseen++;
		startPending(pending, line, keyLen);
		pending.isRows = true;
		// first row: the cells after `key:\t`
		const char *cells = tab + 1;
		int c = 0;
		while (*cells && c < MAX_CELLS) {
			const char *next = strchr(cells, '\t');
			const size_t n = next ? (size_t)(next - cells) : strlen(cells);
			if (n >= MAX_CELL) {
				snprintf(err, errCap, "cell too long");
				return false;
			}
			memcpy(pending.rows[0][c], cells, n);
			pending.rowLen[0][c] = (int)n;
			pending.cellCount[0] = ++c;
			if (!next) break;
			cells = next + 1;
		}
		pending.nrows = 1;
		return true;
	}
	// tab-delimited continuation row belongs to the previous key
	if (tab && (!colon || tab < colon)) {
		if (!pending.has || !pending.isRows) {
			snprintf(err, errCap, "row before any key");
			return false;
		}
		if (pending.nrows >= MAX_ROWS) {
			snprintf(err, errCap, "too many rows");
			return false;
		}
		const int r = pending.nrows;
		int c = 0;
		const char *cells = line;
		while (*cells && c < MAX_CELLS) {
			const char *next = strchr(cells, '\t');
			const size_t n = next ? (size_t)(next - cells) : strlen(cells);
			if (n >= MAX_CELL) {
				snprintf(err, errCap, "cell too long");
				return false;
			}
			memcpy(pending.rows[r][c], cells, n);
			pending.rowLen[r][c] = (int)n;
			pending.cellCount[r] = ++c;
			if (!next) break;
			cells = next + 1;
		}
		pending.nrows++;
		return true;
	}
	// `key: value`
	if (!colon) {
		snprintf(err, errCap, "expected key: value");
		return false;
	}
	const size_t keyLen = (size_t)(colon - line);
	if (keyLen == 0 || keyLen >= MAX_KEY) {
		snprintf(err, errCap, "empty or over-long key");
		return false;
	}
	char kvKey[MAX_KEY];
	memcpy(kvKey, line, keyLen);
	kvKey[keyLen] = '\0';
	if (findDuplicate(seen, nseen, kvKey) >= 0) {
		snprintf(err, errCap, "duplicate key");
		return false;
	}
	if (pending.has && !flushPending(map, pending)) {
		snprintf(err, errCap, "value too long");
		return false;
	}
	memcpy(seen[nseen], line, keyLen);
	seen[nseen][keyLen] = '\0';
	nseen++;
	startPending(pending, line, keyLen);
	// value: skip `: ` (the canonical separator), then trimStart
	const char *value = colon + 1;
	if (*value == ' ') {
		value++;
	}
	while (*value == ' ') {
		value++;
	}
	const size_t vlen = strlen(value);
	if (vlen >= MAX_TEXT) {
		snprintf(err, errCap, "value too long");
		return false;
	}
	memcpy(pending.text, value, vlen);
	pending.textLen = (int)vlen;
	return true;
}

// Parses a plaintext spool message into a MsgPack map. Returns the map's
// encoded length, or 0 on failure with @err filled.
inline size_t parse(const uint8_t *bytes, size_t len, uint8_t *out, size_t cap,
    char *err, size_t errCap, const char *seq = 0)
{
	if (len > MSG_MAX_BYTES) {
		snprintf(err, errCap, "message is %zu bytes, limit %zu", len, MSG_MAX_BYTES);
		return 0;
	}
	// strip one trailing newline after --end--
	size_t end = len;
	if (end > 0 && bytes[end - 1] == '\n') {
		end--;
	}
	if (end < strlen(END_MARKER)
	    || memcmp(bytes + end - strlen(END_MARKER), END_MARKER, strlen(END_MARKER)) != 0) {
		snprintf(err, errCap, "missing %s terminator", END_MARKER);
		return 0;
	}
	end -= strlen(END_MARKER);
	while (end > 0 && bytes[end - 1] == '\n') {
		end--;
	}
	// exactly one blank line between the sections
 ssize_t split = -1;
	for (size_t i = 0; i + 1 < end; i++) {
		if (bytes[i] == '\n' && bytes[i + 1] == '\n') {
			if (split >= 0) {
				snprintf(err, errCap, "expected one blank line between headers and body");
				return 0;
			}
			split = (ssize_t)i;
		}
	}
	if (split < 0) {
		snprintf(err, errCap, "expected one blank line between headers and body");
		return 0;
	}

	MapBuilder map(out, cap);
	char seen[MAX_FIELDS][MAX_KEY];
	int nseen = 0;
	Pending pending;
	pending.has = false;

	// the seq id rides as the first map entry (the record's identity)
	if (seq && *seq) {
		if (!map.putStr("seq", 3) || !map.putStr(seq, strlen(seq))) {
			snprintf(err, errCap, "value too long");
			return 0;
		}
		map.entry();
		memcpy(seen[nseen], "seq", 4);
		nseen++;
	}

	// walk the two sections line by line
	size_t sectionStart = 0;
	size_t sectionEnd = (size_t)split;
	for (int section = 0; section < 2; section++) {
		if (section == 1) {
			sectionStart = (size_t)split + 2;
			sectionEnd = end;
			if (sectionStart > end) {
				sectionStart = end;
			}
		}
		size_t lineStart = sectionStart;
		while (lineStart <= sectionEnd) {
			size_t lineEnd = lineStart;
			while (lineEnd < sectionEnd && bytes[lineEnd] != '\n') {
				lineEnd++;
			}
			char line[MAX_TEXT + MAX_CELL + MAX_KEY];
			const size_t n = lineEnd - lineStart;
			if (n < sizeof line) {
				memcpy(line, bytes + lineStart, n);
				line[n] = '\0';
				if (!parseLine(pending, map, seen, nseen, line, err, errCap)) {
					return 0;
				}
			}
			lineStart = lineEnd + 1;
			if (lineEnd >= sectionEnd) {
				break;
			}
		}
		// flush at the section boundary: seen-keys reset between sections
		if (!flushPending(map, pending)) {
			snprintf(err, errCap, "value too long");
			return 0;
		}
		pending.has = false;
		nseen = 0;
	}
	if (!flushPending(map, pending) || !map.finish()) {
		snprintf(err, errCap, "value too long");
		return 0;
	}
	return map.size();
}

// Finds a top-level key's value span in an encoded map; false when absent.
inline bool mapFind(const uint8_t *mapBytes, size_t len, const char *key,
    const uint8_t *&vbuf, size_t &vlen)
{
	MapReader r(mapBytes, len);
	if (!r.ok()) {
		return false;
	}
	char k[MAX_KEY];
	while (r.next(k, sizeof k, vbuf, vlen)) {
		if (strcmp(k, key) == 0) {
			return true;
		}
	}
	return false;
}

// Serializes a MsgPack map record back to the plaintext form. Returns the
// text length, or 0 on failure with @err filled. Two passes over the map:
// header lines first (id, schema, account, in-reply-to, ref — plus
// retain: 1 when @retain and the record carries retain), then body lines.
inline size_t serialize(const uint8_t *map, size_t len, char *out, size_t cap,
    bool retain, const char *defaultSchema, char *err, size_t errCap)
{
	static const char *const headerKeys[] = { "id", "schema", "account", "in-reply-to", "ref" };
	MapReader probe(map, len);
	if (!probe.ok()) {
		snprintf(err, errCap, "payload is not a MsgPack map");
		return 0;
	}
	const uint8_t *probe_value_buf = 0;
	size_t probe_value_len = 0;
	const bool needDefaultSchema = defaultSchema && *defaultSchema
	    && !mapFind(map, len, "schema", probe_value_buf, probe_value_len);

	// pass 1: header lines
	size_t hlen = 0;
	if (needDefaultSchema
	    && (size_t)snprintf(out, cap, "schema: %s\n", defaultSchema) >= cap) {
		snprintf(err, errCap, "serialized message exceeds the limit");
		return 0;
	}
	hlen = needDefaultSchema ? strlen(out) : 0;
	{
		MapReader r(map, len);
		char key[MAX_KEY];
		const uint8_t *value = 0;
		size_t vlen = 0;
		while (r.next(key, sizeof key, value, vlen)) {
			bool isHeader = false;
			for (auto hk : headerKeys) {
				if (strcmp(key, hk) == 0) {
					isHeader = true;
				}
			}
			if (retain && strcmp(key, "retain") == 0) {
				isHeader = true;
			}
			if (!isHeader) {
				continue;
			}
			MsgPack::Reader vr(value, vlen);
			if (vr.peek() != MsgPack::Type::Str) {
				snprintf(err, errCap, "header %s must be a scalar", key);
				return 0;
			}
			const char *s = 0;
			size_t slen = 0;
			if (!vr.readStr(s, slen) || slen >= MAX_TEXT) {
				snprintf(err, errCap, "header %s is not representable", key);
				return 0;
			}
			if (memchr(s, '\n', slen) || memchr(s, '\t', slen)) {
				snprintf(err, errCap, "header %s contains newline or tab", key);
				return 0;
			}
			if (hlen + slen + strlen(key) + 4 > cap) {
				snprintf(err, errCap, "serialized message exceeds the limit");
				return 0;
			}
			hlen += (size_t)snprintf(out + hlen, cap - hlen, "%s: %.*s\n", key, (int)slen, s);
		}
	}

	// the blank line after the header section: the web codec joins header
	// lines with bare newlines, so one extra newline closes the section
	// when headers exist, and an empty header section still emits "\n\n"
	if (hlen + 2 > cap) {
		snprintf(err, errCap, "serialized message exceeds the limit");
		return 0;
	}
	if (hlen > 0) {
		out[hlen++] = '\n';
	} else {
		out[hlen++] = '\n';
		out[hlen++] = '\n';
	}

	// pass 2: body lines
	{
		MapReader r(map, len);
		char key[MAX_KEY];
		const uint8_t *value = 0;
		size_t vlen = 0;
		while (r.next(key, sizeof key, value, vlen)) {
			bool isHeader = false;
			for (auto hk : headerKeys) {
				if (strcmp(key, hk) == 0) {
					isHeader = true;
				}
			}
			if (retain && strcmp(key, "retain") == 0) {
				isHeader = true;
			}
			if (isHeader) {
				continue;
			}
			MsgPack::Reader vr(value, vlen);
			const MsgPack::Type t = vr.peek();
			if (t == MsgPack::Type::Str) {
				const char *s = 0;
				size_t slen = 0;
				if (!vr.readStr(s, slen)) {
					snprintf(err, errCap, "undecodable value");
					return 0;
				}
				if (slen >= MAX_TEXT) {
					snprintf(err, errCap, "value too long");
					return 0;
				}
				char text[MAX_TEXT];
				memcpy(text, s, slen);
				text[slen] = '\0';
				if (memchr(text, '\t', slen)) {
					snprintf(err, errCap, "body %s contains a tab; use row arrays for tabular data", key);
					return 0;
				}
				// fold newlines as single-space continuation lines
				if (hlen + slen + strlen(key) + 8 > cap) {
					snprintf(err, errCap, "serialized message exceeds the limit");
					return 0;
				}
				hlen += (size_t)snprintf(out + hlen, cap - hlen, "%s: ", key);
				for (size_t i = 0; i < slen; i++) {
					if (hlen + 3 > cap) {
						snprintf(err, errCap, "serialized message exceeds the limit");
						return 0;
					}
					if (text[i] == '\n') {
						out[hlen++] = '\n';
						out[hlen++] = ' ';
					} else {
						out[hlen++] = text[i];
					}
				}
				out[hlen++] = '\n';
			} else if (t == MsgPack::Type::Array) {
				size_t n = 0;
				if (!vr.readArrayHeader(n)) {
					snprintf(err, errCap, "undecodable rows");
					return 0;
				}
				if (n == 0) {
					if (hlen + strlen(key) + 3 > cap) {
						snprintf(err, errCap, "serialized message exceeds the limit");
						return 0;
					}
					hlen += (size_t)snprintf(out + hlen, cap - hlen, "%s:\n", key);
					continue;
				}
				for (size_t i = 0; i < n; i++) {
					const MsgPack::Type et = vr.peek();
					if (et == MsgPack::Type::Str) {
						// one row of one cell
						const char *s = 0;
						size_t slen = 0;
						if (!vr.readStr(s, slen) || slen >= MAX_CELL) {
							snprintf(err, errCap, "body %s rows must be scalars", key);
							return 0;
						}
						if (hlen + slen + strlen(key) + 8 > cap) {
							snprintf(err, errCap, "serialized message exceeds the limit");
							return 0;
						}
						hlen += (size_t)snprintf(out + hlen, cap - hlen, "%s:\t%.*s\n",
						    key, (int)slen, s);
					} else if (et == MsgPack::Type::Array) {
						size_t cn = 0;
						if (!vr.readArrayHeader(cn)) {
							snprintf(err, errCap, "undecodable row");
							return 0;
						}
						if (hlen + strlen(key) + 4 > cap) {
							snprintf(err, errCap, "serialized message exceeds the limit");
							return 0;
						}
						hlen += (size_t)snprintf(out + hlen, cap - hlen, "%s:", key);
						for (size_t c = 0; c < cn; c++) {
							const char *s = 0;
							size_t slen = 0;
							if (!vr.readStr(s, slen) || slen >= MAX_CELL) {
								snprintf(err, errCap, "body %s rows must be scalars", key);
								return 0;
							}
							if (hlen + slen + 3 > cap) {
								snprintf(err, errCap, "serialized message exceeds the limit");
								return 0;
							}
							hlen += (size_t)snprintf(out + hlen, cap - hlen, "\t%.*s",
							    (int)slen, s);
						}
						if (hlen + 2 > cap) {
							snprintf(err, errCap, "serialized message exceeds the limit");
							return 0;
						}
						out[hlen++] = '\n';
					} else {
						snprintf(err, errCap, "body %s rows must be scalars", key);
						return 0;
					}
				}
			} else {
				snprintf(err, errCap, "body %s is not representable in the flat spool subset", key);
				return 0;
			}
		}
	}

	// terminator
	if (hlen + strlen(END_MARKER) + 2 > cap) {
		snprintf(err, errCap, "serialized message exceeds the limit");
		return 0;
	}
	hlen += (size_t)snprintf(out + hlen, cap - hlen, "%s\n", END_MARKER);
	if (hlen > MSG_MAX_BYTES) {
		snprintf(err, errCap, "serialized message is %zu bytes, limit %zu", hlen, MSG_MAX_BYTES);
		return 0;
	}
	return hlen;
}

} // namespace MsgFile
} // namespace Volvelle

#endif // VOLVELLE_MSGFILE_H
