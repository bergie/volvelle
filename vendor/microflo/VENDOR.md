Vendored from https://github.com/microflo/microflo
Branch: modernize
Commit: 9a4cd4380a9fdb72c284d27cb2e0de4a5872e0a8
License: MIT (see LICENSE)

Upstream notes:
- The fbp-spec conformance runner (upstream test/test_fbpspec/) runs the
  shared volvelle component suites (platform/web/noflo/spec) against the
  compiled-in C++ components; the suite files are the cross-runtime
  conformance contract (components.md §10).
- fbpruntime/RnsTransport and UDPInterface defer to the microReticulum
  vendoring; the pure component layer compiles without them.
