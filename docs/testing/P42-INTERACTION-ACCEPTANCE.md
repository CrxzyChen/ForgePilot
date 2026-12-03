# P42-05 native interaction acceptance

Engineering acceptance recorded 2026-09-11. Character acceptance remains cancelled.
This closes P42's bounded modeling interaction slice, not P43 UV, P45 real Copilot
production, P46 independent delivery, or user acceptance of finished artwork.

## Requirement coverage

| Requirement                                                                        | Evidence                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native vertex/edge/face selection, pointer edit, topology edit, invalid selections | `p36-model-document-ui-ZIfDV3` and `1h4fz1`: actual Studio, base and subdivision level 2, shared semantic editing and exact undo                                                                                                                        |
| Asynchronous surface feedback and cancellation                                     | Same runs: real worker output reaches GPU; cancellation restores the complete source draw buffer, source stays unchanged; resize cancels gesture and mode switching recovers                                                                            |
| Save, queued work, cancellation, document reopen                                   | `p36-model-document-ui-g3xCMF`: continuous vessel; queued save survives tab switch, cancelled validation cancels queued save, mirror/save/reopen and subdivision/shading undo                                                                           |
| Native curves and compact viewports                                                | `p36-model-document-ui-fUCBGW`: sweep drag/keyboard, Inspector synchronization, failed preview transport recovery; loft `4zed2i` reused, no loft implementation change                                                                                  |
| Transient scheduling and error lifecycle                                           | `check-p42-transient-preview.ts`, `check-p42-preview-lifecycle.ts`: 1000-sample coalescing, single flight, continuous feedback, timeout/crash/send failure, cancellation and stale-response isolation                                                   |
| Memory and document budgets                                                        | `check-p36-model-history-recovery.ts`: 16-document retention through restarts, 128 MiB inclusive UTF-16 history accounting, two-byte excess rejection, accepted-checkpoint undo/redo recovery and close-to-reclaim capacity; material-load cancellation |
| Dense cage limits and local feedback                                               | `p42-cage-ui-FNhMEZ`: real overlay, valid 2000/2001-vertex boundaries, guidance, semantic editing remains available, smaller-cage keyboard recovery; 20 samples each for 6 and 2000 vertices reach the intended position at the first rAF callback      |
| Multi-view observation and deterministic rebuild                                   | Reused `p42-prop-VsNPb9/result.json`: fixed front/side/oblique before/after images, source/artifact hashes, unchanged geometry/observer implementation, exact rollback and reopen/rebuild; this is a developer fixture                                  |
| Studio geometry/style contract                                                     | Native P15 shell passes; P15 quality `p32-plan-status-ui-awtoRn` passes minimum viewport, 150%, focus, resize and recovery. Final live preview screenshot inspected.                                                                                    |

All named native artifact directories above are beneath `artifacts/` (model UI
directories retain their `p36-model-document-ui-` prefix). Earlier failures and
sampling-method changes remain documented in `P42-VIEWPORT-ERGONOMICS.md`.

## Interaction change and measured limits

Vertex-mode decorative edges now use one SVG path (plus a selected path when
needed) instead of one group/line per edge. The 2000-point fan retains all 3998
edge segments. Edge/face mode keeps its stable-ID interactive targets; source,
topology, hit semantics, 28px vertex targets and shared commands are unchanged.
Existing muted/accent tokens and selected stroke widths are reused, following
the maintain-studio-ui contract. Crossing strokes within a batched path composite
as one stroke rather than stacking independent line opacity.

Bounded cage position feedback is flushed during pointer input. Surface geometry
construction remains asynchronous and persistence still occurs only through the
existing validated commit workflow on release. Cancellation remains source-safe.

Same-machine samples (i7-12700H, 20 logical CPUs, approximately 32 GiB RAM):

- Before batching, `p42-cage-ui-7wOPGI`: 2000-point layout update average 12.3ms,
  max 76.4ms; main-process round trip average 118.5ms.
- Batching alone, `p42-cage-ui-eDQC8e`: round trip average 39.1ms but deferred
  React feedback still observed around 30.5ms.
- Batching plus in-frame feedback, `p42-cage-ui-wtLSWE`: control layout update
  average 5.9ms, max 7.9ms; round trip average 32.1ms. Final first-frame assertions
  also pass in `p42-cage-ui-FNhMEZ`.

These are 20 serialized native moves per mesh size, not continuous-drag throughput,
GPU presentation latency, full Studio FPS, or an independent-machine benchmark.
The 2000-point UI cutoff remains explicit. Higher-density editing uses semantic
commands/Inspector; no unlimited dense viewport or sculpting claim is made.

## Gate accounting

Required `npm run check` passed environment, lock, protocol/UI contracts,
format/lint/types and P14; P15 sandbox GPU startup failed (-1073741515). Native
P15 shell and quality subsequently passed outside that sandbox. Later full-suite
stages reuse the unchanged evidence in `R7-CHECK-RECOVERY.md`; this is not a fresh
monolithic full-suite pass. Final targeted picking, face picking, queue, preview
lifecycle, history recovery, TypeScript, build and UI contract checks pass.

The native mesh verifier initially expected an obsolete eight-float draw layout.
It now compares the complete eleven-float position/normal/UV/outline buffer for
exact source restoration, retaining the changed-preview and unchanged-file
assertions. Base and subdivision native tests pass after the verifier correction.
No user project, provider credentials, installed Studio package or public release
was modified by the isolated verification runs.
