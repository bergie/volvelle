Volvelle
========

Volvelle is a planned personal application platform. It brings [Uxn](https://100r.co/site/uxn.html), [MicroFlo](https://github.com/microflo/microflo), and [Reticulum](https://reticulum.network) together. The goal is a "Uxn smartphone" with the [LILYGO T-Deck Max](https://lilygo.cc/products/t-deck-max).

![Volvelle logo](volvelle.svg)

## Permacomputing principles

Volvelle is a [permacomputing](https://permacomputing.net/) project. It follows the spirit of Ville-Matias Heikkilä's [Permacomputing](https://viznut.fi/texts-en/permacomputing.html) essay. The goal is a personal computing platform where applications and utilities are written once and keep working. The design horizon is decades of use, not release cycles.

* **Portable software.** Applications are [Uxn](https://100r.co/site/uxn.html) ROMs for the [Varvara](https://wiki.xxiivv.com/site/varvara.html) computer. Varvara is a small virtual machine, defined by a short specification. Ports exist for many architectures: microcontrollers, e-ink handhelds, desktops, and browsers. A ROM is a few kilobytes of plain data and runs wherever a Varvara VM exists, with no build step. A static, unambiguously defined compatibility platform is permacomputing's answer to platform rot. Varvara is frozen, and the Volvelle layer above it stays at a hot Kelvin degree until tested in use ([utility.md](docs/utility.md)).
* **Distribution without gatekeepers.** Apps run on-device, on the desktop, and as installable [progressive web apps](https://developer.mozilla.org/en-US/docs/Web/Progressive_Web_Apps) (PWA). The PWA route needs no store approval. Apps are ordinary files, however they arrived. There is no store, no mandatory signing, and no sideloading concept ([HIG §1](docs/hig.md)). Authorship can be verified when wanted. An [rngit release signature](https://reticulum.network/manual/git.html#verified-releases) attaches an author-signed manifest to a release. The host's [Factotum provenance](docs/factotum-like.md) model uses that signature as input for trust decisions, never as a requirement to run software. The PWA depends on browser infrastructure outside this project's control. The durable form is a native Varvara VM, and the ROM is plain data in both cases.
* **Plain-text data.** User data is plain text in established formats: Markdown, Maildir, TSV, vCard, and iCalendar. The text stays readable without the original software. You can search it with grep and compare versions with diff, independent of any vendor. If an application disappears, its files remain usable in other tools. The [utility specification](docs/utility.md) requires this.
* **Any network, including none.** [Reticulum](https://reticulum.network) carries end-to-end encrypted traffic over whatever transports are available: LAN, Wi-Fi, cellular, LoRa, satellite uplinks, and sneakernet. A USB stick carried by hand is a supported [RRCP](https://github.com/bergie/rrcp) bearer. The spool treats delivery as custody hand-off, not as a live connection. Applications stay correct when delivery takes seconds, days, or never happens. The network layer follows the [Zen of Reticulum](https://reticulum.network/manual/zen.html): no center, portable cryptographic identities, and store-and-forward as the primary mode.
* **Energy-sensitive.** The primary target has a small battery and a bistable e-ink panel. The display holds its image at zero power draw. VMs execute only on events. Radios run on duty cycles. The host schedules bulk work for times of power surplus and defers it when power is scarce ([power.rom](docs/system-apps.md)).
* **Flow-based host logic.** The host implements its logic as [flow-based programming](https://en.wikipedia.org/wiki/Flow-based_programming) (FBP). Graphs of components are stored as inspectable data, not as compiled artifacts. [FBP](http://www.jpaulmorrison.com/fbp/) dates to the early 1970s. Flow-based systems have run in production for decades. The host graph is the least frozen part of the stack.
* **Observable states.** The interface renders queue depth and age, custody trails, link state, and battery state. Absent capabilities and deferred payloads appear as visible states with reasons (`[ QUEUED: NO SPOOLER ]`, `[ DEFERRED ]`, tombstones), not as silence.
* **Small and readable.** The specifications, ROM sources, and graphs are small enough to read. An application remains usable standalone when every network and host service is absent.

The architectural contract is in [docs/](docs/). [utility.md](docs/utility.md) and [app.md](docs/app.md) are the entry points.

## Basics

* Applications are written in [uxntal](https://wiki.xxiivv.com/site/uxntal.html) for the [Varvara computer system](https://wiki.xxiivv.com/site/varvara.html)
* MicroFlo and NoFlo graphs implement networking and other backend logic
* Applications and backend logic interact through the file system
* Access control uses [Dacar](https://github.com/bergie/dacar). Applications perform cryptographic operations through a [Factotum-like interface](docs/factotum-like.md)
* [RRCP](https://github.com/bergie/rrcp) spool directories, inspired by [UUCP](https://en.wikipedia.org/wiki/UUCP), handle network operations

## Target devices

### T-Deck Max

The T-Deck Max is an e-ink smartphone powered by an ESP32-S3. It has a hardware keyboard. It provides multiple networking options, from LoRa and Wi-Fi to cellular. This is the primary target platform for Volvelle. The primary difference from a normal Varvara computer is the 240x320 portrait e-ink screen.

### Desktop and mobile

The desktop and mobile platforms run a PWA-wrapped Uxn WASM runtime. The [NoFlo](https://noflojs.org) runtime supplies the same backend logic. Reticulum operations use [reticulum-js](https://reticulum.js.org).

## Development

We build this system with AI assistance, mostly with models from the GLM and Gemini families.
