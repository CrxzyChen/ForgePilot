# N08 isolated lifecycle observer experiment

Frozen before implementation, 2026-10-17. Measurement ownership experiment only;
no product memory fix, numeric qualification, or historical task completion is
implied. All prior failures remain authoritative for their own methods.

## Failure and hypothesis

`studio-memory-matrix-l0c5og0u` under `artifacts/engine-product/N08` has two
complete 39-cycle windows: the first passes scoped memory checks, the second
fails tree private-commit slope guards (38.1055 / 31.1035 MiB against 30.72 MiB).
All 9,360 composed frames, resource checks, static pixels and continuous native
sampling complete. Repetition 3 remains NOT_RUN. The bounded keeper eliminates
completed-record retention, not transient allocation in the measured main VM.

The prior allocation attribution identifies main observer/hash/stream/evaluated
allocations as well as product allocations. This is sampled attribution, not a
retained census or proof that the observer causes all growth. Historical
`R16/script-transport-control/run-N4B8FN` and its analysis rejected simply changing
executeJavaScript to CDP inside the main process; do not rerun or adopt that
experiment as a remedy. Font reuse, paint/glyph release and resource retirement
already exist; do not rewrite them based on unexplained allocator capacity.

## Ownership change

Move the existing bounded lifecycle actor, per-frame records, hashing, disk
writes and OS-boundary subprocess calls into one dedicated observer Worker in
the same Electron process. Connect its sequential CDP client directly to the
owned renderer over loopback. The main process only performs required Electron
operations through addressed, single-flight request/reply messages: window
size/zoom/input, CSS insertion, app metrics, main memory, static capture/bitmap,
audio-read counter and terminal shutdown. No generic main eval RPC.

Use the existing common observer/control VM capacity convention: 8 MiB young,
512 MiB old, 4 MiB stack. This is an observer limit, not a product main/Worker
policy. Every Worker byte remains in the measured root process and all tree
guards. No subtracting observer memory, hidden process exclusion, forced GC,
idle extension, modified warmup, reduced work, altered product cache or budget.
Capture observer Worker memory separately as diagnostic metadata.

Remote debugging is loopback-only, ephemeral, and confined to the owned fixture
profile; it ends with the owned app. Request/result limits are 64 KiB/64 MiB;
one request may be outstanding per channel. Overflow, unknown replies, transport
close, Worker failure and watchdog expiry fail the experiment; no retry/restart.
All methods, sequence IDs, source edits and errors are machine-readable.

## Equivalence before numerical measurement

Preserve the original statements through explicit reversible transformations.
The necessary await/proxy substitutions must retain original value assertions;
retain all original 39-cycle/120-frame/UI200/audio32 checks. Keep exact results
for main memory/PID/birth (not Worker heap substituted as main), resource counts,
input events, geometry and screenshot pixels. Reuse the bounded plain-data CDP
envelope preserving own undefined properties; reject unsupported values rather
than silently coerce them. Compare against executeJavaScript for undefined,
unicode, nested arrays/records, fulfilled promises and rejected errors.

First run three original lifetimes, one per starting DPI, as a functional
transport preflight with all 360 distinct composed frames, six original static
pixel references, 32-voice playback/retirement and actual native child retirement.
This shortened diagnostic is never memory qualification. Exercise abrupt Worker
failure and transport closure separately, requiring owned-session termination.

Only after equivalence succeeds, freeze a new complete 9-warm/30-measured,
three-parent, continuous 100 ms experiment. Stop at the first functional,
coverage or numeric failure. Report the previous failed method alongside it.
Even a scoped pass leaves observer overhead/equivalence review, other host
domains, full-frame/input and long-run qualification outstanding. If no material
main allocation difference appears, do not repeat the unchanged experiment.
