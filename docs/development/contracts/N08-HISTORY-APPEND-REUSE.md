# N08 durable history append reuse

Frozen before implementation, 2026-10-17. Existing failure baseline:
`artifacts/engine-functional/memory-v3-adoption/r17-evaluation-1p3b6e17/result.json`.
Current diagnostic `control-allocation-e821uzg2` completes the 2D functional
journey, with sampled `WorkspaceHistory.reload` allocations during measured
forward changes; its whole run fails 3D discovery and is not qualification.
The corrected-descriptor recollection is `control-allocation-afn1z30q`.

The existing digest cache skips unchanged reads, but append clears its identity.
After a successful owned append, the next operation hashes and then reparses
the entire saved history. An append can instead stage one canonical durable
snapshot when the preceding state was loaded, digest-bound and never exposed.
Copy only the new entry; share prior private entries and a new entry array.
Bind the candidate to the exact serialized bytes successfully atomically written.
The next reload must still stream/hash the actual file before adopting it.

Preserve mutable-reference behavior before reload: append's input remains the
visible current entry until reload. On entryAt/activeEntry access, another
mutation, failed persistence or mismatching/deleted/corrupt external bytes,
discard the staged snapshot and use the existing disk path. Do not mark current
in-memory state durable merely because the file's hash matches an earlier read.
Memory-only histories remain unchanged. At most one staged snapshot is retained;
this is O(new entry bytes + entry count) additional storage, not a second copy
of every historical payload or a process-memory cap.

Keep the original history parse-reuse assertions. Add exact pre-change parity
for immediate input aliases, aliases exposed between save/reload, sequential
appends, external replacement and failed rename. Count whole-history parses
through repeated append/reload, recording the failure before correction.
Only after semantics/work checks pass, collect one unchanged three-preset source
memory workload under the existing v3 windows. Preserve all outcomes; fewer
parses are not proof of numeric qualification.
