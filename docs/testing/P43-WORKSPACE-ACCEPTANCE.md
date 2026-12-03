# P43-05 workspace acceptance audit

Status: P43-05 engineering acceptance complete (2026-09-11). This consolidates
native workspace, real provider/Copilot, guarded import, binding and observation
evidence. It does not claim character quality, fully autonomous selection or R7 completion.

## Required evidence

| Requirement                                 | Evidence                                                                     | Scope / remaining check                                                                                                             |
| ------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Native material controls and model preview  | `p36-model-document-ui-YegFVf`                                               | Shared sources, recipe preview, reload/error recovery, history and shape controls; recorded in P43-MATERIAL-GENERATION-WORKFLOW     |
| Native UV selection and direct manipulation | P43-UV-WORKFLOW; `p36-model-document-ui-cbuNHC`                              | Shared commands, selection, undo and large-face option retention; not automatic artistic unwrap                                     |
| Generation panel to actual texture binding  | Native local SVG plus separate PNG fixtures; `p43-generated-material-UNjMPv` | Combined adapter/transaction test uses injected HTTP, not paid-provider evidence                                                    |
| Real provider generation                    | Signal-lantern job `1532f06e-a8b1-4592-82c8-6ace3a378da8`                    | One Image 2 attempt, 1024² opaque PNG, preserved source/provenance                                                                  |
| Copilot sees candidate pixels               | Native turn `01a08f3c-9cc5-7d61-8aa8-0420b7057cc3`                           | Actual image review; color/grain concerns retained, not final acceptance                                                            |
| Honest review and guarded import            | `changeset:41be8800-b840-4177-9a0d-0cd7188e7656`                             | Supervisor under user delegation, not autonomous MCP import or manual human inspection                                              |
| Copilot material binding                    | `changeset:e4c34c3f-c788-459a-9b73-fa1ad41c689d`                             | Applied image reference plus white tint; no geometry change                                                                         |
| Read-only UV observation                    | `p43-observation-checker-F3ZsJm`                                             | Source/bundle GPU equality, unchanged source/manifest, invalid inputs refused                                                       |
| Revocation and rollback                     | `p43-generated-material-UNjMPv`                                              | No grant / wrong hash / revoked grant refused; reverse material/import rollback exact in isolated fixture                           |
| Actual bound-prop visual result             | Native turn `01a08f41-06bc-7f00-81c5-2645eeee5a72`                           | Completed: Copilot inspected five model views, seam close-ups and distance views; retained white tint, no distracting seam reported |

## Limits to retain

- User canceled character acceptance. None of this is character-model validation.
- Supervisor participation in selection/import is explicit. No claim that MCP
  independently completed the candidate selection authority workflow.
- Image 2 output may read golden-orange or powdery; inspect the actual material,
  not only a standalone texture. Curved UV transitions and hidden sweep caps
  retain their previously documented skew/overlap limits.
- Required full check passes static gates/types/P14/build but stops at sandbox
  P15 GPU startup. Targeted native evidence does not convert it to a suite pass.
- Local resource publication is not public distribution. Independent-package
  verification and final user acceptance remain P45/P46 requirements.

The completed native turn also authored and applied scene setup/binding and three
deterministic test assertions, then built a local ZIP. Runtime observation
`d91e788f827f3e9d9692de5f` was visually inspected by the supervisor: the prop is
framed, lens is filled and shell texture visible. Copilot could not inspect runtime
or package pixels because those tools returned paths only; do not claim parity.
Independent hash check confirms the ZIP matches its report and its GLB embeds the
exact generated PNG hash `fb6d24a4d5e8ffd1306b19867099f58ee14af4ca7a5f8240473db398f60f21b8`.
Missing loose texture files are therefore not proof of lost texture dependency.
The later real Copilot retry fixed both runtime/package pixel transport and the
MCP build version fallback. It inspected the returned runtime/native-package
images and verified a rebuilt 0.4.0-preview.1 package. See
R7-RUNTIME-IMAGE-TRANSPORT and R7-PROP-COPILOT-WORKFLOW for exact evidence.
