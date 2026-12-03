# Studio scheduling and runtime transport timing

The complete main-thread diagnostic at
`artifacts/engine-product/N08/studio-host-attribution-Lc0vCW/result.json`
did not reproduce the prior 211.524648 ms scheduling debt. Its original 39
lifetimes and 4680 captures passed, while the earlier failed numeric window
remains failed. Main CPU samples do not measure child turnaround.

Before another diagnostic, add only the missing host-side pipe observation.
Observe the exact already-selected `game-runtime.exe` children created by the
ordinary Studio main process. Preserve the real child, its arguments, buffers,
write return values/callbacks, protocol bytes and all existing listeners. For
`--host-schedule`, measure received permit to written completion and request to
ack. For the normal runtime child, measure request write to first response byte
and completed response line. These are host-clock transport intervals, including
OS scheduling and main dispatch; they are not native execution CPU durations.
No child clock alignment or attribution to a native subsystem is claimed.

Do not parse complete runtime payloads or retain their content. Inspect at most
256 request-prefix characters for a diagnostic operation label; otherwise keep
it unknown. Runtime stdout is counted by bytes/newline only before existing
listeners can transfer its Buffer. Scheduler JSON is bounded to 4096 bytes.
The observer runs before importing the actual main entry; it wraps only spawn
and the selected child's write, synchronizes ESM builtin bindings, and restores
them on stop. Non-selected processes are returned untouched. A write exception
or observer decoding error remains visible; never alter product recovery.

Bounds: at most 96 selected children, 128 recent records per child, 16 longest
intervals per metric per child, 16 MiB sealed output. Preserve total counts and
explicit ring replacement counts. Ring history is deliberately bounded; it must
not be described as a complete trace. Overflow of child, protocol or output
bounds makes the diagnostic incomplete. One pending runtime request per process
must be checked, not assumed silently. Retain explicit close/in-flight state.

Preflight uses the actual native scheduler, with an awaited 180 ms advance to
exercise the unchanged 100 ms debt pause. Require observed permit/completion,
overload debt, normal close, and original write/return behavior. Cover fragmented
runtime replies separately. Then run one original 39-lifetime attempt after all
other workload captures terminate, retaining all assertions and the existing
CPU/gap/GC observation. No numeric retry, forced GC, extra warmup, auto-resume,
tick forgiveness, workload reduction, build installation or publication.
