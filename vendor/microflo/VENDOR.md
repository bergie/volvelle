Vendored from https://github.com/microflo/microflo
Ref: master HEAD f88edc6ab49d0cc3c6929979c62aa0d45e7665c2 (2026-12-16, the
merge of the modernize line incl. the volvelle component groups, the
subgraph runtime, and the fbpspec datasheet runner; the v0.3.x tags are
the 2014-era releases and predate the modernized layout)
License: MIT (see LICENSE)

Local patches (re-applied on the snapshot):
- test_fbpspec.cpp registers registerVolvelleComponents (the pure set plus
  the volvelle groups) so the shared suites cover the volvelle-owned
  components in the cross runner too.
- The runner header carries the datasheet step form and the volvelle
  envelope operator upstream; the volvelle-side registration call is the
  only local delta on test_fbpspec.cpp.
- The graph loader accepts both the canonical fbp-graph document and the
  classic NoFlo .json dialect (nodes/edges/inits), which the web runtime
  consumes natively — one bundle graph format across all hosts.
- fbpruntime/RnsTransport and UDPInterface defer to the microReticulum
  vendoring; the pure component layer compiles without them.

Upstream notes:
- The fbp-spec conformance runner (upstream test/test_fbpspec/) runs the
  shared volvelle component suites (platform/web/noflo/spec) against the
  compiled-in C++ components; the suite files are the cross-runtime
  conformance contract (components.md §10).
