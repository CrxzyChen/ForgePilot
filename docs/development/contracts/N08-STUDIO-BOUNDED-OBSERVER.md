# N08 bounded Studio measurement history

Frozen before implementation, 2026-10-17. This changes the N08 measurement
observer only; it is not a product memory fix or a revival of historical plans.

The current renderer-capacity candidate failed its first fixed 39-cycle window:
`artifacts/engine-product/N08/studio-memory-matrix-j0kg4hy4/result.json`.
The window has 6,109 complete native samples and all 4,680 composed captures.
Peak private commit is 1007.5078 MiB; DPI 1 private tree endpoint growth is
51.7891 MiB and positive-owner slope growth is 43.5101 MiB; DPI 1.5 positive
owner endpoint growth is 35.5352 MiB. The drift limit remains 30.72 MiB.
Repetitions 2 and 3 were not run. Preserve this failure and all original data.

The measured actor retains completed cycle/frame payloads and process-observation
arrays until exit despite writing every record to disk. Apply the existing
`scripts/engine/bounded-lifecycle-observer.ts` transformation to the current
39-cycle actor: retain scalar cycle/frame/tick/observation counts only, while
retaining the current in-progress observation attempts. Complete original records
must still be written and reconstructed outside the actor lifetime. Do not alter
assertions, work, frame counts, scene changes, audio, DPI, retirements, timing,
sampling, warmup, budgets, GC, startup settings, or product sources.

Before numerical measurement, replay the failed current window's 39 cycle and
79 observation records through both keepers. Require canonical reconstructed
bytes and all totals to match, zero completed payload retention in the bounded
keeper, identical assertion ASTs, and exact reversal of all source edits. Bind
input and output hashes and keep the unmodified matrix runner snapshot.

Then run the unchanged current product and fixed three-parent schedule with
the bounded observer, stopping on the first functional, coverage or numeric
failure. Full raw 100 ms data and per-record logs remain mandatory. This is a
new method-bound measurement, not permission to choose a favorable repeat or
subtract observer memory from any result. A pass would not qualify CPU, input,
larger editors, other hosts, or long-run memory.
