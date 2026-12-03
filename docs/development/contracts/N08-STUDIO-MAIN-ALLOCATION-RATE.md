# Main allocation-rate attribution after observer isolation

Frozen before the diagnostic, 2026-10-17. The full isolated-observer matrix at
`artifacts/engine-product/N08/studio-memory-matrix-tf6syt5v/result.json` fails
its second window; all original work/coverage passes but private drift reaches
82.7511 MiB. Main and GPU contributions remain. Its first passing window is
not qualification; repetition 3 is NOT_RUN. Observer isolation is not adopted
as a remedy, and the unchanged experiment must not be repeated for a pass.

Existing attribution sampled objects not yet collected. That cannot identify
the total short-lived allocation traffic driving V8 capacity changes. Run a
separate three-lifetime main-process allocation sampling diagnostic using the
same current product, complete UI200/audio32 workload, 120 distinct composed
captures per lifetime, DPI transitions, static pairs and original retirement
assertions. Keep the actor in its already-tested observer Worker so its own
record/hash/serialization allocations are not mixed into the main VM profile.
All memory remains in the same process; no numeric budget result is claimed.

Start the main inspector sampling profiler after the ordinary window loads,
before the actor starts, with a fixed 32 KiB sampling interval, stack depth 64,
and both includeObjectsCollectedByMajorGC and includeObjectsCollectedByMinorGC
true. Stop after the three complete lifetimes and ordinary runtime stop. Retain
the complete profile, requested options, versions, source maps, source/build
hashes and startup/terminal memory. This estimates total sampled allocation
traffic, not live retained bytes or an exact allocation census. No forced GC,
snapshot, heap cap change, trim or adjusted warmup. Profiling changes timing;
its memory/latency is not qualification.

Map product main allocation stacks to current original TS sources, retain
unmapped/native/observer entries explicitly, and use identified hot paths to
freeze the next actual product correction. Do not change allocator budgets or
claim leak causality from allocation volume alone.
