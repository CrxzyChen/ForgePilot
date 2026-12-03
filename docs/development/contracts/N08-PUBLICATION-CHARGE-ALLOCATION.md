# N08 publication accounting transient allocations

Frozen before implementation, 2026-10-17. Current inclusive allocation
diagnostic `N08/studio-main-allocation-rate/run-HfNWjo` completes three original
UI200/audio32 lifetimes and all 360 changing captures. Its mapped ancestor
`studio/electron/runtime-publication-charge.ts:13` accounts for approximately
17.03 MB of sampled allocation traffic. This is an estimate, not retained
memory or leak causality. The whole profile has six unassigned samples totaling
350,656 bytes, which remain explicit. The latest full Studio window still fails
private drift; no qualification is inferred from this diagnostic.

`RuntimePublicationCharge.measure` currently returns a new `{bytes,height,
immutable}` object from every recursive visit, including primitives and cached
immutable subtrees. Replace these recursive results with a numeric byte return
and per-invocation scalar height/immutability outputs. Keep those outputs local
to each measure invocation so reentrant calls cannot corrupt an outer traversal.
Retain the public `{bytes,visited}` result and weak immutable-subtree cache.

Preserve every conservative charge, validation order/error, per-call visit and
depth limit, full ArrayBuffer backing-store charge, accessor/cycle/prototype
rejection, immutable-only cache rule, cache height checks and mutable-buffer
behavior. Do not serialize, change protocol/pending budgets, retain mutable
DTOs, skip validation, alter scheduling or cache new authoring authority.

Snapshot the exact prior implementation. Differentially compare valid inputs,
limits/errors, mutable/frozen graphs, cached depth, cycles/accessors, shared and
resizable/detached buffers and reentrant proxy callbacks. Run the existing N02
port-boundary checks unchanged. Use a fixed allocation-work diagnostic to check
whether transient allocation actually decreases; timing and memory from that
instrumented check are not qualification. Rebuild the affected ordinary Studio
entry and verify the original UI/audio lifecycle before new memory acceptance.
