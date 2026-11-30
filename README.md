Volvelle
========

Volvelle is a planned personal application platform. It aims to bring [Uxn](https://100r.co/site/uxn.html), [MicroFlo](https://github.com/microflo/microflo), and [Reticulum](https://reticulum.network) together to produce a sort of a "uxn smartphone" with the [LILYGO T-Deck Max](https://lilygo.cc/products/t-deck-max).

![Volvelle logo](volvelle.svg)

## Permacomputing principles

Volvelle is a [permacomputing](https://permacomputing.net/) project, in the spirit of Ville-Matias Heikkilä's [Permacomputing](https://viznut.fi/texts-en/permacomputing.html) essay: the goal is a personal computing platform where applications and utilities are written once and keep working — the design horizon is decades of use, not release cycles. It is designed for [descent](https://100r.co/site/permacomputing_101.html): for the frugal stage today, degrading toward salvage computing as resources shrink.

* **Portable software.** Applications are [Uxn](https://100r.co/site/uxn.html) ROMs for the [Varvara](https://wiki.xxiivv.com/site/varvara.html) computer: a small virtual machine, defined by a short specification, with ports to many architectures — microcontrollers, e-ink handhelds, desktops, browsers. A ROM is a few kilobytes of plain data and runs wherever a Varvara VM exists, with no build step. A static, unambiguously defined compatibility platform is permacomputing's answer to platform rot: Varvara is frozen, and the Volvelle layer above it stays at a hot Kelvin degree until battle-tested ([utility.md](docs/utility.md)).
* **Distribution without gatekeepers.** Apps run on-device, on the desktop, and as installable [progressive web apps](https://developer.mozilla.org/en-US/docs/Web/Progressive_Web_Apps); the PWA route needs no store approval. Apps are ordinary files, however they arrived: there is no store, no mandatory signing, and no sideloading concept ([HIG §1](docs/hig.md)). Authorship can be verified when wanted: an [rngit release signature](https://reticulum.network/manual/git.html#verified-releases) attaches an author-signed manifest to a release, and the host's [Factotum provenance](docs/factotum-like.md) model uses that as input for trust decisions, never as a requirement to run software. The PWA depends on browser infrastructure outside this project's control; the durable form is a native Varvara VM, and the ROM is plain data in both cases.
* **Plain-text data.** User data is plain text in established formats (Markdown, Maildir, TSV, vCard, iCalendar), readable without the original software — greppable, diffable, and independent of any vendor. If an application disappears, its files remain usable in other tools; the [utility specification](docs/utility.md) requires this.
* **Any network, including none.** [Reticulum](https://reticulum.network) carries end-to-end encrypted traffic over whatever transports are available — LAN, Wi-Fi, cellular, LoRa, satellite uplinks, and sneakernet: a USB stick carried by hand is a supported [RRCP](https://github.com/bergie/rrcp) bearer. The spool treats delivery as custody hand-off rather than a live connection, and applications are written to remain correct when delivery takes seconds, days, or never happens. The network layer follows the [Zen of Reticulum](https://reticulum.network/manual/zen.html): no center, portable cryptographic identities, store-and-forward as the primary mode.
* **Energy-sensitive.** The primary target has a small battery and a bistable e-ink panel. The display holds its image at zero power draw, VMs execute only on events, radios run on duty cycles, and bulk work is scheduled for when power is surplus and deferred when it is scarce ([power.rom](docs/system-apps.md)).
* **Flow-based host logic.** Host-side logic is [flow-based programming](https://en.wikipedia.org/wiki/Flow-based_programming): graphs of components, stored as inspectable data rather than compiled artifacts. [FBP](http://www.jpaulmorrison.com/fbp/) dates to the early 1970s, and flow-based systems have run in production for decades. It is the least frozen part of the stack.
* **Observable states.** Queue depth and age, custody trails, link state, and battery state are rendered in the interface. Absent capabilities and deferred payloads appear as visible states with reasons (`[ QUEUED: NO SPOOLER ]`, `[ DEFERRED ]`, tombstones), not silence.
* **Small and readable.** The specifications, ROM sources, and graphs are small enough to read. An application remains usable standalone when every network and host service is absent.

The architectural contract is in [docs/](docs/) — [utility.md](docs/utility.md) and [app.md](docs/app.md) are the entry points.

## Basics

* Applications are written in [uxntal](https://wiki.xxiivv.com/site/uxntal.html) targeting the [varvara computer system](https://wiki.xxiivv.com/site/varvara.html)
* Networking and other backend logic is implemented in MicroFlo/NoFlo graphs
* Interaction between the applications and the backend logic is through file system
* Access control is handled with [Dacar](https://github.com/bergie/dacar) and applications can perform cryptographic operations using a [Factotum-like interface](docs/factotum-like.md)
* Network operations are handled using [UUCP](https://en.wikipedia.org/wiki/UUCP) inspired [RRCP](https://github.com/bergie/rrcp) spool directories

## Target devices

### T-Deck Max

e-ink "smartphone" powered by ESP32-S3. Has a hardware keyboard and provides multiple networking options from LoRa and WiFi to cellular.
This is the primary target platform for volvelle.

Primary difference to normal varvara is the 320x240 e-ink screen.

### Desktop/mobile

Supported via PWA-wrapped Uxn WASM runtime. Same backend logic is possible thanks to [NoFlo](https://noflojs.org), and Reticulum operations are possible using [reticulum-js](https://reticulum.js.org).

## Development

This system is being built with AI assistance, mostly GLM and Gemini families.
