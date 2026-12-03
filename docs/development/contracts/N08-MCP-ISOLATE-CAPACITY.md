# N08 MCP request isolate capacity

Frozen before implementation, 2026-10-17. Active plan N08-01 only; no historical
task resumption. Latest unprofiled source result:
`artifacts/engine-functional/r17-control-memory/run-ir1hhnyi/result.json`, numeric
`artifacts/engine-functional/memory-v3-adoption/r17-evaluation-7bwp3dig/result.json`.
2D is within this single scoped window; 3D/mixed drift risks are 55.20/55.42 MiB
against 20.48 MiB. Existing diagnostic 2D/3D heap spaces grow to 64 MiB nursery
capacity while occupied heap remains about 30–50 MiB. Preserve every failure.

## Ownership and ordinary entry

Keep `studio/server/engine-mcp-server.ts` as the same source and bundled stdio
entry. It creates exactly one persistent Worker, in the same OS process, with
8 MiB maximum young generation, 512 MiB old generation and 4 MiB stack. Move
the existing service body unchanged into a lazily imported service module.
The thin main thread must not initialize the service's module graph. Re-enter
the same entry URL in the Worker so source, single-file test bundles and normal
Studio bundles use the same path without an untracked companion executable.

The main thread transfers stdin using Node's backpressured stream pipe. It does
not parse requests, maintain a request queue or execute project work. Keep the
service's asynchronous fd 1 writer, McpOutput byte/frame admission, cancellation
and durable operation semantics unchanged. No additional output serialization.
EOF closes the worker input and existing service teardown. Worker failure is
terminal, reports a structured error, pauses input and exits nonzero; no restart
or replay because an operation may already have persisted. Retain the existing
output-failure forced-exit safeguard and its reconciliation warning.

Heap limits are not RSS/external-buffer/process-tree caps. All native buffers,
workers, children and observer effects remain in their applicable measurements.
This is ordinary product execution, not a benchmark-only Node flag, forced GC,
extra warmup or replacement of the adopted v3 policy. Node CLI heap overrides
and other runtime versions are not silently qualified by configured values.

## Verification

Verify actual worker entry identity/limits on the installed Node runtime and
the real source/bundled stdio protocol, including EOF, malformed/oversized input,
request order, cancellation, stopped-reader backpressure and terminal failure.
Use original assertions and preserve failed cases. Existing metadata/source
inspection tests may need the new service source address; no assertion deletion.
Run the unchanged 8-warm/24-change/inverse three-preset workload only after the
functional checks pass. Keep 100 ms native coverage, exact owner identity and
whole-process accounting. Compare timings as well as memory; do not qualify from
one passing method subcheck or heap statistic. No installation or publication.

API reference: https://nodejs.org/api/worker_threads.html#new-workerfilename-options
(stdin, argv, resourceLimits and the separate external-storage limitation).
