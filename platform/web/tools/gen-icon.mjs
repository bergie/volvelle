// SPDX-License-Identifier: EUPL-1.2
// Generate a 24x24 app icon as Uxntal data in the Varvara chr format
// (144 bytes, 9 8x8 2bpp tiles, row-major: channel 1 then channel 2 per
// tile). Used for the metadata field 83 (appicon-24x24).
//
// Usage: node tools/gen-icon.mjs <kind> > out.tal
// Kinds: 'smoke' — a ring of smoke puffs on a rounded card.
//        'gallery' — a 2x2 grid of mini widget cards (header bar,
//        toggle dot, text underline, list lines).

function ringIcon() {
	// 24x24 bitmap; colors 0 (paper/transparent) and 1 (ink) land in
	// channel 1, channel 2 stays clear
	const px = (x, y) => x >= 0 && x < 24 && y >= 0 && y < 24
	const set = new Set()
	const dist = (x, y) => Math.hypot(x - 11.5, y - 11.5)
	for (let y = 0; y < 24; y++) {
		for (let x = 0; x < 24; x++) {
			const d = dist(x, y)
			if (d <= 10.2 && d >= 6.8) set.add(y * 24 + x) // ring
			if (Math.hypot(x - 11.5, y - 11.5) <= 2.2) set.add(y * 24 + x) // dot
		}
	}
	// puff trails: three short marks rising from the ring's top-left
	for (let i = 0; i < 3; i++) {
		const bx = 5 + i, by = 6 - i
		if (px(bx, by)) set.add(by * 24 + bx)
	}
	const bytes = []
	for (let ty = 0; ty < 3; ty++) {
		for (let tx = 0; tx < 3; tx++) {
			for (let row = 0; row < 8; row++) {
				let ch1 = 0
				for (let col = 0; col < 8; col++) {
					const bit = set.has((ty * 8 + row) * 24 + (tx * 8 + col))
					ch1 = (ch1 << 1) | (bit ? 1 : 0)
				}
				bytes.push(ch1)
			}
			for (let row = 0; row < 8; row++) bytes.push(0) // channel 2
		}
	}
	return bytes
}

function galleryIcon() {
	// 2x2 grid of 10x10 widget cards on a 24px canvas; ink only,
	// channel 2 stays clear
	const set = new Set()
	const cards = [
		[1, 1], [13, 1],
		[1, 13], [13, 13],
	]
	for (const [cx, cy] of cards) {
		// card outline: 10x10 rectangle, corners knocked out for a
		// slightly rounded look
		for (let i = 0; i < 10; i++) {
			set.add(cy * 24 + cx + i) // top
			set.add((cy + 9) * 24 + cx + i) // bottom
			set.add((cy + i) * 24 + cx) // left
			set.add((cy + i) * 24 + cx + 9) // right
		}
		for (const [x, y] of [[cx, cy], [cx + 9, cy], [cx, cy + 9], [cx + 9, cy + 9]]) set.delete(y * 24 + x)
	}
	const [tlx, tly, trx, try_, blx, bly, brx, bry] = [
		1, 1, 13, 1, 1, 13, 13, 13,
	]
	// top-left card: header bar across the top
	for (let x = tlx + 2; x <= tlx + 7; x++) for (let y = tly + 2; y <= tly + 4; y++) set.add(y * 24 + x)
	// top-right card: toggle dot, centered
	for (let x = trx + 3; x <= trx + 6; x++) for (let y = try_ + 3; y <= try_ + 6; y++) {
		const d = Math.hypot(x - (trx + 4.5), y - (try_ + 4.5))
		if (d <= 2) set.add(y * 24 + x)
	}
	// bottom-left card: dotted text underline
	for (let x = blx + 2; x <= blx + 7; x += 2) set.add((bly + 6) * 24 + x)
	// bottom-right card: two list lines
	for (let x = brx + 2; x <= brx + 6; x++) {
		set.add((bry + 3) * 24 + x)
		set.add((bry + 6) * 24 + x)
	}
	const bytes = []
	for (let ty = 0; ty < 3; ty++) {
		for (let tx = 0; tx < 3; tx++) {
			for (let row = 0; row < 8; row++) {
				let ch1 = 0
				for (let col = 0; col < 8; col++) {
					const bit = set.has((ty * 8 + row) * 24 + (tx * 8 + col))
					ch1 = (ch1 << 1) | (bit ? 1 : 0)
				}
				bytes.push(ch1)
			}
			for (let row = 0; row < 8; row++) bytes.push(0) // channel 2
		}
	}
	return bytes
}

function notesIcon() {
	// a notebook page with ruled lines and a spine, on a 24px canvas;
	// ink only, channel 2 stays clear
	const set = new Set()
	// page outline: 16x20 rectangle at (4,2), corners knocked out
	for (let i = 0; i < 16; i++) {
		set.add(2 * 24 + 4 + i) // top edge
		set.add(21 * 24 + 4 + i) // bottom edge
	}
	for (let i = 0; i < 20; i++) {
		set.add((2 + i) * 24 + 4) // left edge
		set.add((2 + i) * 24 + 19) // right edge
	}
	for (const [x, y] of [[4, 2], [19, 2], [4, 21], [19, 21]]) set.delete(y * 24 + x)
	// spine: the left edge doubled for a binding look
	for (let i = 0; i < 20; i++) set.add((2 + i) * 24 + 6)
	// three ruled text lines inside the page
	for (const [from, to] of [[8, 16], [8, 17], [8, 16]]) {
		for (let x = from; x <= to; x++) {
			set.add(8 * 24 + x)
			set.add(12 * 24 + x)
			set.add(16 * 24 + x)
		}
	}
	return bytes(set)
}

function bytes(set) {
	const bytes = []
	for (let ty = 0; ty < 3; ty++) {
		for (let tx = 0; tx < 3; tx++) {
			for (let row = 0; row < 8; row++) {
				let ch1 = 0
				for (let col = 0; col < 8; col++) {
					const bit = set.has((ty * 8 + row) * 24 + (tx * 8 + col))
					ch1 = (ch1 << 1) | (bit ? 1 : 0)
				}
				bytes.push(ch1)
			}
			for (let row = 0; row < 8; row++) bytes.push(0) // channel 2
		}
	}
	return bytes
}

const kind = process.argv[2]
if (!kind) {
	console.error('usage: node gen-icon.mjs <smoke|gallery|notes>')
	process.exit(1)
}
const bytesOut = kind === 'smoke' ? ringIcon() : kind === 'gallery' ? galleryIcon() : kind === 'notes' ? notesIcon() : null
if (!bytesOut) {
	console.error(`unknown icon kind: ${kind}`)
	process.exit(1)
}
console.log('( SPDX-License-Identifier: EUPL-1.2 )')
console.log(`( 24x24 2bpp chr app icon, generated by tools/gen-icon.mjs ${kind} )`)
console.log('')
for (let i = 0; i < bytesOut.length; i += 9) {
	console.log(bytesOut.slice(i, i + 9).map((b) => b.toString(16).padStart(2, '0')).join(' '))
}
