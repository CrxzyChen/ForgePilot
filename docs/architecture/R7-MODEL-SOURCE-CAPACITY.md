# R7 model source capacity

The actual Studio character reached 1,999,217 bytes with only 1,546 control
vertices. The recipe wrapper's 2 MB limit prevented further topology even though
the control-mesh contract permits 16 MB. This constrained authoring quality.

Recipe source is now bounded at 16,000,000 UTF-8 bytes. The worker and authoring
service already consume that shared limit; the durable job loader now does too,
including a UTF-8 byte check rather than a character count alone. Job records
allow 65,000,000 bytes: twice source plus existing 16 MB material snapshots,
plus 1 MB metadata, to account for escaped JSON strings. This is a bounded
transport budget, not an increase in topology, triangle, subdivision, material,
worker-heap or concurrency limits. No source normalization/hash format changed.

`scripts/check-model-source-capacity.ts` first failed under the old limit, then
passed in `artifacts/model-source-capacity-i3buII`. Its generated continuous
surface is 4,268,428 bytes / 4,225 vertices / 4,096 quad faces. It exercises shared
vertex editing, preview without writes, approval requirement, apply and exact
rollback, worker construction, reopened durable jobs, idempotency and cancel/
resume. A separate 16 MB valid-whitespace boundary case verifies escaped job
storage/reload and over-limit parser/worker rejection; it is not a claim about
the maximum geometric complexity. The unchanged durable-job gate also passes.

Affected lint, TypeScript and Electron build are checked separately. Private
character source was not edited by this engine fix. Real Copilot should discover
the updated contract before increasing detail. Native high-complexity UI latency
and completed character art are not established by this capacity test.
