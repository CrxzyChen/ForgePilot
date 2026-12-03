# Bounded history serialization and atomic persistence

Frozen before implementation. Failure remains the actual native control 2D
23.560546875 MiB growth in `native-control-evaluation-rkql4jzl`. The complete
inclusive allocation diagnostic `native-control-traffic-ktagsdas` reports about
681.420 MiB sampled request-isolate allocation traffic (including observation),
with repeated whole-history `writeAtomicJson` string serialization and writes
among its largest application stacks. This is a traffic hotspot, not proof of a
leak or a complete explanation of Windows private commit. Source snapshots are
`artifacts/engine-product/N08/history-stream-before/inputs.json`.

Change only WorkspaceHistory's disk serialization. Preserve exactly the current
JSON.stringify(history, null, 2) plus newline bytes, including property order,
unknown imported fields, entry extension fields, Unicode/surrogate escaping,
array null/omitted object-value behavior and toJSON key semantics. Preserve
mutable aliases, cursor/branch/reload, external-byte invalidation, staged
snapshot ownership and the memory-only path. Other transaction pending/receipt
writers keep their existing contract.

Serialize history entries separately; do not build a string or UTF-8 Buffer for
the entire history. At most one entry/property JSON string is transiently held,
plus bounded metadata and one reusable 64 KiB encoding buffer per history owner.
Write at most 16 Ki UTF-16 code units per encoding step, without splitting a
surrogate pair, then handle partial OS writes until all encoded bytes are saved.
Hash exactly those bytes while writing; return the digest only after successful
close and atomic rename. No retained per-entry text cache, append-only format,
history truncation, forced GC or changed memory budget.

Create a unique temporary file in the same directory and always clean up failed
serialization/write/close/rename attempts. Preserve the durable target on any
failure before rename. Do not adopt a staged snapshot on failed persistence.
The existing working in-memory mutation and later disk reload behavior remain.

Before editing, record a workload failure for whole-history serialization and
unbounded individual writes. Then require exact pre-change durable bytes and
history behavior, external replacement, undo/redo/branching, Unicode boundaries,
partial writes, zero-progress/write/rename failure cleanup, and unchanged
existing history append/reload assertions. Check the ordinary transaction
journey as well as the writer. Build a fresh isolated Studio candidate and
exercise the actual native entry before fresh numeric acceptance. Keep all old
failures; a smaller write buffer is not a memory pass.
