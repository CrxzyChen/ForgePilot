# P35 geometry adapter — work in progress

Date: 2026-09-07. These are developer-executed headless checks, not independent
Studio/Copilot acceptance. P35 remains open.

## Implemented

`studio/model/model-geometry.ts` builds actual triangle buffers, normals, UVs and
bounds for box, plane, sphere, cylinder and simple concave outline extrusion.
It applies quaternion TRS and parent matrices, including non-uniform scale, and
expands linear arrays using declared stable instance IDs. Unknown/invalid input,
intersecting outlines, unstable triangles, excessive world bounds and more than
100k triangles fail with structured diagnostics. A cancellation callback is
checked between parts and every 256 triangles; asynchronous UI/job cancellation
still needs its worker integration and latency acceptance.

`studio/model/model-build.ts` binds source bytes and derived geometry/materials
to SHA-256 plus the generator, adapter, numeric representation, Node version,
platform and architecture tuple. Whitespace changes the source hash but not the
artifact hash; a material color change invalidates the artifact hash. This is a
pure build result, not a published GLB, manifest update or completed build job.

## Initial adapter decisions

- Uses existing TypeScript/Node without new native dependencies or copied DCC
  code. No Blender installation, renderer or GPU is needed for tessellation.
- Box/cylinder/sphere are centered at the origin; plane lies on XZ facing +Y.
  Extrusion uses an XZ outline and centered Y depth, accepting either winding.
- Faceted normals derive from final transformed triangles. UVs are per-face for
  boxes, cylindrical/spherical for those primitives, and planar caps/local wall
  UVs for extrusions. These are basic UVs, not automatic production UV packing.
- Arrays copy the declared part's geometry, not its entire subtree. Steps are
  in parent coordinates; base part is offset 0 and named copies use successive
  offsets. Subtree duplication will need explicit command expansion if exposed.
- Near-degenerate geometry is rejected rather than producing unstable buffers.
  The generator compatibility tuple must change if numeric behavior changes.
- Model-space buffers are derived and private; public edits still address part
  IDs, not vertices, buffer offsets or renderer handles.

## Executable evidence

`npm run check:p35:model-geometry` verifies triangle counts, finite buffers,
normalized normals, winding through signed volume, both concave-outline
windings, parent rotation/scale, array identities, three independent drawers,
budget/cancellation failures and material hash invalidation. Twenty identical
builds and three new Node processes must agree on the mesh hash. A 250-part,
100k-triangle construction has a 5-second test ceiling. This local test is not
a cross-platform floating-point equivalence claim or a UI responsiveness test.

Remaining: shared registry/ChangeSet integration, persistent build jobs,
cache/stale handling, precise rollback, UI/worker cancellation, full P35 gate,
and all later editor/resource/runtime/Copilot phases. No product checkbox is
completed solely by this adapter test.
