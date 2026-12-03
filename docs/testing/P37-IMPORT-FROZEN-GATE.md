# P37 import acceptance gate

Status: P37-08 and P37-10 accepted on 2026-09-08; product count 19/40. P37-09 remains open because AI cannot yet invoke exact rollback, despite the shared Studio rollback service and MCP forward-mutation tests passing.

`npm run check:p37:model-import` builds the native Player/script host and Electron, then runs the maintained import matrix serially:

- GLB/glTF attributes, material/image safety, hierarchy and source-selection checks; OBJ geometry/material/source/plan and explicit material conversion.
- Transform/structural/parametric overlays, owned-copy provenance/planning, immutable texture histories and transaction/preview/reimport checks.
- Independent minimal and third-party complex samples, texture replacement and local parametric parts in actual game packages.
- Shared-instance/independent-copy source-placement native captures and source-texture native/MCP parity for all three formats.
- Real Electron import/edit/reimport/undo controls for all three formats.

The command aborts on the first failed stage. GPU tests are serial. It supplements, not replaces, `npm run check`, the established model-editor gate and independent observation. Do not equate protocol fixtures with an internal Copilot game or automated editor probes with human acceptance.

Before acceptance, freeze product source, tests, package metadata and docs throughout the phase gate and full regression. Keep failed logs and input evidence. Record exact commands, terminal exits, source provenance and release hashes before updating P37-08/09/10 or the roadmap. Existing incremental logs remain useful but do not substitute for this current-source execution.

## Frozen execution evidence — 2026-09-08

The serial process (execution session `24800`) terminated with exit code **0** and `Fixed-source full/P37/P36 gates passed`. Its stages were:

1. `npm run check` — passed; `artifacts/r6-no-focus-frozen-full.log`.
2. `npm run check:p37:model-import` — passed; `artifacts/r6-no-focus-frozen-p37.log`.
3. `npm run check:p36:model-document-ui` — all four bounded journeys passed; `artifacts/r6-no-focus-frozen-p36.log`.
4. Source provenance comparison — passed; `artifacts/r6-no-focus-frozen-source.json` and `artifacts/r6-no-focus-frozen-source-after.json` are identical.

Source commit: `36427446f7a737f517ee94343c5bbc423fbce5b1`. This is an explicitly **dirty** source snapshot, not a clean release claim. File count: **1630**. Content SHA-256: `4cb2c3b3ea85ac701d4aa40039411422a766a1986127496acf815eb4998912ef`. Status SHA-256: `22959fd3d1e88601ca88443bb82ca6c9104614bed0b7c7a92a1fb868d238aff8`.

### Native source-texture reimport

All three formats passed actual Development/Release extraction and native execution, two shared-instance pixel updates, independent-instance pixel preservation, five-tick behavior execution, manual collider preservation and exact authoring/publication undo. MCP parity in this matrix is the actual stdio **preview** path; application uses the shared command registry. This does not claim an internal Copilot completed a game.

| Format | Evidence directory under `D:/ForgePilot-Test-Temp-20260907/` | Development ZIP SHA-256                                            | Release ZIP SHA-256                                                |
| ------ | ------------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| GLB    | `forgepilot-shared-reimport-glb-HUeELh`                      | `e705978bee2febb7afde6c4f246e671ca8d1e0af23f640a1124f3de22af1884e` | `993db6df4bc0c899cbf97c940ffdd56ca4e42ed948ca2e84a45fc642e96fb806` |
| glTF   | `forgepilot-shared-reimport-gltf-rXAPr8`                     | `627e4f3a61f7b30faadda526400e0d35ad3f8001dd1c4c46318fc843a428b97d` | `14e6a18832c47e35d544df4093436e7de9c27ee66497b2baf7d7f8bf3b13840d` |
| OBJ    | `forgepilot-shared-reimport-obj-ze9IvS`                      | `aa1d5ef35c2fb396615e68b934c52d6d28827cf12f36adaa471a0e4d570facc9` | `a4d8454fb08bda541350311b94ff86c78b453a6dbe022fa1795efab9d0251e12` |

Each directory contains `before.png`, `after-development.png`, `after-release.png`, and `restored.png`. The executing agent visually inspected all three Release captures: two recolored shared lanterns and one unchanged independent lantern. Exact pixel-band comparisons, rather than visual judgment alone, verify restoration. Source-placement, minimal/complex external fixtures, texture-history and parametric-package matrices are also recorded in the complete P37 log.

### Electron evidence

All external samples have 5394 triangles and come from the third-party Lantern fixture, not this engine's own exporter. Import, semantic edit, reimport identity preservation and exact undo passed for:

