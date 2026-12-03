# P35 model worker — work in progress

Date: 2026-09-07. This is the build execution adapter, not a durable job service
or Studio editor integration. P35 remains open.

`model-build-executor.ts` runs the same deterministic builder in a Node worker,
with a two-worker per-process limit, source byte limit, heap/stack limits and a
15-second execution timeout. Cancellation uses a shared atomic flag checked by
the geometry builder; a 500ms fallback terminates an unresponsive worker.
Result promises settle after the worker is released. Source edits, approvals,
resource publication and credentials are not part of this worker protocol.

The Electron build now emits `dist/electron/model-worker/worker.js`. The executor
can resolve the packaged sibling entry instead of requiring TypeScript support
on an installed machine. This entry has been exercised directly after the real
Electron build; ZIP installation coverage of the new entry is still pending.

`npm run check:p35:model-worker` and
`node scripts/check-p35-model-worker.ts --bundled` verify identical artifact
hashes, a responsive main-thread timer, cancellation before and during work,
structured invalid-JSON failure, worker capacity rejection, and zero remaining
workers after ten sequential builds. Observed cancellation was under 100ms on
this host; this is not a claim that every future Studio interaction meets its
latency contract.

Next: persistent task IDs/state, restart reconciliation, bounded disk cache,
cache integrity and stale-source handling, UI/MCP job plumbing, dead-writer
recovery and the complete phase acceptance. No checklist item is completed by
this adapter gate alone.
