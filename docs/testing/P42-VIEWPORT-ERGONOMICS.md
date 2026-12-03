# P42-05 viewport ergonomics

## Compact model viewport — 2026-09-11

The model transform gizmo previously used a fixed 58 CSS-pixel axis span even
when the available canvas became very short. Its targets could be clipped by
the stage. Meanwhile three status lines wrapped into many lines at high zoom,
further reducing usable space.

The axis span now adapts to one fifth of the smaller viewport dimension within
28–58 pixels. The existing 14px target radius, axis directions, source pivot,
hit semantics and camera-aware transform calculations are unchanged. This is
not a promise that an arbitrarily offscreen pivot is kept onscreen. Model status
uses three single-line grid rows with ellipsis; full values/help remain in DOM
text and hover titles. No global theme tokens changed. The maintain-studio-ui
contract guided reuse of the existing dark surfaces, typography and axis colors.

Actual native evidence: `artifacts/p36-model-document-ui-MZh677`.
At 150%, stage height was 147.17 CSS pixels, status height 53.39px and axis spans
29.43px. All three 28px-diameter targets were fully inside the stage. The verifier
also checks the 100% case and the existing loft editing/undo/validation workflow.
Both density screenshots were generated; the 150% profile screenshot was
visually inspected. This improves the concrete clipped-handle case, not every
narrow-layout or dense-control-mesh interaction requirement.

`check-p36-model-axis-drag.ts` passes 270 perspective/parent-scale cases;
`check-p36-model-transform-preview.ts` passes 54 transform cases and a 250-part
batch parity check. TypeScript, Electron build and UI contract pass.

The required `npm run check` passes formatting/lint/types/P14 and fails at
P15 sandbox GPU initialization (-1073741515). An overlapping full-check rebuild
invalidated a concurrent UI test page and caused ERR_FILE_NOT_FOUND; that run
is not accepted. The normal desktop P15 shell then passed; the corresponding
UI retry is tracked separately below. Do not run a build that clears dist while
a native verifier is consuming it. No acceptance checkbox is advanced here.

The serial desktop retry completed successfully: P15 shell and P15 UI quality
both exit zero, with layout evidence `artifacts/p32-plan-status-ui-abo8Ne`.
The latter covers the 960px minimum width, 150% zoom, panel geometry, keyboard
and pointer resizing, focus, recovery and existing Copilot/source-control UI.
P42-05 remains open for its full interaction/preview/budget acceptance audit.

## Surface-preview transport recovery

`control-surface-preview.ts` now cleans up message/error handlers, abort listener
and timeout and terminates the failed worker when `postMessage` throws. Previously
the rejected promise left a live timer and worker behind, so a later timeout
could interfere with a retry. `check-p42-preview-lifecycle.ts` reproduced the
failure before the fix and passes afterwards. It checks coalescing of 1,000
samples, send failure, timeout/crash recovery, cancellation and stale responses,
and disposal. This is a synthetic transport/timer fixture, not GPU performance
evidence. It is included in `check:p42:client`.

Native fault injection passes in `artifacts/p36-model-document-ui-LAWXCD`:
the actual renderer reports a controlled send error without modifying source;
restoring transport and continuing the same drag produces a real worker preview;
Escape restores the original source, followed by the normal edit/save/undo/reopen
workflow. The first test-driver invocation returned a function through Electron
IPC and failed cloning; changing its return to undefined corrected the driver.
No provider call or user project was involved.

Transient queue and draft-history recovery regressions pass, including 16-document
limits across worker restarts, cancel-during-material-load and recovery of exact
undo/redo checkpoints. The 128 MiB aggregate history boundary and dense native
control-cage cutoff still need explicit acceptance evidence; do not close the
whole P42-05 item from this recovery fix alone.

## Requested desktop retry — 2026-09-11

The active R7 Goal's requested native retry passed against the existing Electron
build, without a concurrent rebuild or changes to user projects:

- `node scripts/check-p42-model-ui.ts --sweep`: exit zero,
  `artifacts/p36-model-document-ui-X9Ii6n`. Covers real pointer/keyboard path
  editing, preview without writes, Escape cancellation, save/reopen/exact undo,
  Inspector selection synchronization, 100%/150% controls and transport-failure
  recovery. `copilotAuthored` is false.
