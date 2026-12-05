Vendored from https://github.com/attermann/microReticulum
Commit: 22432d3e9c40e9b10eeaa3cbf08988200ebb6b41 (0.5.1 line)
License: see LICENSE (upstream)

The C++ Reticulum stack: the transport layer the volvelle host and the
T-Deck Max share (docs/platform_macos.md "shared core"). Depends on the
other vendored copies: ArduinoJson (v7.4.2), Crypto, MsgPack (v0.4.2),
ArxContainer (v0.7.0), ArxTypeTraits (v0.3.2), DebugLog (v0.8.4),
microStore. Builds as a static library via its own CMakeLists (build with
RNS_BUILD_TESTS/EXAMPLES/INTEROP=OFF and the RNS_*_SOURCE_DIR overrides
pointed at the vendored copies).

Upstream collaboration: the user's fork lives at ../microReticulum
(github.com/bergie/microReticulum, upstream attermann/microReticulum).
Library-level changes follow the PR flow — patch branch off upstream
master, PR opened against upstream, then merged into the fork's
integration/volvelle branch; volvelle re-vendors from that integration
branch once the PRs land. Existing upstream PRs: stamps (#117), PKCS7
padding (#112, superseding our #114), Resource::get_link
(feature/resource-link-accessor).
- Vendored patch: Resource gains a get_link() accessor (Python
  Resource.link) — the link a received resource is transferring over, so
  resource-concluded callbacks can attribute the sender (mirrors the
  existing ResourceAdvertisement::get_link; defined in Resource.cpp to
  keep ResourceData incomplete in the header).
