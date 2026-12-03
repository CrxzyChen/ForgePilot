# P43-01 independent material source acceptance

Engineering acceptance, 2026-09-11. This is not P43 completion or real Copilot
asset production. No character iteration or user project modification occurred.

## Source, migration and identity

The authoritative source is a versioned `assets/materials/*.material.json` file
registered with stable material ID, byte count and SHA-256 in the asset manifest.
Models retain their own stable material-slot IDs; `sourceMaterialId` refers to
the shared source. Resolved render/export data is disposable, not a second source.

`check-p43-material-source.ts --bundled-worker` passes schema/identity checks,
two consumers with different slots, shared-source resolution, missing/mismatched
dependency rejection, GLB resolution and source/bundled worker builds. This
fixture includes existing test geometry; it does not restart character research.

`check-p43-material-authoring.ts --bundled` now tests three fresh box models in
an isolated project. Evidence: `artifacts/p43-material-authoring-6KClYO/result.json`.

- Shared-source creation and edits go through preview, approval, guarded atomic
  source/manifest transactions and precise rollback.
- A 1.0 model cannot silently accept a shared binding: the un-upgraded operation
  is rejected without changing bytes. Explicit `model.upgrade` plus `material.set`
  previews via both source and bundled MCP, then applies through a ChangeSet.
- All three retain their own slot ID and each part's slot reference through the
  migration. Two reference the original source; the third references a copied
  source with a different stable ID.
- Editing the original changes the resolved colors of both shared consumers.
  The independent source and all three model source files remain byte-identical;
  the independent consumer keeps its original appearance parameters.
- Shared edit, bindings/migrations, independent copy and original creation roll
  back in reverse order, restoring original model bytes and the initial manifest.
- Stale source/manifest, duplicate creation, identity change and unsafe paths
  are rejected. The extra models are developer fixtures, not Copilot-authored.

## Real Studio workflow

`node scripts/check-p42-model-ui.ts --material` passes in actual Electron:
`artifacts/p36-model-document-ui-skoSl2`.

The bound model uses shared color in its actual GPU uniforms. Model rename/save
and exact undo remain valid with external material dependencies. Opening the
material file edits/saves color, sidedness and alpha properties with refreshed
manifest hash. Out-of-band unregistered changes are rejected and recovery
restores preview. Creating a shared copy gives a new material identity and binds
it; detaching copies resolved channels into the existing slot, not stale fallback
colors. Model undo restores the prior shared binding. 100%/150% layout checks pass;
the 150% screenshot was inspected. The complete material/UV workspace ergonomics
are P43-05, not inferred from this source/binding slice.

Copy creation and model binding are currently two user-visible steps internally:
the material resource is committed before the model's unsaved binding edit. If
binding fails, the UI explicitly reports the retained material ID; undoing the
model binding does not delete the created asset. Each durable write has its own
transaction. This is not claimed as a single all-or-nothing create-and-bind
transaction, and a retained asset is not silently deleted during cleanup.

## Checks and boundaries

The reproducible command is `npm run check:p43:material-source` (build, worker
source checks, source/bundled MCP transaction checks, real native material UI).
Its constituent commands passed against the current build; final TypeScript and
affected lint also pass. No production implementation changed in this acceptance
audit. Required repository check evidence is reused from the immediately prior
P42 acceptance: static/P14 passed, sandbox P15 GPU failed, normal desktop shell
and P15 quality passed (`p32-plan-status-ui-awtoRn`). Later unchanged full-suite
stages remain as recorded in `R7-CHECK-RECOVERY.md`; no fresh monolithic full-suite
pass or independent environment is claimed.

Remaining P43 work includes UV workflow and full native workspace acceptance,
all-channel/export/consumer evidence and transparent sorting. P44 rendering,
P45 internal Copilot authorship and P46 delivery remain separately open.
