# Studio scheduling overload attribution

Frozen after the asynchronous-observer matrix and before the next diagnostic.
Baseline: `artifacts/engine-product/N08/studio-startup-memory-matrix-375g62l4/result.json`.
Windows 1 and 2 passed scoped numeric/work checks with 6103 and 6101 complete
100 ms samples. Window 3 failed after 24 complete lifetimes, with 90 saved
captures in lifetime index 24. Its runtime failure record reports tick 756,
`HOST_SCHEDULE_OVERLOAD_DEBT`, and initial debt 211524648 ns. The assertion
remains 0 versus 32 audio cursors. Its external observer sealed 3964 complete
samples, no missing/late/overlong/skipped samples, no queue failure, and maximum
flush 12.6524 ms. Actor writes had no failures and maximum duration 14.3148 ms.
These observations identify the overload trigger but do not identify the work
or scheduling delay that created it. They do not establish the cause of the
earlier `pak3_umk` external flush/backlog failure.

Keep the 100 ms debt ceiling, fixed authoritative tick ordering, explicit pause,
audio lifecycle, original 39-cycle work and first-failure behavior unchanged.
Do not auto-resume, forgive debt, skip assertions or reduce scene/audio/capture
work to obtain a passing memory window. No same-condition numeric retry.

The next diagnostic should reuse this exact async actor and current ordinary
bootstrap/bundles, with a separate addressed output/fixture. Capture main-thread
CPU samples, natural GC notifications and bounded event-loop gaps over the full
39-lifetime attempt, plus existing runtime duration/overload diagnostics. Keep
per-process clock origins explicit, write diagnostic records asynchronously,
and freeze storage bounds and sampling configuration before collection. Stop
profiling on the original success/failure path and preserve partial workload.
Use the result to distinguish main-thread work/GC, runtime turnaround and host
scheduling gaps; absence of one signal is not proof of another cause. Where
the available observation cannot distinguish them, report that limitation and
add only the missing owner observation. Profiler runs are not memory, frame or
latency qualification, and sampled stack weights are not an exact cost census.

Diagnostic limits frozen before implementation: one 39-lifetime attempt, the
original 1200-second outer deadline, main CPU sampling interval 1000 microseconds,
5 ms event-loop pulse recording gaps above 20 ms, and at most 20000 combined
GC/gap records. Record overflow explicitly and mark the diagnostic incomplete;
do not turn a truncated trace into evidence of no delay. Preserve the complete
CPU profile with a 64 MiB diagnostic size limit and record any excess as failure.
No native memory collector is run concurrently in this attribution attempt.
Renderer runtime observation adds only the existing durationMs plus its clock
origin/current timestamp to the already-overwritten last-state record. Record
inspector start/stop call brackets and its native profile timestamps rather
than claiming exact clock alignment. Keep all original assertion expressions.
