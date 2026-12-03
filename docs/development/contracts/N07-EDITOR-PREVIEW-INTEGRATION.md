# N07 Studio edit-to-preview integration

Identity: `engine-editor-preview-integration/1`, frozen 2026-10-17.

Exercise ordinary StudioCommandRegistry source writes and the actual
StudioChangeSetService proposal/preview/approval/apply transaction. A test-owned
approval is granted only to a fixture proposal, never a user project. Both paths
must retain path/base-hash validation, source identity, atomic multi-file writes,
history and recovery. AI proposals do not write live source before approval;
unapproved, stale and invalid proposals cannot silently change it. Preserve audit
and exact prior bytes when rolling back.

Run real native sessions before and after the public explicit restart command.
Editing source does not relabel a still-live compiled world as the new revision.
Restart must retire its old owner, execute the changed source, publish a new
execution identity, and reject replayed old publications/checkpoint commands.
Malformed source must produce bounded diagnostic failure and permit an explicit
repair/restart; no implicit hot-reload feature is required or inferred.

Warm the ordinary live entry and execute input plus ordered authoritative ticks
with addressed source-read/directory-enumeration observation, compiler work
counters and a trap on workspace snapshot construction. Cold edits, preview,
build, source validation, review and AI services remain on the control side.
Combine this with actual dependency-boundary checks; a short local check is not
CPU/GPU/performance qualification or proof about every external I/O operation.

Bind implementation, fixtures, actual runtime binaries and raw results. Freeze
new failures before changes; preserve earlier assertions and failed reports.
No UI redesign, installation, publication or external AI request is authorized.
