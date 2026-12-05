Vendored from https://github.com/bergie/rrcp
Branch: main
Commit: 516605e5310a72aa6e5b9aae4933fa827576a165
License: see LICENSE
- Vendored patch: Dispatcher.h's HandlerContext receipt fields (paperTitle,
  paperSource, paperContent) are mutable — the lxm handler assigns them
  through the const-ref context, which does not compile as-is upstream.
- The snapshot was taken while the upstream tree had uncommitted Auth.*
  work; re-vendor when the upstream settles.
