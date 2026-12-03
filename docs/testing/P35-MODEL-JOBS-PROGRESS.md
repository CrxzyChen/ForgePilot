# P35 persistent build jobs — work in progress

Date: 2026-09-07. Backend service and shared registry/MCP commands implemented;
editor controls, cross-process owner routing and complete phase acceptance remain
pending.

`ModelBuildJobs` records queued/running/succeeded/failed/cancelled/interrupted
jobs in project-local derived state. IDs are derived from bounded idempotency
keys; reusing a key with different input is rejected. Each record binds source
bytes/hash, path, adapter-derived cache key, owner PID and attempt. The in-process
handle map is shared by service instances. A remote live/unknown PID is never
automatically restarted; an exited owner or missing same-process handle can be
reconciled as interrupted and explicitly resumed against the same source.

The worker result is accepted only if the current source still matches. Cached
artifacts are checked against source hash, adapter tuple and geometry/material
hash; malformed cache entries trigger rebuilding. Failed or cancelled jobs do
not replace earlier good cache artifacts. Reading an artifact whose source has
changed fails as stale. Cache writes and job-state changes use the workspace
write lock; private directories reject link traversal.

Initial bounds are 128 retained job records, 64 MB per cached artifact and 128 MB
total cache. Exceeding capacity fails visibly and preserves existing artifacts;
there is not yet a cache cleanup/archive UI. Cancel requests must reach the active
owner; cross-process Studio/MCP routing is a remaining integration requirement.
Cache persistence currently performs bounded synchronous serialization and file
I/O; real Studio response-time acceptance has not been claimed.

`npm run check:p35:model-jobs` passes same-key reuse, service reopening, cache
hits, corrupt cache rebuild, source changes during work, old artifact retention,
cancel/resume, missing-handle reconciliation and a separate process exiting
after job submission followed by same-ID recovery. Tests check worker count
returns to zero. Type checking and targeted lint pass.

Process termination while holding the workspace lock is covered by the separate
Windows `check:p35:workspace-lock` gate. This service does not publish game resources,
update the asset manifest or demonstrate independent Copilot completion. No
product checklist item is marked complete solely by this service test.

## Shared task command integration

The registry and MCP now share typed descriptors for `model.build.start`,
`model.build.status`, `model.build.cancel`, `model.build.resume` and
`model.build.result`. They manage derived state without bypassing source or
resource ChangeSets. Result output contains verified hashes, counts and bounds,
not raw vertex arrays, and explicitly reports `published: false`.

`check:p35:model-authoring` now starts a task through one MCP process and reads
the completed artifact summary through a later MCP process. The same test passes
with `--bundled` after `build:electron`, exercising the compiled server and its
packaged worker entry. This is not yet a ZIP-installed editor interaction test.

## Persistence contention and environment compatibility

An isolated real-process probe reproduced successful geometry being discarded
when another writer held the lock at completion. Result persistence now retries
only `WORKSPACE_WRITE_BUSY`, asynchronously and for at most five seconds per
persistence attempt. It retains the active task/result instead of starting a new
worker. Validation errors are not retried; current source and cancellation state
are checked after acquiring the lock. A persistence failure still remains visible
to waiters; no success is synthesized. Two active tasks include tasks waiting to
save, bounding retained results as well as running workers.

The job gate now verifies cross-process lock contention, event-loop progress,
one build attempt, source changes while waiting, previous artifact preservation,
and waiting-task capacity. Resume and artifact reads reject incompatible
request/cache adapter identities with `MODEL_JOB_ADAPTER_CHANGED`; status exposes
`adapterCompatible` rather than silently treating an old environment as current.

The aggregate `npm run check:p35:model-kernel` passes all eight source/bundled
subchecks. Receipt: `artifacts/p35-model-kernel-YqDib8/report.json`, tested source
content hash `387b9978850f6d5dce56f6b98d9957c82eadb3c55be188393bdbe2183efe14e1`.
Geometry benchmark P95 was 211ms (250 parts / 100k triangles / 16 materials);
worker cancellation was 154ms source / 36ms bundled and active workers returned
to zero. Full regression of this new persistence snapshot is still pending.
