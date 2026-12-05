Vendored from https://github.com/bergie/rrcp
Branch: main
Commit: 516605e (Implement custody retry in the C++ transport)
License: CC0 1.0 (dedicated to the public domain)

Dacar pins: authorization resolves through the vendored Dacar
(vendor/dacar); re-vendor both when the RRCP stack settles.
- Vendored patch: Dispatcher.h's HandlerContext receipt fields (paperTitle,
  paperSource, paperContent) are mutable — the lxm handler assigns them
  through the const-ref context, which does not compile as-is upstream.
- Vendored patch: Transport::outboundEstablished now sets
  set_resource_concluded_callback, symmetric with inboundLinkEstablished.
  Without it the C++ port's ACCEPT_APP handler never fires the resource
  completion callback on the dialing side of a link, so envelopes
  arriving over an outbound link (a provisioned peer receiving the
  owner's push) are silently dropped at the final assembly step.
- Vendored patch: Transport::resourceConcluded takes the sender identity
  from resource.get_link() (the link the resource rode in on) with
  _lastInboundLink as fallback — on the dialing side _lastInboundLink is
  NONE and the dispatch capability check would reject every received
  envelope as unauthenticated.
- The snapshot was taken while the upstream tree had uncommitted Auth.*
  work (the lxm grant-sync handler); re-vendor when the upstream settles.
