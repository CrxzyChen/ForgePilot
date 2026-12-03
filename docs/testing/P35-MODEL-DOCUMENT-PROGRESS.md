# P35 model document foundation — work in progress

Started: 2026-09-07 under the active Round 06 delivery Goal.

This is implementation progress, not P35 phase acceptance. No Round 06 product
checkbox is completed by this record. The existing Round 06 preparation records
describe the state before the development Goal was started.

## Implemented foundation

- `schemas/model-recipe.schema.json`: initial 1.0.0 structural authoring schema.
- `studio/model/model-types.ts`: shared document, scalar, part and diagnostic types.
- `studio/model/model-recipe.ts`: pure JSON parsing, strict fields, source/part/
  material/expression budgets, semantic identities, material/parent references,
  hierarchy cycles, normalized XYZW quaternion rotation and positive evaluated
  geometry dimensions/scales.
- Parameter expressions support add/subtract/multiply/divide and named parameter
  references with memoized evaluation, cycle/missing-reference/overflow rejection.
  They do not execute arbitrary code or access filesystem/network/GPU state.
- Array expansion declares stable instance IDs explicitly. Instances cannot be
  used as implicit hierarchy parents, and total expanded parts count toward the
  250-part budget. Instance geometry is still to be built.

## Compatibility decision

This is the first model-recipe format, not a migration of Game IR or scene
transforms. Only meters, right-handed Y-up and normalized XYZW quaternions are
accepted. Unknown versions, generators or units are rejected without mutation;
no historical recipe format is invented and no automatic unit conversion occurs.
The initial generator tuple is `forgepilot-static-1`; its implementation and
conformance evidence are pending. The schema is not yet a claim that geometry
generation or every declared operation works.

## Executable evidence and next work

`npm run check:p35:model-document` exercises a desk-width/leg-offset dependency
while keeping an independent drawer unchanged, plus invalid-input cases. This
is a data-level fixture, not the end-to-end three-drawer geometry acceptance.
Type checking and targeted lint are also run. Full workspace regression is
required before any acceptance update.

Remaining P35 work includes real primitive/extrusion geometry, self-intersection
tests, world transforms, geometry budgets, deterministic mesh hashes across
processes, shared transactional commands, preview/apply/rollback, build jobs,
cancel/cache/diagnostics and the complete phase gate. Editor, resource/runtime
and Copilot integration remain later required phases, not accepted placeholders.
