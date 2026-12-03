# N08 current memory attribution

Identity: `engine-memory-attribution/1`, frozen 2026-10-17.

Authority remains ENGINE-MEMORY-ACCEPTANCE-v3.json. Studio tree cap is
1536 MiB, reserved peak envelope 1228.8 MiB, private drift risk budget
30.72 MiB per prescribed window. Keep all original resource/lifetime/workload
assertions and the fixed nine warmup plus thirty measured cycles, three parents,
and continuous 100 ms native sampling obligations for eventual qualification.

Existing diagnostic boundary receipts:

- `artifacts/engine-product/N08/boundary-drift-qqaqdl1z/result.json`
- `artifacts/engine-product/N08/boundary-drift-__3ovmos/result.json`

The second source is the N06-required binary-bound recollection, not a favorable
memory resample. Its three DPI groups exceed the 30.72 MiB risk budget; positive
owner sums identify renderer and GPU growth, with some Browser contribution.
All samples remain. These lack continuous peak/three-parent qualification.
The browser's coarse performance.memory readings are identical across cycles
and cannot distinguish renderer allocations; they are not proof of a flat heap.

## Separate attribution run

Reuse the maintained 39-cycle driver and actual current Workbench build, with
all 120 distinct composed captures, UI200/audio32, DPI rotations, source and
native-owner retirement checks. Add only diagnostic observation:

- Runtime.getHeapUsage and DOM counts at each completed close boundary.
- Main and renderer sampling profiles at fixed cycles 8, 18, 28 and 38, with
  collected objects excluded; samples indicate still-live sampled allocations
  at that observation, not a complete census or a proven leak.
- Chromium memory-infra detailed dumps at cycles 8 and 38 (same final DPI),
  with deterministic=false; retain full native allocator names/process IDs,
  dump completeness and trace-stream sealing/truncation results.
- No explicit GC, heap snapshot, cache trim, workload reduction or adaptive
  warmup. Sampling/tracing can alter memory and scheduling, so its counters are
  diagnostic only and never qualify the candidate.

Reuse exact existing tracing API patterns, bind the generated adapter and
source changes, and fail when dumps/profiles/trace completeness are unavailable.
Use findings to freeze an allocation-owner correction before production edits;
test the correction proportionally, then collect uninstrumented qualification
under the unchanged v3 policy. Missing allocator coverage remains explicit.
