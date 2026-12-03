# P42-03 continuous prop slice

This is an original developer fixture, not a Copilot-authored asset or a character
model. It replaces no user files. The authoritative editable project is retained
under the evidence directory.

## Verified 2026-09-11

Command: `node scripts/check-p42-prop.ts --mcp --observe`.

Evidence: `artifacts/p42-prop-CRbN8h/result.json`, original/edited observation
receipts and six PNG captures in the same directory.

- One connected control mesh passes topology validation; vessel exterior, lip,
  interior and floor share their boundaries. Every edge has two incident faces.
- Subdivision level 2 generates 2,688 triangles while retaining the editable cage.
  Generated normals are finite and unit length.
- Coordinated outer/inner right-side edits mirror to explicit left-side IDs.
  Source and bundled MCP previews leave the file unchanged.
- Shared ChangeSet approval/application produces exactly the reducer result.
  A new registry reopens the saved source; rebuilding yields the same artifact.
- Rollback restores original source bytes. Native captures before and after the
  operation differ; source hashes and observation configurations are recorded.

Visual review: front, side and oblique pairs inspected. The wider silhouette is
visible, with a continuous rounded lip and no obvious detached surfaces. The
coarse eight-point cage leaves mild silhouette faceting. These images establish
the intended test edit, not a finished game prop or independent art acceptance.

Additional checks: `check-p42-control-mesh.ts`, TypeScript and Electron build pass.
The first bundled test failed because `dist/electron/engine-mcp/server.js` was
absent after the website build; rebuilding Electron resolved the missing artifact.
No protocol behavior was changed to make the test pass.

`npm run check` passed environment, lock, protocol and Studio UI contracts before
failing the repository format gate (275 files at invocation, including these two
new test files, subsequently formatted). The existing 273-file formatting debt is
not silently fixed; later chained gates did not run.

## Native editor verification — 2026-09-11

`node scripts/check-p42-model-ui.ts --prop` passed in actual Electron using a
disposable vessel project. Evidence: `artifacts/p36-model-document-ui-xZQJGa`.
The existing continuous-surface verifier now accepts fixture semantic IDs instead
of requiring a bust. No character was created or changed in this run.

The native Inspector changes a vertex, mirrors it and produces exactly the shared
semantic reducer result. Holding a real worker request verifies queued save,
switching documents during validation, and cancellation without premature writes.
Subdivision and flat/smooth shading preserve the source cage and undo exactly.
Closing/reopening retains the mirrored coordinates. Surface controls are reachable,
dark and within the typography/overflow limits at 100% and 150%.

Oblique and 150% screenshots inspected: the vessel is visible and continuous;
surface controls remain styled. At high zoom the center remains narrow and the
large transform gizmo competes with the small model. This is not a complete P42-05
ergonomics acceptance.

The initial sandbox run failed to start the GPU child process; the same test
passed outside the sandbox, without changing rendering or suppressing errors.
TypeScript, UI contract and P15 real-renderer gate pass; P15 evidence is
`artifacts/p32-plan-status-ui-HAfjqo`. Full `npm run check` still stops at the
existing 273-file formatting gate, so it is not a full regression pass.

P42-03 engineering coverage now includes the continuous prop and native editor.
Its composite checkbox remains open pending the required overall gate resolution.
This developer fixture does not prove P45 real Copilot production, P46 packaging,
UV workflow completeness or the entire P42 phase.

## Next capability gap found

### Checkpoint closure — 2026-09-11

P42-03 is now closed as an engineering acceptance item. Fresh source/bundled MCP
and native observations pass in `artifacts/p42-prop-VsNPb9`; actual editor parity,
queued save/cancel, mirror/reopen, subdivision/shading and exact undo pass in
`artifacts/p36-model-document-ui-RZBour`. The edited oblique image was inspected;
the rounded continuous hollow vessel remains visible. This is not Copilot authorship
or finished art acceptance. The required repository gates have passed in segments
after repairing formatting/lint and resuming the sandbox-blocked desktop stage;
see `R7-CHECK-RECOVERY.md`. Earlier failures above remain historical evidence.

The path/profile gap described below has since gained a source-preserving sweep,
MCP, native parameter/profile/UV forms and package evidence in
`docs/architecture/R7-PATH-SWEEP.md`. Direct viewport path manipulation and full
P42-05 ergonomics are still open.

P42-04 currently has editable loft sections, interpolation, thickness and section
transforms. There is no independent path/profile sweep representation in the
geometry union. Do not count loft alone as all promised curve/sweep capability;
implement a source-preserving, discoverable path/profile workflow and validate its
native editing and non-character example before closing that item.
