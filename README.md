Volvelle
========

Volvelle is a planned personal application platform. It aims to bring [Uxn](https://100r.co/site/uxn.html), [MicroFlo](https://github.com/microflo/microflo), and [Reticulum](https://reticulum.network) together to produce a sort of a "uxn smartphone" with the [LILYGO T-Deck Max](https://lilygo.cc/products/t-deck-max).

![Volvelle logo](volvelle.svg)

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
