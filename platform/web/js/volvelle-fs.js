// SPDX-License-Identifier: EUPL-1.2
// In-memory filesystem backend shared by the ROM's File device and the host.
// The browser build wraps this with OPFS persistence (opfs-fs.js); Node tests
// use it directly.

const MAX_NAME = 256 // file name slot size incl. NUL, per Varvara File spec

export function normalizePath(path) {
  // Relative to the working directory root; reject anything escaping it.
  const parts = []
  for (const part of String(path).split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') return null
    parts.push(part)
  }
  return parts
}

export class VolvelleFs {
  constructor() {
    this.root = new Map() // path (joined) -> {dir: bool, data?: Uint8Array}
    this.root.set('', { dir: true })
  }

  #entry(path) {
    return this.root.get(path.join('/'))
  }

  #parentEntry(parts) {
    return this.root.get(parts.slice(0, -1).join('/'))
  }

  stat(path) {
    const parts = normalizePath(path)
    if (!parts || parts.join('').length >= MAX_NAME) return null
    const entry = this.#entry(parts)
    if (!entry) return null
    return { dir: entry.dir, size: entry.dir ? 0 : (entry.data?.length ?? 0) }
  }

  list(prefix) {
    // Entries directly under the given directory prefix.
    const dirPath = normalizePath(prefix)
    if (!dirPath) return null
    const entry = this.#entry(dirPath)
    if (!entry || !entry.dir) return null
    const base = dirPath.join('/')
    const names = new Map()
    for (const key of this.root.keys()) {
      if (!key.startsWith(base ? base + '/' : '')) continue
      const rest = base ? key.slice(base.length + 1) : key
      if (rest === '') continue
      const first = rest.split('/')[0]
      // prefer the real entry (e.g. the directory itself) over a child's
      names.set(first, this.#entry([...dirPath, first]) ?? this.root.get(key))
    }
    return [...names.entries()]
  }

  read(path) {
    const parts = normalizePath(path)
    if (!parts) return null
    const entry = this.#entry(parts)
    if (!entry || entry.dir) return null
    return entry.data ?? new Uint8Array(0)
  }

  write(path, data, { append = false } = {}) {
    const parts = normalizePath(path)
    if (!parts || parts.length === 0 || parts.join('').length >= MAX_NAME) return false
    // create missing parent directories
    for (let i = 1; i < parts.length; i++) {
      const key = parts.slice(0, i).join('/')
      if (!this.root.has(key)) this.root.set(key, { dir: true })
      else if (!this.root.get(key).dir) return false
    }
    const key = parts.join('/')
    const existing = this.root.get(key)
    if (existing?.dir) return false
    let prev = new Uint8Array(0)
    if (append && existing) prev = existing.data ?? new Uint8Array(0)
    const merged = new Uint8Array(prev.length + data.length)
    merged.set(prev, 0)
    merged.set(data, prev.length)
    this.root.set(key, { dir: false, data: merged })
    return true
  }

  mkdir(path) {
    const parts = normalizePath(path)
    if (!parts || parts.length === 0) return false
    for (let i = 1; i <= parts.length; i++) {
      const key = parts.slice(0, i).join('/')
      const existing = this.root.get(key)
      if (existing) {
        if (!existing.dir) return false
      } else {
        this.root.set(key, { dir: true })
      }
    }
    return true
  }

  remove(path) {
    const parts = normalizePath(path)
    if (!parts || parts.length === 0) return false
    const key = parts.join('/')
    if (!this.root.has(key)) return false
    this.root.delete(key)
    // drop any descendants
    for (const k of [...this.root.keys()]) {
      if (k.startsWith(key + '/')) this.root.delete(k)
    }
    return true
  }
}

// A prefix-scoped view over a shared VolvelleFs: each ROM sees its own working
// directory inside the host tree, while the host (launcher wiring, spool
// later) keeps the full picture.
export class SubFs {
	constructor(fs, prefix) {
		this.fs = fs
		this.prefix = normalizePath(prefix)?.join('/') ?? ''
	}

	#map(path) {
		const parts = normalizePath(path) ?? []
		if (!parts.length) return this.prefix
		return this.prefix + '/' + parts.join('/')
	}

	stat(path) {
		return this.fs.stat(this.#map(path))
	}

	list(prefix) {
		const parts = normalizePath(prefix) ?? []
		const full = parts.length ? this.prefix + '/' + parts.join('/') : this.prefix
		return this.fs.list(full)
	}

	read(path) {
		return this.fs.read(this.#map(path))
	}

	write(path, data, opts = {}) {
		return this.fs.write(this.#map(path), data, opts)
	}

	mkdir(path) {
		return this.fs.mkdir(this.#map(path))
	}

	remove(path) {
		return this.fs.remove(this.#map(path))
	}
}
