# Non-activating native smoke windows

2026-09-08: automatic Player smoke captures no longer request foreground activation. `player_window_attributes` uses `with_active(false)` only when `--smoke` is present; ordinary interactive game launches retain activation. The surface remains visible and GPU-rendered, not a CPU or hidden placeholder screenshot.

The previous P37 frozen pipeline (session 38586) was interrupted at the user's request because its test windows repeatedly stole focus. It exited 1 and is **not** a completed phase/full regression. Its partial logs remain intact. The source freeze was released for this fix; P37-08/09/10 and the roadmap are not newly accepted.

Evidence:

- `artifacts/r6-smoke-focus-unit.log`: 29 Player tests passed, including automatic-window/non-automatic-window activation attributes.
- `artifacts/r6-smoke-focus-build.log`: updated debug Player built successfully.
- `artifacts/r6-smoke-no-focus-live.log`: actual Windows foreground-process polling during a native GPU capture, 393 samples, zero foreground focus violations, tick 1/frame 1.
- `artifacts/r6-smoke-no-focus-repeat.log`: two further launches, 436 and 677 samples, zero focus violations in both; all three PNG hashes match exactly.
- Frame SHA-256 `c7fa0aaa7f7e6dea76a5f43fb96b61c0b7a1c272ae298bfd2242dec379049115` exactly matches the pre-fix `forgepilot-shared-reimport-glb-yhXERA/after-development.png` capture from the same extracted game package.

Repeatable regression: `scripts/check-player-smoke-focus.ps1 -PackagePath <existing game/player-package.json> -OutputDirectory <new evidence directory>`. It launches the specified Player with a hidden console, samples the actual foreground process, asserts native capture completion, and terminates its own child on timeout. It does not activate another app, inject input, change focus back after stealing it, or inspect user-window content.

This addresses native automated Player launch activation. It does not claim that all Electron keyboard-interaction tests can run without focus, or that old already-packaged Player executables contain the fix. The complete R6 regression must use newly built binaries and record new evidence.

## Electron automation follow-up (in progress)

Smoke/verification Studio windows now use `focusable: false`; ordinary Studio
windows remain focusable. P36 explicitly asserts that `show()` and `focus()`
cannot activate its test window. No UI tokens or interaction assertions changed.

The first run (`r6-electron-no-focus-authoring.log`) failed because Enter was not
delivered to the unfocused page. Test-only Chromium focus emulation was then
enabled through `Emulation.setFocusEmulationEnabled`, without granting OS focus.
The second run (`r6-electron-no-focus-authoring-v2.log`) progressed through name
editing, tree keyboard selection, and move/rotate/scale keyboard gestures, but
failed the unchanged displayed-frame P95 threshold (33.393 ms versus 33 ms).
Neither run is a passed P36 gate. Follow-up P15 and P36 runs are pending.

Follow-up results:

- `r6-electron-no-focus-p15.log`: complete P15 quality probe passed, including
  keyboard navigation/resizing and renderer recovery. The subsequent P36 v3
  failed move submission P95 (39.6 ms), so combined process 33163 exited 1.
- Smoke windows now disable renderer background priority reduction and background
  throttling from creation, while normal Studio keeps its existing behavior.
- `r6-electron-no-focus-authoring-v4.log`: group move/rotate/scale passed the
  unchanged feedback/submission/display limits; evidence is
  `artifacts/p36-model-document-ui-SvxylN/model-group-performance.json`.
  The later box-release observation timed out; this remains a failed gate.
- Added pointer lifecycle, selected count, rectangle, visibility, run index and
  screenshot diagnostics on box timeout before the next run. No assertion or
  performance threshold has been removed or relaxed.
- Diagnostic run v5 (`r6-electron-no-focus-authoring-v5.log`, session 90194)
  remains in progress at this record. Its evidence directory is
  `artifacts/p36-model-document-ui-Fxwzz7`. It completed all 20 box measurements
  with release-feedback P95 57.1 ms and advanced through imported-model name,
  transform, local-parametric, structure and material editing. This partial
  evidence is not a terminal P36 pass; check the actual process result next.

Run v5 subsequently exited 1: its combined authoring/import journey exceeded
the outer 300-second process timeout while the import journey was still
progressing. The gate now runs authoring, complete import, resource viewport,
and reimport as four separate disposable-project processes. `--import-only`
calls the same complete import verifier; authoring reports imports as separately
covered, not passed. Per-interaction deadlines and assertions are unchanged.

`r6-electron-no-focus-split-ui.log` is the new full four-process P36 gate
(session 34733, running at this record). In parallel, the UI contract completed,
but typecheck failed allocation with exit 134 (`r6-electron-no-focus-split-types.log`),
with available physical memory below 1 GB. Lint was not started. Remaining
resource-heavy checks must run serially; no unrelated user processes were stopped.

Split-gate partial evidence (not yet a complete process exit): authoring passed
with `artifacts/p36-model-document-ui-V2bMQz/report.json`; the complete import
scope passed with `artifacts/p36-model-document-ui-FjQKIY` and the
`[p37-import-only]` result in the split log. Import evidence retains no-write
preview, exact undo, structure copy/group/delete, original-source preservation,
color/texture rendering, staged external-file dependencies, strict/conversion
policy, cancellation, stale rejection and corrupt-snapshot recovery. OS file
chooser selection is stubbed; the worker, IPC, document controls and GPU viewport
are real. Resource viewport and reimport scopes remain pending until the same
session completes.

The four-process P36 gate subsequently completed with **exit 0** (session 34733).
The authoritative split log contains four passed records:

| Scope                            | Evidence directory under `artifacts/` |
| -------------------------------- | ------------------------------------- |
| Authoring                        | `p36-model-document-ui-V2bMQz`        |
| Complete import/edit/undo        | `p36-model-document-ui-FjQKIY`        |
| Resource binding and viewport    | `p36-model-document-ui-pzkEke`        |
| Conflict-based reimport and undo | `p36-model-document-ui-rIeWqZ`        |

The authoring screenshot was visually reviewed. This verifies the revised
non-activating automated input path against the maintained UI journeys; it
does not replace the outstanding complete P37/full regression or independent
human observations. Product acceptance count remains 17/40.

Serial follow-up typecheck and lint passed (session 99132,
`r6-electron-no-focus-serial-types.log` and `r6-electron-no-focus-serial-lint.log`).
Repository format check passed (session 50220,
`r6-electron-no-focus-format.log`). Reimport conflict screenshot was also
visually reviewed: the stable-ID resolution control is visible and focused,
the unresolved proposal stays disabled, and dark form styling is preserved.
The next acceptance run freezes source and executes `npm run check`, the complete
P37 import matrix, and the four-scope P36 UI gate serially. Its result is pending.

Reference: [Chromium focus emulation](https://chromedevtools.github.io/devtools-protocol/tot/Emulation/#method-setFocusEmulationEnabled).
This exercises real Electron/Chromium rendering and injected input, not physical
desktop keyboard focus; independent human interaction acceptance remains separate.