- `node scripts/check-p42-model-ui.ts --loft`: exit zero,
  `artifacts/p36-model-document-ui-4zed2i`. Covers creation/migration, semantic
  profile edits, section insertion/removal, thickness, sampling/settings undo
  and invalid-input rejection, with the verifier's compact viewport assertions.
  `visualAcceptance` is false; this is not user acceptance of an asset.

No implementation changed for this retry. Existing static/full-check limitations
above remain recorded; this is not a new full-suite pass. P42-05's history-memory
boundary and dense control-cage cutoff evidence remain outstanding. No roadmap
acceptance checkbox is advanced by these retries.

## Budget boundaries and dense input sampling — 2026-09-11

`check-p36-model-history-recovery.ts` now verifies four valid 32 MiB recovery
checkpoints at the inclusive 128 MiB aggregate boundary. Replacing a document
does not double-count it. Adding two UTF-16 bytes rejects the candidate and
terminates its worker; a replacement worker restores the accepted checkpoint
and performs byte-exact undo/redo. Another document is rejected until closing
one retained document reclaims capacity. Checkpoints pass real `ModelDraft`
recovery validation. The injected transport is not a measurement of physical
heap usage or native renderer performance. An initial assertion addressed
`error.code` instead of `error.diagnostic.code`; the test was corrected.

`check-p42-control-cage-ui.ts` verifies a valid connected fan with exactly 2000
vertices/1999 faces, then 2001 vertices. The actual React overlay renders the
inclusive limit and above it shows the existing Inspector/Copilot guidance,
without handles or unintended commits. The shared reducer can still modify
the dense mesh; returning to six vertices restores keyboard editing. This
does not claim a full dense Inspector/Copilot authoring journey. Warning bounds
pass at 100%/150%. Native evidence: `artifacts/p42-cage-ui-7GCy6T` (earlier
functional-only evidence `p42-cage-ui-wwI2Uu`, 150% warning screenshot inspected).
Both checks are now included in `check:p42:client`.

The native fixture also records hardware, mesh size, 20 serialized pointer
samples and measurement definitions in `input-sampling.json`. On this i7-12700H,
20 logical CPU / 32 GiB Windows host, handler-to-next-rAF callbacks were 0–0.3ms,
but main-process input round trips ranged from 57.5 to 431.3ms, mostly 100–130ms.
The short rAF callback number does NOT prove that the React update or GPU
presentation finished. Input round trips include IPC/scheduling and are not a
continuous-drag frame-rate measurement. Earlier fixed-rate runs yielded only
2–6 samples; they were rejected, not reported as performance passes. The final
driver waits for each sample, shows its isolated window without activating it,
and closes automatically. One initial drag race was fixed by separating driver
input events; no product UI behavior changed in this boundary-test work.

P42-05 stays open: investigate dense editing/render/IPC cost and verify usable
input feedback rather than closing from functional limits alone. The required
`npm run check` passed environment/contracts/format/lint/types/P14, then failed
P15 GPU initialization in the sandbox. The same desktop shell stage passed
outside the sandbox. Existing P15 layout evidence remains applicable because
production UI source/tokens were unchanged; this is not a fresh full-suite pass.

Follow-up counters (`artifacts/p42-cage-ui-GmqgTG/input-sampling.json`) separate
Chromium layout/style/script/task time per sampled interval. Intervals with real
updates show roughly 5.7–9.1ms of script and 1.8–4.6ms of layout, whereas some
97–105ms round trips contain only 1.5–1.7ms of renderer task time. Therefore the
round-trip delay cannot be attributed wholesale to mesh rendering. Next isolate
the harness/scheduling baseline against a small cage and measure the actual
updated control position at frame boundaries before choosing a production fix.
The counter-enabled native boundary/recovery run passes; no responsiveness
acceptance is inferred from the short handler-to-rAF metric.

## P42-05 closure

The subsequent small/dense comparison, decorative-edge batching, input-frame
feedback fix and final native regression close the outstanding interaction item.
See `P42-INTERACTION-ACCEPTANCE.md` for requirement-by-requirement evidence and
measurement limitations. Earlier "stays open" statements above are historical.
P42 is now 5/5 engineering items; P43–P46 and final R7 acceptance remain open.
