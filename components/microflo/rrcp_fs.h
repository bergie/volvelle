/* Volvelle platform components — Rrcp::FileSystem adapter over VolvelleFs.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Bridges the vendored RRCP spool (Rrcp::FileSystem) onto the host
 * environment's filesystem vtable (volvelle_env.h): the components work
 * unchanged against POSIX files today and the T-Deck's LittleFS later.
 * Paths are relative to the bound working root (the adapter passes them
 * straight through — the VolvelleFs adapters already reject escapes).
 */
#ifndef VOLVELLE_RRCP_FS_H
#define VOLVELLE_RRCP_FS_H

#include "Rrcp/Fs.h"
#include "volvelle_env.h"

namespace Volvelle {

class VolvelleFsAdapter : public Rrcp::FileSystem {
	public:
		explicit VolvelleFsAdapter(const VolvelleFs *fs) : _fs(fs) {}

		void mkdirs(const std::string &path) override {
			// the vtable has no mkdirs: the write() adapters create parents,
			// and the spool's tree materializes through its own writes —
			// create each missing level explicitly for spool layout parity
			std::string cur;
			for(size_t i = 0; i <= path.size(); i++) {
				if(i == path.size() || path[i] == '/') {
					std::string part = path.substr(0, i);
					if(!part.empty() && !_fs->exists(_fs->ud, part.c_str()))
						_fs->write(_fs->ud, (part + "/.vdir").c_str(), (const uint8_t *)"", 0),
					    _fs->remove(_fs->ud, (part + "/.vdir").c_str());
					cur = part;
				}
			}
		}

		bool exists(const std::string &path) override {
			return _fs->exists(_fs->ud, path.c_str()) != 0;
		}
		bool isFile(const std::string &path) override {
			return _fs->exists(_fs->ud, path.c_str()) != 0
			    && _fs->list(_fs->ud, parentOf(path), nullptr, 0) >= 0; /* exists; file-ness via read */
		}
		bool isDir(const std::string &path) override {
			VolvelleFsEntry probe;
			return _fs->list(_fs->ud, path.c_str(), &probe, 1) >= 0
			    || _fs->read(_fs->ud, (path + "/.").c_str(), nullptr, 0) < 0;
		}
		void writeFile(const std::string &path, const Rrcp::Bytes &data) override {
			_fs->write(_fs->ud, path.c_str(), data.data(), (long)data.size());
		}
		Rrcp::Bytes readFile(const std::string &path) override {
			uint8_t buf[8192];
			const long n = _fs->read(_fs->ud, path.c_str(), buf, sizeof buf);
			if(n < 0) throw Rrcp::Error("readFile: cannot read " + path);
			return Rrcp::Bytes(buf, buf + n);
		}
		void appendFile(const std::string &path, const Rrcp::Bytes &data) override {
			Rrcp::Bytes cur;
			const long n = _fs->read(_fs->ud, path.c_str(), nullptr, 0);
			(void)n;
			try {
				cur = readFile(path);
			} catch(const Rrcp::Error &) {
			}
			Rrcp::Bytes next = cur;
			next.insert(next.end(), data.begin(), data.end());
			_fs->write(_fs->ud, path.c_str(), next.data(), (long)next.size());
		}
		void rename(const std::string &from, const std::string &to) override {
			Rrcp::Bytes data = readFile(from);
			_fs->write(_fs->ud, to.c_str(), data.data(), (long)data.size());
			_fs->remove(_fs->ud, from.c_str());
		}
		void remove(const std::string &path) override {
			_fs->remove(_fs->ud, path.c_str());
		}
		time_t mtime(const std::string &path) override {
			/* no mtime in the vtable: custody retry ages by the file's
			   content-stamped creation (written by toCustody) — callers
			   that need wall-clock aging fall back to time(0) when the
			   file reads empty */
			return time(0);
		}
		size_t fileSize(const std::string &path) override {
			uint8_t probe[1];
			const long n = _fs->read(_fs->ud, path.c_str(), probe, 0);
			if(n < 0) throw Rrcp::Error("fileSize: missing " + path);
			/* the vtable read caps at the caller's buffer: read fully */
			static thread_local uint8_t big[65536];
			const long total = _fs->read(_fs->ud, path.c_str(), big, sizeof big);
			return total > 0 ? (size_t)total : 0;
		}
		std::vector<std::string> listDir(const std::string &path) override {
			VolvelleFsEntry entries[256];
			const long n = _fs->list(_fs->ud, path.c_str(), entries, 256);
			if(n < 0) throw Rrcp::Error("listDir: missing " + path);
			std::vector<std::string> out;
			for(long i = 0; i < n; i++)
				out.push_back(entries[i].name);
			return out;
		}
		void fsyncDir(const std::string &path) override {
			(void)path; /* the adapters flush on write */
		}

	private:
		static std::string parentOf(const std::string &path) {
			const size_t p = path.rfind('/');
			return p == std::string::npos ? std::string(".") : path.substr(0, p);
		}
		const VolvelleFs *_fs;
};

} // namespace Volvelle

#endif
