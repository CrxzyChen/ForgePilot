# Studio observer asynchronous file I/O

Freeze before implementing this observation change. The preserved matrix
`studio-startup-memory-matrix-pak3_umk` has one complete passing window and a
second failure after 23 complete lifetimes: 0 rather than 32 audio cursors,
paused tick 300, and an external timeline writer backlog failure with a
16038 ms maximum flush. No causal relationship between these facts is proven.
The third window was not run. None of these failures is reclassified here.

The bounded Workbench actor synchronously writes JSON and PNG records on the
Electron main thread, including every thirtieth captured frame while running.
Move only these actor file operations to awaited asynchronous writes. Each
call must complete before the next actor operation, so no unbounded queue or
background retained lifecycle history is introduced. Preserve exact JSON/PNG
bytes, write locations/order, original assertion expressions and all original
work. Startup identity capture remains before importing the ordinary app.
Record each write's start, duration, byte count and failure using a separate
append-only asynchronous trace, with at most one outstanding file operation.
Capture the runtime's existing diagnostic and hostScheduleOverload fields on
failure. Do not change product scheduler behavior, its 100 ms debt ceiling,
audio assertions, cadence, peak/drift budgets, external writer queue bounds,
or the first-failure stop rule. A write failure remains a failed run.

Before a new numeric matrix, verify exact assertion/source reversibility and
record byte parity, delayed-I/O event-loop responsiveness and error propagation.
Then exercise three real bootstrap/Workbench lifetimes, 120 changing captures
each, all original UI/audio/retirement assertions and six original pixel pairs.
A deliberately delayed write is diagnostic only and must not enter numeric
qualification. Short functional proof is not three-window memory acceptance.
The external timeline writer's original overflow remains a failure; this
change does not claim to repair its unestablished storage-delay cause.
