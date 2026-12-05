Vendored from https://github.com/bergie/microReticulum
Branch: integration/volvelle
Commit: a58f4cd (stamps #117 + PKCS7 #112 + local shared-instance #119 + Resource::get_link #118)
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
padding (#112, superseding our #114), Resource::get_link (#118), local
shared-instance interfaces (#119).
