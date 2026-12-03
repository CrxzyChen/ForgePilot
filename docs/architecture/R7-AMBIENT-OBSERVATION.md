# R7 reproducible ambient observation

The observation lighting schema now accepts optional `ambientIntensity` in [0,1].
Omission preserves the previous 0.22 constant fill; explicit zero must not fall
through to that default. The shared validator rejects nonfinite, nonnumeric and
out-of-range values. Validated lighting is included in observation identity and
the first directional light's runtime projection. ModelPreviewRenderer, Scene's
WebGL renderer and native Player consume the value. No GPU handle is public.

This is diagnostic constant fill, not IBL, sky lighting, AO or environment maps.
Linear material fill retains the existing light-color tint. Emission is independent
of both fill and direct light. `scene.light.ambient` now saves the value on the
first enabled directional-light component through shared authoring and MCP using
scene/object/component IDs. Number zero disables fill; null removes the field and
restores 0.22. It retains preview, configured approval, audit and undo. Studio and
QuickJS projections reject invalid values and non-first-light fill settings.
Inspector now exposes the same command via AmbientLightEditor with draft,
validation, preview, approve/apply, reset-to-default and rollback. Observation
options remain separate from saved scene settings; this is not an IBL editor.

## Evidence

`p36-model-document-ui-JayZqA` verifies the real Workbench/IPC: invalid input does
not write, preview leaves source untouched and locks the pending draft, zero
survives reselecting the object, restoring default removes the field, rollback
restores zero, and switching objects discards unsaved draft. At normal/150% zoom,
the ambient section fits after scrolling, controls stay inside it and fonts remain
at most 12 CSS pixels without white controls. The 150% screenshot was inspected.
The existing shell still crowds the center at this extreme viewport/zoom; this
change does not claim to fix whole-shell zoom layout. UI review: hierarchy 1,
surfaces 2, typography 2, states 2, finish 1 (8/10); no visual tokens changed.

Scene persistence: `p44-shadow-authoring-5pGbAB` verifies preview without writes,
unapproved application refusal, zero persistence, invalid-input atomicity, removal
and exact undo. Real QuickJS/Studio projection tests cover zero/default/one and
reject invalid settings. `p44-shadow-package-lyIaik` runs the newly built Player
with saved scene fill after fresh ZIP extraction, exactly matching the build
directory. Changing fill from zero to one changes 274,576 pixels by more than
20 red levels. This is a local synthetic release test, not an independent machine
or final character. The full-fill frame was inspected.

The preceding package attempt `p44-shadow-package-JUw3M9` failed with no fill
response: only the standalone script host had been rebuilt, whereas Player
statically links that crate. Rebuilding Player resolved it; the failed evidence
is retained rather than reported as passing.

`node scripts/check-p44-ambient.ts` passes in
`artifacts/p44-ambient-2monZz`: 16 synthetic box cases, diffuse/Toon/PBR/emission
with omitted/zero/0.22/one fill. All 32 native-to-editor/Scene comparisons have zero
mean error in the interior region. The test checks legacy default equivalence,
black nonemissive surfaces with both lights disabled, increasing fill response,
and emission independence. The native emission-only frame was inspected.
Scene uses its real renderer with a synthetic resource fixture; this is not a
published-resource or packaged-game verification. No private character or provider
call was involved.

Observation identity tests prove changing fill changes binding identity and repeat
parameters reproduce it. TypeScript, affected lint, UI token contract and native
Player build pass. Studio was rebuilt; `p44-shadow-observation-Bdp07z` verifies
zero-fill observations through the shared command and both source/bundled MCP:
image hash, lighting metadata and observation ID agree, source is unchanged, and
no external provider was called. This does not claim the user's already-running
Studio process was restarted or a live Copilot character turn was run. New-project
authoring Skill guidance was updated and validated. No R7 product checklist item
closes on this diagnostic capability alone.