- GLB: `artifacts/p36-model-document-ui-EBZtvO`.
- glTF: `artifacts/p36-model-document-ui-Lw3LMQ`.
- OBJ: `artifacts/p36-model-document-ui-twD6Lc`.

The executing agent inspected each `external-*-reimport-preview.png`; these are automated Electron journeys, explicitly `independentHuman: false`.

The final model-editor gate passed authoring (`artifacts/p36-model-document-ui-rRDQCU`), import (`artifacts/p36-model-document-ui-sucgfs`), resource viewport (`artifacts/p36-model-document-ui-vRyRec`) and reimport (`artifacts/p36-model-document-ui-yeNIkr`). Authoring measured 20 box-selection runs over 250 parts / 100000 triangles: release-feedback P95 **36.8 ms**. This is not hardware input-to-photon latency.

The earlier interrupted and failed focus-fix runs remain historical evidence, not passing runs. See [Player smoke focus](PLAYER-SMOKE-FOCUS.md). This successful fixed-source regression does not complete P38, P39, the clean-source release requirement, independent A–F observation or owner acceptance. No roadmap checkbox is changed by this evidence record alone.

## Follow-up audit: real MCP mutations

The frozen matrix above exercised actual MCP reimport previews, but its mutations used the shared service directly. A subsequent coverage audit added actual `change.propose` and `change.apply` transport for `model.import.create`, `model.import.edit`, `model.import.duplicate` and `model.import.reimport` in the maintained shared lifecycle harness. Each proposal must be awaiting approval, an application attempted before approval must fail, and the application after approval through Studio's service must succeed. The MCP cannot approve itself. Existing semantic, scene, Prefab, collider, behavior, independent-copy and exact rollback assertions remain enabled. Rollback is explicitly through `StudioChangeSetService`, not a claimed MCP rollback endpoint.

On 2026-09-08, serial session `72166` exited **0**, reporting `Three-format MCP mutation lifecycle passed`. Commands: `node scripts/check-p37-shared-import-reimport.ts --format=<glb|gltf|obj> --texture-revision --mcp`. Each final record lists all four mutation commands, `exactUndo: true` and `result: passed`.

| Format | Log                                             | Isolated project root under `artifacts/r6-mcp-test-temp/` |
| ------ | ----------------------------------------------- | --------------------------------------------------------- |
| GLB    | `artifacts/r6-p37-mcp-mutations-glb-retry.log`  | `forgepilot-shared-reimport-glb-7OE3k7/projects/game`     |
| glTF   | `artifacts/r6-p37-mcp-mutations-gltf-retry.log` | `forgepilot-shared-reimport-gltf-1jbilT/projects/game`    |
| OBJ    | `artifacts/r6-p37-mcp-mutations-obj-retry.log`  | `forgepilot-shared-reimport-obj-Ka3Nq6/projects/game`     |

This additional run intentionally has `nativeGpu: false` and no game packages; the preceding frozen native/package matrix supplies those separate results. Only test transport coverage and this evidence document changed after that frozen run; its source fingerprint must not be represented as the fingerprint of these later test edits.

Post-edit `npm run check` passed on 2026-09-08: session `22507` exited **0**, with the complete log in `artifacts/r6-p37-mcp-post-check-v2.log`. The initial attempt (`14873`, `artifacts/r6-p37-mcp-post-check.log`) exited **1** at formatting because the two test files had been formatted with Prettier instead of the repository's `oxfmt`; applying the repository formatter changed formatting only. The successful run includes environment/protocol/UI contracts, format, lint, types, P14–P19, P21 Tank regressions and P20 release validation. Its Windows Studio archive SHA-256 is `587ec19cc7159bcfff2bc4ebe85b5b687ef9ec5169890e0a843b33b7e6d1f4c3`; extracted clean installation, portable uninstall and preservation of user data passed. This is regression evidence for a dirty-worktree package, not P40 clean-source release acceptance.

An earlier GLB attempt (session `5690`) exited **1** with `ENOSPC` during publication; `artifacts/r6-p37-mcp-mutations-glb.log` preserves the failure. It used the C-drive system temporary directory, which had about 76 MB free. Its sole test-owned directory was moved intact to `artifacts/r6-mcp-enospc-glb-BrsqSj` (160697362 bytes), without deleting user projects or other temporary files. Successful retries explicitly set `TEMP` and `TMP` to `D:/game-creator/artifacts/r6-mcp-test-temp`. Do not count the failed attempt as passed or clean unrelated files to hide it.
