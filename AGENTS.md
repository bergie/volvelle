This repository contains the Volvelle platform:
- Specifications and documentation (in Markdown)
- Platform implementation for mobile and desktop (WASM, NoFlo, reticulum-js)
- Platform implementation for T-Deck Max (Platform.io, MicroFlo, MicroReticulum)
- Core applications like the app launcher
- Shared libraries that can be vendored to individual volvelle apps (fonts, widgets, etc)

Each implementation should be written in a way that is idiomatic to that language.

We should generally avoid 3rd party dependencies. Any dependencies used here must be vendored into the repository. Network installations should only be needed for updating/adding dependencies.

In this repository coding agents _are_ allowed to make commits. Each commit must be atomic, keep the build green, and the commit message must be a short clear single-liner.
