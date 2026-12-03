# P43 — Read-only UV diagnostic observation

2026-09-11. The real Studio Copilot UV turn exposed a missing API, not a
proven stale-session cache: `model.observe` had no checker option. The supervisor
also incorrectly named `change.authorize` as public; it is an internal desktop
bridge operation automatically called by `change.propose` under host policy.
The waiting read-instructions approval was not accepted. Only the owned native
validation process tree was stopped; the original conversation and project remain.

## Shared command

`model.observe({path, expectedSourceHash, views, diagnostic: "uv-checker"})`
works through the workspace API and public MCP. All existing view/light/focus
options and source/dependency guards remain. Omit diagnostic for normal appearance.

The worker modifies only its private derived GLB: UV0 is displayed using a fixed
16-cell repeating nearest-filter checker, emitted without shading, opaque and
double-sided. It does not create a project image, modify UVs, rewrite material
sources or publish a resource. Every primitive must have UV0. Geometry/accessor
buffers remain exact, including imported models' already verified derived buffers.
The returned metadata explicitly labels diagnostic mode. It is a UV inspection,
not proof of final lighting, alpha, normals, overlap-free islands or art quality.

The diagnostic is retained in Goal-owned request records. Retry with a changed
mode is rejected just like changed views/focus/lighting. Source hashes may refresh
only through the existing retry contract.

## Evidence

Latest rebuilt-source/bundle verification: `artifacts/p43-observation-checker-F3ZsJm`,
normal process exit 0. This includes missing-UV0 and malformed-GLB rejection,
private-buffer preservation, actual GPU observations through both MCP builds and
exact source/manifest preservation. No paid provider or project transmission was
involved. The real UV retry has separately completed and applied its correction;
see `R7-PROP-COPILOT-WORKFLOW.md` for its transaction and remaining limits.

- `node scripts/check-p43-observation-checker.ts --gpu`:
  `artifacts/p43-observation-checker-KjDGDV`. Actual source and bundled MCP
  images agree exactly; diagnostic differs from normal appearance; invalid mode
  is refused; original model and manifest bytes remain identical.
- Pure checks verify deterministic output, unchanged source GLB and unchanged
  geometry/accessor/node data. Captured perspective image was inspected and shows
  the rectangular texel-density differences of the intentionally anisotropic box.
- `node scripts/check-p38-observation-goal.ts`: ownership/cancellation/retry checks
  pass, including refusal to change diagnostic on retry.
- Typecheck, lint and Electron build pass. The earlier required full check failed
  sandbox P15 GPU startup; no full-suite pass or P43-05 closure is claimed.

The actual native UV authoring retry completed in the original Astra/medium
conversation using the corrected API instructions, not replaced by this fixture.
Real generated texture binding and subsequent game publication remain pending;
the texture launch was rejected before execution pending specific external-payload
authorization. This local diagnostic gate does not resolve that authorization.
