Volvelle
========

Volvelle is a planned personal application platform. It aims to bring [Uxn](https://100r.co/site/uxn.html), [MicroFlo](https://github.com/microflo/microflo), and [Reticulum](https://reticulum.network) together to produce a sort of a "uxn smartphone" with the [LILYGO T-Deck Max](https://lilygo.cc/products/t-deck-max).

![Volvelle logo](volvelle.svg)

## Permacomputing principles

Volvelle is a [permacomputing](https://permacomputing.net/) project, in the spirit of Ville-Matias Heikkilä's foundational [Permacomputing](https://viznut.fi/texts-en/permacomputing.html) essay: a durable personal computing platform where you write the applications and utilities you need **once**, and they keep working for the foreseeable future — the design horizon is the rest of your natural life. It is built for [descent](https://100r.co/site/permacomputing_101.html): designed for the frugal stage today, degrading cleanly toward salvage computing as links slow, energy dwindles, and hardware ages.

* **Supremely portable software.** Applications are [Uxn](https://100r.co/site/uxn.html) ROMs for the [Varvara](https://wiki.xxiivv.com/site/varvara.html) computer: a small, frozen, well-documented virtual machine with ports to essentially every architecture, from microcontrollers and e-ink handhelds to browsers. A ROM is a few kilobytes of plain data, runnable wherever a Varvara VM exists — no build step, no architecture churn. Unambiguously defined, static, easy-to-virtualize compatibility platforms are permacomputing's answer to platform rot: Varvara is frozen, and the Volvelle layer on top of it stays deliberately hot until battle-tested (Kelvin versioning, [utility.md](docs/utility.md)).
* **No gatekeepers.** The platform runs where you are — on the device, on the desktop, and as installable [progressive web apps](https://developer.mozilla.org/en-US/docs/Web/Progressive_Web_Apps), the one distribution channel mobile platforms cannot lock you out of. Apps arrive as ordinary files however they travel: no store, no mandatory signing, no sideloading concept ([HIG §1](docs/hig.md)). Authorship is still verifiable when you want it: an [rngit release signature](https://reticulum.network/manual/git.html#verified-releases) attaches an author-signed manifest to a release, so a ROM can prove it was made by who it claims to be by — and the host's [Factotum provenance](docs/factotum-like.md) model treats that as information for trust decisions, never as a requirement to run your own software. The PWA is the escape hatch, not the foundation: browsers are captured, bloated, and at odds with permacomputing on their own terms, so the durable home is always a native Varvara VM — and the ROM stays plain data in both.
* **Plain-text data.** Everything you make and keep is plain text in established formats (Markdown, Maildir, TSV, vCard, iCalendar) — greppable, diffable, and readable by any future computer, never depending on a vendor staying in business. This is self-obviation as an engineering practice: the tool must not wedge itself between you and your work — if the app disappears tomorrow, every file it owns remains fully usable in any other tool. This is a hard rule of the [utility specification](docs/utility.md), not a preference.
* **Any network, including none.** [Reticulum](https://reticulum.network) carries end-to-end encrypted traffic over whatever transports exist — LAN, Wi-Fi, cellular, LoRa, satellite uplinks, even sneakernet: a USB stick in a jacket pocket is a first-class [RRCP](https://github.com/bergie/rrcp) bearer, and nothing beats its bandwidth. The spool treats delivery as custody hand-off rather than a live connection, so apps stay correct when a message takes seconds, hours, days — a courier's round trip — or never arrives.
* **Energy-sensitive by design.** The primary target has a tiny battery and a bistable e-ink panel, so energy is the first constraint, not an afterthought: the display holds its image at zero draw, VMs execute only on events, radios run on duty cycles, and computation follows energy — bulk sync and heavy work drain when power is surplus (charging, shore power) and defer when it is scarce ([power.rom](docs/system-apps.md)).
* **Honest about the weaker link.** Host-side logic is [flow-based programming](https://en.wikipedia.org/wiki/Flow-based_programming) rather than whatever is fashionable. [FBP](http://www.jpaulmorrison.com/fbp/) dates to the early 1970s, and production flow-based systems have stayed operational for decades; graphs are inspectable data, not compiled binaries. It is the least frozen part of the stack — and still a durable bet.
* **Observable by default.** Queue depth and age, custody trails, link and battery state are first-class UI, and nothing pretends to be fine when it isn't: absent capabilities and deferred payloads render as visible states with reasons (`[ QUEUED: NO SPOOLER ]`, `[ DEFERRED ]`, tombstones), never silence.
* **Designed to be understood.** Everything is small enough to read — the specs, the ROMs, the graphs — and built to degrade rather than break: a Volvelle app remains genuinely usable standalone when every network and host service is absent.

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
