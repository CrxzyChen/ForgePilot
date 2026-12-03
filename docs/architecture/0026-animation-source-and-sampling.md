# 0026 — R8 animation source and fixed-tick sampling

2026-09-19 source 1.3 adds required `meshes` (possibly empty) for unskinned
node-bound geometry. Each entry has stable `mesh-binding:` identity, `nodeId`,
`meshResourceId`, `meshPartId`, a complete unique `vertexIds` inventory and an
invertible affine `bindMatrix`. The matrix maps model-space geometry into the
bound node's local coordinates. Deform model-space corners first, then apply
`sampledNodeWorld * bindMatrix`; direction fields require the corresponding
normal/tangent transform when drawing is integrated. Do not synthesize bones,
influences or skin records. A part cannot have both a node binding and a skin.
Older source versions reject `meshes`, and migration to 1.1 rejects 1.3 downgrades.
Dependency responses preserve existing `meshes` skin entries and add `nodeMeshes`
with model/manifest guards. Query/describe expose the 1.3 source schema.

Shared/native admission and 14 analytical node-TRS-plus-morph cases pass with
11 invalid sources and JSON reconstruction in artifacts/p51-unskinned-source-mVM8Wi.
MCP creation/query/dependency validation and exact inverse pass in
artifacts/p51-unskinned-dependencies-uQGODG. Existing additive morph runtime regresses
in artifacts/p51-morph-runtime-XzmqnL. This is a protocol/sampling foundation;
unskinned GLB conversion, scene playback envelopes, script capture and actual
WebGL/native draw integration remain unfinished. R8 is still 24/30.

2026-09-19 morph target migration includes retarget identity references and all
profile-path bindings in its versioned scan. The explicit target map rewrites donor
or receiver mapping IDs, moves receiver overrides, and pins new morph/profile hashes
in the same transaction. Duplicate receiver drivers, empty resulting profiles,
unknown old targets, stale revisions and profile users bound to another copy of the
same resource identity fail closed. Empty profiles require explicit detach/removal;
dynamic script references and import ownership are outside automatic migration.
MCP donor/receiver migration and exact multi-file inverse pass in
artifacts/p51-morph-retarget-migration-a57hwd; ordinary migration regresses in
artifacts/p51-morph-migration-2uN6mA. This does not complete P51-05 or R8.

2026-09-19 portable morph-retarget identity references permit explicit relocation
only when the final transaction overlay retains a byte-identical resource at a
canonical morph path and no reference still names the deleted path. Copying just
the identity with changed content is insufficient. Receiver 1.1 envelopes participate
in removal validation. Actual MCP donor/receiver relocation, two-instance rebinds,
unchanged four-tick samples and exact inverse pass in
artifacts/p51-morph-retarget-relocation-1WTi7a; ordinary relocation and reference
guards regress in artifacts/p51-morph-references-66gkYN. Automatic mapping-target
migration, import ownership and Studio relocation authoring remain separate work.

2026-09-19 scene.mesh.morph admits expression-retarget binding 1.1 through
the normal ChangeSet path. Script projections preserve it. Captured morph catalogs
store receiver geometry once and donor/profile closures per profile path, allowing
ordinary and multiple retargeted instances to coexist. Equality is structural, so
JSON field ordering cannot reject a restored instance; hashes and exact driver pins
remain mandatory. Both shared and native capture agree. MCP preview/apply/inverse,
61-tick two-instance overrides/reset, tick-30 JSON restore, native observe/batch/step,
driver tampering and stale dependency rejection pass in
artifacts/p51-morph-retarget-runtime-QZp3Ze. Existing additive runtime passes in
artifacts/p51-morph-runtime-OL8bhO. Retarget Studio authoring, profile-aware relocation,
unskinned morphs and full expression asset acceptance remain open; R8 stays 24/30.

2026-09-19 morph-retarget binding 1.1 is admitted by resource previews and
consumed by WebGL/native draw preparation. Both sample the skeletal donor clock,
map weights, apply receiver overrides and deform receiver corners before skinning.
Profile/driver revisions must match the admitted closure. Actual mapped-vs-explicit
pixel equality, seek/rebuild and cross-renderer frames pass on the triangle fixture:
artifacts/p51-morph-retarget-viewport-Ke31A7 and
artifacts/p51-morph-retarget-resource-QIrNzt/native-result.json. Scene writes,
MCP scene transactions, captured script resources and authoring UI remain pending.

2026-09-19 independent morph-retarget binding 1.1 admission pins the receiver
closure and a donor/profile closure. It requires the same donor/receiver source
revisions as skeletal retarget binding 1.4. Donor skin must belong to the mapped
source skeleton. Sampling uses the skeletal donor state; receiver instance
overrides apply after mapping. Eight dependency guards include the asset manifest;
seven explicit revision pins reject changed content. Evidence:
artifacts/p51-morph-retarget-resource-QIrNzt. This module is not yet admitted by
scene-save schemas or connected to host capture and Studio/native renderers.

2026-09-19 expression retarget profiles use strict schema 1.0 with portable
resource/target identities, saved under animations/morph-retarget/. MCP preview,
sample and ChangeSet write lock both animation/model/morph closures plus the
profile revision. Sampling follows the donor instance clock; receiver clip IDs
are irrelevant. Profile identity is preserved on replacement. Resource removal
checks now include profile references; mapped-target removal is rejected unless
profiles migrate too. Relocation with identity-only profile references currently
fails conservatively. Evidence: artifacts/p51-morph-retarget-command-t9Nbs4.
This remains authoring/query capability; scene binding, runtime capture and
Studio/native playback integration are not yet complete.

2026-09-19 expression retarget core maps donor scalar samples onto receiver
semantic targets using explicit scale/bias. Fan-out is allowed, multiple drivers
for one receiver are rejected, and unmapped receivers keep default weights.
Receiver geometry is not replaced; this stage precedes receiver deformation and
any instance override. Donor clip IDs are never guessed to match receiver clips.
Shared/native 67-sample parity: artifacts/p51-morph-retarget-UAqJRb. This is a
typed calculation core only; resource protocol, donor capture, scene binding,
MCP/Studio authoring, script runtime and both renderers still require integration.

2026-09-19 bound-scene reimport removal composes explicit scene.mesh.morph
detach before animation.import.reimport inside one ChangeSet. The updated
non-morph animation resource resolves successfully, and inverse restores scene,
resource and import ownership bytes. Evidence: artifacts/p51-morph-import-removal-BM2zKb.
This adds transaction/resource-loading evidence, not rendered or import-panel
acceptance of the composed operation.

2026-09-19 reimport may remove morph-only identities and their owned resource
when upstream removes morph data, local expression data matches the baseline
(excluding derived model hashes), and no authored references remain. Changed
local expression data conflicts instead of being discarded. The final commit
still checks resource references. Import snapshots/mappings update atomically
and inverse restores prior bytes. Non-morph identity deletion stays rejected.
The importer retains a compatible 1.2 authoring envelope when upstream now emits
minimum-version 1.1 TRS data; it does not downgrade an existing morph-capable
source. Evidence: artifacts/p51-morph-import-removal-8hwFkg and existing merge
regression artifacts/p51-morph-reimport-QVWZlV. Bound-scene removal composition,
retargeted/unskinned morph playback and expression assets remain pending.

2026-09-19 full Workbench morph migration round trip passes: target removal
updates the scene resource pin in the same transaction, project reopen loads
the migrated resource, and durable inverse/redo restores both files exactly.
Evidence: artifacts/p51-morph-workbench-QkdDeu/app/artifacts/p36-model-document-ui-5M5q3v.
The observed scene is a technical triangle, not expression-quality acceptance.
Import ownership migration, retargeted and unskinned morphs remain pending.

2026-09-19 Studio morph target removal exposes explicit discard/remap of
instance overrides and removes the selected target's clip tracks. Saved targets
use the migration command; unsaved targets remain draft-only. At least one
target survives. AnimationHistory admits multi-file inverse transactions only
when the originating operation is animation.morph.migrate for this exact morph
path; all other history remains single-file. Dependency conflicts still reject
at preview/apply. Isolated Electron interaction and reopen evidence at both
scales: artifacts/p51-morph-editor-N3F94C. Full Workbench migration remains pending.

2026-09-19 explicit morph target migration is available through shared/MCP
animation.morph.migrate_preview and ChangeSet animation.morph.migrate. Every
removed target requires a destination in the replacement resource or explicit
null to discard its override. Replacement tracks/deltas are caller-authored and
validated, not inferred. Binding hashes and override keys migrate together;
collisions fail rather than silently combine weights. Reference inventory is
revision-guarded at write, and commit/inverse removal guards remain in force.
Scene and prefab round trips and four fixed-tick authoring samples pass in
artifacts/p51-morph-migration-MdKrHE. No migration UI, import ownership migration,
dynamic-script reference analysis or additional rendered acceptance is claimed.

2026-09-19 morph removal checks run at transaction commit and history travel.
They scan final candidate documents for resource-path references; target IDs are
scoped to their morph resource. Removing targets requires surviving bindings to
pin the new resource hash and discard or migrate removed override keys. Resource
deletion requires no remaining exact references. Incomplete scans and Windows
path aliases fail closed before journal creation. Explicit MCP create/rebind/trash
operations support resource relocation and exact inverse; this does not migrate
import ownership metadata or provide an automatic target migration planner.
Dynamic script references remain outside static scan coverage. Evidence:
artifacts/p51-morph-references-o8edPb. P51-05 remains incomplete.

2026-09-19 part-frame scene integration passes. Published vertex mapping keeps
both source part identity and exact authored/array-instance identity. Resource
preview derives each render part's morph matrix from the verified model source;
WebGL compiles its deformation with that matrix. Native Player independently
resolves the same model hierarchy, scalar parameters and array steps, then uses
vertex_mapping.part_id to choose the frame. Missing mappings fail closed.
Actual cross-renderer transformed/array frames with position, normal and tangent
deltas pass alongside MCP binding and exact inverse transactions. Matrices stay
derived; no binary or editor state becomes authoring truth.

2026-09-19 morph part-frame core: published vertices bake the model part
hierarchy transform, while morph deltas remain authoring-local. The derived
deformer now optionally transforms position deltas as vectors and restores
local unit corner directions before adding normal/tangent deltas. Normal and
outline directions return through inverse transpose; tangents return through
the linear transform followed by orthogonalization. Shared/native 65 analytic
cases pass, including shear and nonuniform scale. The matrix remains derived,
not authoring truth. Per-render-part/array-instance capture and scene drawing
integration are still pending, so existing scene behavior is not yet corrected.

2026-09-19 full Workbench morph creation integration passes: the new resource
is discovered in the project file list, creation undo/redo restores exact bytes,
and an explicit scene binding survives project close/open and renderer reload.
The created resource renders without loader errors on the technical triangle.
This does not establish general expression-asset, unskinned or retargeted morph
acceptance; those remain open.

2026-09-19 morph resource/target creation UI: creation uses a null expected
resource hash and a revision-checked skin/model dependency, initially keeping
the result in memory. Saving retains the existing guarded preview/approval
transaction. Stable skin vertex IDs supply bounded suggestions for new deltas;
duplicate vertices and schema budgets are enforced. Persistent animation history
now accepts null as the absent-file revision, allowing creation undo/redo to
delete and restore the file without a spurious missing-file reload error.
Standalone real Electron transactions pass; full Workbench creation composition
and reference migration are not yet accepted.

2026-09-19 morph scene authoring: the Inspector explicitly previews binding
or revision refresh and detach through scene.mesh.morph. Refresh preserves
weights only for the same resource, leaving playback unchanged. Existing shared
resource validation rejects incompatible/stale dependencies. Workbench project
close/open and exact inverse transactions pass. Watcher-triggered loader refresh
must carry morph bindings as part of the resource target; dropping them changes
the lookup key and leaves the renderer permanently waiting. Morph payloads now
count toward the existing loader memory budget. Target creation and broader
expression-asset acceptance remain open.

2026-09-19 morph authoring component: existing versioned resources are edited
through animation.morph.preview and the ordinary approval/apply/audit/inverse
transaction flow. The component edits weights, deltas and clip keys; it does
not silently refresh scene binding revisions. Standalone Electron persistence,
reopen and exact undo/redo pass at both tested zooms. Full Workbench integration,
target/resource creation and scene reference migration remain acceptance gaps.

2026-09-19 layered morph integration: scene binding 1.2 now admits the captured
morph resource alongside the revision-pinned layer stack. Both renderers use
the layer instance tick/parameters/leaf clocks, then apply explicit per-instance
overrides. Real MCP apply/rollback, shared/native split restore and actual
WebGL/native override/additive frames pass on the original triangle fixture.
Retarget morph composition, unskinned meshes and editor acceptance remain open.

2026-09-19 morph layer algebra: derived scalar channels reuse the existing
ordered blend/tree evaluator, without changing source or protocol schemas.
Unmasked layers include these channels; explicit bone/node masks exclude
them, and no bone-to-expression mapping is inferred. Override interpolates
weights; additive adds weight times (sample minus reference), using the
target default when no reference tree is given. Shared/native 216-case parity
passes. Scene binding 1.2 and rendering integration are still pending.

2026-09-19 machine morph scene acceptance increment: real MCP scene binding
and inverse rollback, script transition, native/shared split restoration and
WebGL/native drawing pass on the original expression triangle. Native and
WebGL blends exactly match explicit analytically computed target overrides;
stale checkpoint ticks fail closed. This covers machine crossfades, not
layered or retargeted morph playback.

2026-09-19 machine morph blending: sample each transition playback with its
independent absolute clock, then interpolate scalar target weights using the
same simulation-tick fade as skeletal poses. A clip without a target channel
contributes its authored target default. Apply explicit instance overrides
after this blend. Resource/draw paths admit scene binding 1.1; shared/native
274-sample parity passes, while combined scene/checkpoint and visual acceptance
is pending. Layer/retarget morph composition remains unsupported.

2026-09-19 morph script control: ctx.setMorphWeight(objectId, componentId,
targetId, weight) replaces one semantic target override on a mesh instance.
null removes the override and resumes the sampled track or target default;
it does not detach the morph resource. Signed finite weights within ±1e6 are
preserved. The shared pure controller validates captured revisions before
producing a new binding. Native observe, batch, single-step and fresh-host
JSON restoration match the Studio fixture over 61 ticks. This evidence
uses two direct-clip instances and does not establish blended playback.

2026-09-19 morph runtime capture: admitted source and morph contents are
captured separately from instance weight overrides; source/model/morph hashes
participate in the Studio execution revision. Both runtime loaders produce
the same animationMorphs map, and script projection validates bindings against
that map before emitting morph in render snapshots. Shared 61-tick execution
and split JSON restoration pass. Native full execution/restoration and
explicit script weight controls still require acceptance.

2026-09-19 native morph draw integration: AnimationDraw now carries the
scene morph binding. Native loading verifies the registered published asset
and editable model hash, source hash, bounded morph file and semantic vertex
inventory before sampling. Explicit weights override sampled target values.
Corner deformation feeds GPU skinning and its bounds calculation. Direct
clip bindings 1.0/1.3 are supported; other playback bindings are rejected.
Actual native/WebGL image comparison passed on the original triangle fixture.
Script resource capture, blend composition, unskinned geometry and editor
acceptance remain open; earlier pending-draw notes below describe history.

2026-09-19 morph increment: scene.mesh.morph attaches a revision-pinned
resource with explicit per-instance weight overrides through the standard
ChangeSet transaction. Studio currently admits direct clip bindings 1.0/1.3;
weights are sampled at the absolute instance clock and overrides are applied
after sampling. Derived corner deformation precedes GPU skinning and preserves
semantic seam references. Native resource admission and scalar sampling now
match 1,650 shared samples; native scene drawing is still pending. This is not
a completion claim for morph editing, unskinned geometry or blended playback.

Status: source and instance data contract 1.0.0 frozen on 2026-09-15.
P47 overall acceptance remains open.

## Version and migration authority

The source and instance schemas in `schemas/animation-contract-v1.json` are
identified by SHA-256. Fields, semantic ID meaning, coordinate conventions,
bind-matrix formula, tick/loop boundaries and interpolation semantics documented
here define version 1.0.0. JSON member order and whitespace carry no semantic
meaning. Parsers reject unknown fields and versions; they never silently discard
channels or rewrite inputs. Empty source collections are allowed authoring state.

An extension requiring different fields or meaning must introduce an explicit
schema version and preserve the v1 reader and fixtures. Migration must be a
previewable, diagnosable operation with native approval, audit and rollback;
no migration is currently implemented because v1 is the initial public version.
The schema hash check must not be updated merely to silence an accidental change.
Admission budgets may be reduced by a host with an explicit budget diagnostic;
larger limits do not permit changing v1 field meaning. Model source revisions are
optimistic concurrency guards, not animation schema versions.

P48–P52 runtime/renderer/editor features remain unimplemented or partial. Their
delivery is not implied by freezing the authoring/instance data contract. Future
state machines, events and morphs must extend it under the version rule above.

## Source authority

`schemas/animation-source.schema.json` defines source version 1.0.0.
`studio/animation/animation-source.ts` rejects unknown versions/fields, invalid
hierarchies, duplicate semantic IDs, unresolved local targets, non-unit rotations,
invalid key ordering, missing cubic tangents, and non-normalized weights. It does
not silently repair input. Diagnostics contain code, JSON pointer, and message.

Animation, skeleton, bone, node, skin, clip, track, and key IDs are globally unique
within a source. Vertex IDs are unique within a skin and identify authoring
vertices, never renderer array positions. Mesh-resource and vertex existence
require project-resource validation, which is not implemented here.

Nodes and skeleton bones hold parent-local bind TRS. Quaternions use x,y,z,w.
The intended coordinate basis is right-handed, +Y up, meters, with column-major
matrices and column vectors. `bindMatrix` maps mesh-local coordinates into the
skeleton coordinate space at bind time. Each bone's `inverseBindMatrix` is the
inverse of its composed world bind TRS in skeleton space. It does not include
the mesh bind transform. An importer must convert source-file conventions to
this representation; no glTF index or raw accessor is an authoring ID.
Empty top-level collections are legal for a new authoring document.

The CPU reference composes parents before children regardless of array order.
For bone world pose G, inverse bone bind B, and mesh bind M, the mesh-local skin
matrix is inverse(M) * G * B * M. At bind time G * B is identity, so each palette
matrix is identity. Normalized weighted positions therefore retain their original
mesh coordinates. The parser checks this residual to absolute tolerance 1e-5.
Bind matrices must have exact affine bottom row (0,0,0,1); singular and
near-collinear matrices fail when abs(det) <= 1e-12 times column-length product.
Overflow in composition, inversion, or CPU point evaluation fails explicitly.

## Sampling contract implemented now

Keys use source ticks, optionally fractional; ticksPerSecond is an integer.
The pure sampler accepts an absolute nonnegative safe-integer simulation tick
and a positive safe-integer simulation frequency. Conversion rejects integer
overflow. It never depends on a window, GPU, random source, or wall-clock time.

Non-looping samples clamp to the clip duration. Looping samples use [0,duration)
and map exact duration multiples to zero. Each track holds its first/last key
outside that track's keyed range; STEP changes at the exact key tick.
Unkeyed properties use bind TRS. Returned local poses do not alias source data.

Translation and scale LINEAR use component interpolation. Rotation LINEAR uses
normalized shortest-path slerp, with normalized linear interpolation near equal
rotations. CUBICSPLINE uses Hermite interpolation with derivatives per source
tick; rotation results are normalized without sign-flipping authored cubic keys.
A singular interpolated quaternion fails explicitly. Bind scale must be nonzero;
animated scale may cross zero. CPU positional skinning supports zero and negative
animated scale without inverting the animated bones. Normal/tangent handling for
singular or negative scales and mirrored winding remain to be specified/tested
before GPU delivery. Nonuniform negative affine inversion is tested independently.

Determinism currently means repeated sampling and serialization/reopen within the
same JS runtime. Cross-language Player parity and GPU tolerance are NOT_RUN.

## Budgets and outstanding work

Source UTF-8 size: 64 MiB; total keys and skin vertices: one million each.
Combined skeleton bones: 16384. Aggregate counts are checked immediately after
schema validation and before semantic ID/weight/hierarchy indexing.
Schema caps include 4096 nodes, 128 skeletons, 1024 bones per skeleton,
256 skins, 8 influences per vertex, 1024 clips, 4096 tracks per clip, and
65536 keys per track. Numeric bounds are finite and declared in the schema.

Still required: complete mesh fixtures and project dependency linking, instance
playback component integration and complete dependency transaction acceptance. State
machines, morphs, and retargeting require explicit versioned extensions later.

Evidence: [P47 initial implementation](../testing/P47-ANIMATION-BASELINE.md).

## Shared read commands and Engine MCP

`animation.describe`, `animation.query`, `animation.validate`, and
`animation.sample` now share one schema-validated implementation between
StudioCommandRegistry and the real stdio Engine MCP server. File commands take
an `animations/*.animation.json` project-relative path plus `expectedSourceHash`.
Read the current hash using `project.read_file` first. A revision mismatch fails
with `ANIMATION_SOURCE_STALE`; invalid source validation returns field diagnostics.

The workspace file reader currently imposes its existing 4 MiB text-read ceiling,
reported separately by describe from the 64 MiB standalone source parser limit.
Sample accepts clipId, simulationTick, simulationTicksPerSecond and optional loop;
it returns local poses, node/bone world matrices and skin palettes by semantic ID.
Commands are read-only and advertised as such to Codex's native reviewer.
They do not prove mesh dependency completeness, rendered frames, animation
publication or write-transaction acceptance.

`capabilities.list` includes compact animation metadata with contract version,
discovery entry point, supported CPU/source operations, explicit unavailable
runtime/editor features and the native ChangeSet workflow. Each of the six
tools has a scope-specific description rather than a shared generic disclaimer.

`animation.preview` now accepts path, expectedSourceHash (null for creation),
and a complete candidate source object. It validates the source and returns
standard project.file.create/write operations without writing. Submit those to
change.propose and use the existing native approval/apply path. Workspace writes
and approved-file application now parse animation sources as well as JSON syntax.
Source-edit application and exact inverse rollback are verified; external mesh
dependency closure and creation scenarios remain outstanding. Workspace preview
output is limited to 4 MiB to match the existing text editor/read limit.

Creation and rollback now have isolated real-MCP preview evidence including
fresh-registry reopen and conflict preservation. Rename/duplicate entry points
also validate animation source destinations. These checks do not establish
external mesh dependency validity.

## Instance state 1.0.0

`animation-instance.ts` defines version 1.0.0 instance schema and pure controls.
Each semantic instance references one animation and clip, carries an absolute
simulation-clock anchor plus source position, rational nonnegative speed up to
16x, and playing/loop flags. Play/pause/seek/speed changes reanchor without
mutating other instances or source assets. Sampling converts absolute time rather
than accumulating frame deltas, rejects backward/unsafe simulation ticks, and
uses the same clip sampler. State serialization/reopen preserves future samples.
Scene attachment, resource-revision migration, live MCP controls and Player
integration remain open. The independent schema is
`schemas/animation-instance.schema.json` and is returned by animation.describe.

## Authoring mesh identity

Skin references now require meshResourceId and meshPartId. The model source
linker resolves the named control-mesh part, verifies every skin vertex exists,
and requires every part vertex to have influences. It returns part-local
positions; bindMatrix maps these coordinates to skeleton bind space. Part
transforms are not implicitly applied twice. Procedural surface vertex indices
cannot stand in for authoring IDs. The actual project resource manifest resolver,
dependency revision guards and generated/GPU vertex mapping remain open.

The deformation-strip fixture builds through the existing model tessellator
into four triangles; bind preservation and bent CPU positions match analytic
expectations. This is the first full editable geometry fixture, not GPU evidence.

`animation.dependencies` now resolves the project's asset manifest to registered
model-recipe sources, verifies source hash and model identity, and links the
selected authoring part/vertices. It returns manifest/source revision guards.
The workspace reader owns project containment and its existing text-size limit.
The same resolver is now mandatory for skinned-source previews and workspace
animation writes, including the approved-file application path. Candidate
transaction files override disk reads when validating approved multi-file writes.
Existing ChangeSet project fingerprints reject a dependency source changed after
approval. Published GLB integrity, material/texture closure, generated vertex
mappings and multi-resource publication acceptance remain unfinished.

The source-level multi-file transaction has now been exercised by renaming one
semantic control vertex in model topology and two skins, updating registration
hash, applying all four files and rolling back their exact bytes. A mismatched
last skin rejects the entire preview without modifying any project file. This
does not establish published binary or material dependency acceptance.

Hierarchy validation caches completed parent chains, so a child-first deep chain
does not cause repeated full ancestor walks. Bind world transforms are cached
per skeleton for validation of multiple skins. A reversed 4096-node chain and
its cyclic variant, plus over-budget cross-collection bones/keys/vertices, are
covered by check-p47-animation-budgets.ts. This bounds admission work; it is not
a runtime crowd-animation performance claim.

## 2026-09-15: source 1.1 binding semantics

The frozen 1.0 schema remains byte-identical. A separate
`schemas/animation-source-v1.1.schema.json` requires an explicit `bindingMode`
on each skin. `rest-pose` preserves the 1.0 invariant and palette
`inverse(M) * jointWorld * inverseBind * M`. `mesh-to-joint` retains imported
mesh-to-joint matrices independently of the default joint pose and uses
`inverse(M) * jointWorld * inverseBind`; M describes output-local to skeleton
coordinates, not a second bind-shape operation. GLB import should use identity
M and must not add the skinned mesh node transform to the result.

Both modes retain affine/invertible matrix validation and semantic references.
`migrateAnimationSourceTo11` explicitly upgrades validated 1.0 sources by adding
`rest-pose`, with no ID, pose, weight or matrix changes. It is a pure function;
persistence uses existing source preview/ChangeSet admission. No automatic
on-read rewrite or implicit downgrade occurs. Instance protocol stays 1.0.
`animation.describe` keeps its legacy schema field and adds `sourceSchemas`;
capability metadata lists both source versions. The new schema is implemented
but has not been declared a new frozen contract pending complete P48 import.

For editable imported shading, ModelRecipe 1.1 control meshes now accept optional
versioned face-corner `frames` (version 1.0.0). Complete semantic corner coverage
and a canonical mesh fingerprint prevent silent reuse after geometry edits.
Frames cannot be combined with subdivision or regenerated smooth normals.
Geometry generation transforms normals by inverse transpose and tangents by the
linear transform followed by orthogonalization. This is source/CPU support;
runtime GPU/Player acceptance is still separate.

## 2026-09-15: scene mesh animation binding

An optional render:mesh3d data.animation binding carries schemaVersion 1.0.0,
project-relative descriptorPath/sourcePath, semantic skinId, and the existing
AnimationInstance state. It is projected unchanged into the drawable animation
field after shared structural validation in TypeScript and native QuickJS.
Resource resolution remains outside projection: the project loader validates
source identity, skin-to-mesh association and current file revisions before
building derived GPU data. Authoring stores no renderer handles or palette
slots. Binding projection does not yet imply regular Player/Studio rendering
support; that integration and editor/command admission remain unfinished.


### P50 源时间观察（2026-09-16）

animation.sample 支持 sourceTick 数值读参数（0..1e9），与整数 simulationTick / simulationTicksPerSecond 二选一；不允许混用。用于无损观察源中的小数关键帧，沿用 sampleAnimationSourceTick 和同一源哈希/校验流程，不改变固定 tick 模拟时序。旧整数时间协议保持兼容。解析值、MCP、循环和错误参数证据见 p50-source-time-mJR1zs。


### P50 authored scene binding 1.3.0 (2026-09-19)

Version 1.3.0 explicitly binds the authoritative animation source and selected skin
without an animation import snapshot. It requires `descriptorPath: null`,
`sourcePath`, `skinId` and the existing clip playback `state`; machine/layer fields
are rejected. Missing descriptorPath is invalid. Versions 1.0/1.1/1.2 retain their
required import descriptor and strict provenance checks. There is no automatic
fallback from a damaged or missing legacy import to authored mode.

The shared command schema/parser, scene authoring admission and TypeScript project
loader recognize the new version. Authored loading retains path/byte budgets,
source and model/material validation, skin-to-mesh matching and revision guards.
Native draw preparation recognizes the version and retains published mesh hash,
vertex mapping and skin validation. This is protocol/runtime groundwork, not
acceptance of native authored rendering or the timeline entry point.

Evidence: `artifacts/p50-authored-runtime-HAyJTv/result.json` compares authored and
legacy binding samples and rejects invalid descriptor/version combinations and
wrong meshes. `cargo check -p ai-game-player` passes (existing unused part_id
warning). Full transaction, no-import project, native rendering and UI end-to-end
acceptance remain pending; P50-01 is not marked complete.


### P50 clip trimming (2026-09-19)

`animation.clip.trim_preview` requires source revision, semantic clip ID,
startTick/endTick and rotationToleranceRadians (1e-6..1e-2). It rebases the selected
interval to zero while preserving clip/track IDs and retained key IDs. New boundary
keys use deterministic semantic IDs. STEP and vector Hermite boundaries retain
the original sampled curve, including constant pre/post-key tails. Non-STEP
rotation tracks are resampled to LINEAR with seven interior probes per adaptive
segment. Reports state measured angular error, key counts and sample counts;
this is not a certified continuous error bound. Work is bounded by 500000 probes,
4096 resampled keys per rotation track and depth 20, plus normal source budgets.
The preview returns ordinary validated source write operations and does not write.
External event markers, state machines and playback checkpoints are not rewritten;
consumers must revalidate their source revisions and timing after applying a trim.
Evidence: artifacts/p50-clip-trim-Y2DObh, 20020 dense comparisons, maximum measured
error 9.84898e-6 radians with requested 1e-5 tolerance; MCP apply/rollback passed.
UI trim workflow and native edited-clip rendering remain pending.

## P51 retarget profile and scene binding (2026-09-19)

`animation-retarget.schema.json` defines profile 1.0.0: semantic source/target
animation and skeleton IDs, and 1–512 one-to-one bone pairs with explicit
`translationScale` (0–1000000). Profiles are bounded to 256 KiB and stored beneath
`animations/retarget/`. Both skeletons use compatible coordinates/units and
positive uniform rest scales. Sampled animated scale changes are rejected.

Rotation uses the donor world animated/rest delta applied to the target world
rest rotation, then converts to the evaluated target parent frame. Translation
preserves target rest offsets and adds donor displacement transformed between
rest-parent frames, with parent-scale compensation and the explicit mapping
factor. Zero preserves target bone lengths; unmapped bones retain local rest
poses and follow their evaluated parents. Source keys are sampled directly,
including STEP and cubic interpolation; no implicit baking or identity guessing.

`animation.retarget.sample` is read-only and requires all three revisions.
`animation.retarget.preview` validates creation/replacement and returns guarded
`animation.retarget.write` operations. Apply uses normal native approval, audit
and inverse transactions; stale inputs reject without partial writes.

Scene binding 1.4.0 uses `descriptorPath:null`, target `sourcePath`/`skinId`, one
**donor** playback `state`, and `retarget:{sourcePath,sourceHash,targetHash,
profilePath,profileHash}`. The source/target/profile bytes are captured together
in execution identity. Resource refresh is explicit and preserves compatible
playback state. `ctx.controlAnimation` controls the donor clock. Target geometry,
weights and material dependencies remain authoritative for drawing.

Root motion extracts the final target root and applies its rigid delta once to
the actor, using the existing kinematic collision policy. Target root scale must
be unit; enabling/disabling extraction rebases the actor to preserve the current
world pose. Evaluation order is retarget → root extraction → target constraints
→ sockets/skinning. Events use donor clip timing and donor revision, not target
clips. Studio and native Player share the deterministic script host; native GPU
and socket evaluation independently sample and extract the target pose.

Current binding supports a donor clip, not retargeting an entire machine/layer
checkpoint. There is no automatic humanoid correspondence, automatic unit/axis
conversion, full-body IK, nonuniform/negative rest-scale support, or animated-scale
retargeting. Mapping labels currently expose semantic IDs; friendly imported bone
names and automatic matching remain usability improvements. Morph targets and
performance/LOD acceptance are separate P51-05/P52 requirements. These boundaries
must remain discoverable through animation.describe/capabilities.list.

Requirement-to-evidence audit: docs/testing/P51-ACCEPTANCE-AUDIT.md, P51-04 entry.
Machine baseline verification does not imply owner acceptance or release.

### P51-05 implementation in progress: morph resource and conversion

The new standalone animation-morph schema 1.0 addresses targets and vertices by
semantic IDs and pins its base mesh revision. Sparse mesh-local POSITION, NORMAL
and TANGENT deltas are applied before skinning. Weights are independent signed
scalars, not skin influence probabilities; cubic overshoot is preserved. Direction
vectors are normalized after deformation, with tangent handedness unchanged.
Defaults apply to unanimated targets. Clip tracks share the existing instance clock,
including pause, seek, fractional speed and loop semantics.

Bounds: 16 MiB/resource, 64 targets, 250,000 base vertices, 1,000,000 total sparse
deltas, 4,096 tracks, 4,096 keys/track and 65,536 total keys; weights are finite and
bounded to absolute 1,000,000. Duplicate clip/target channels and stale mesh hashes
fail admission. Pure sampling and deformation do not mutate authoring data.

The internal glTF adapter decodes sparse deltas and scalar multi-target weight
channels; cubic data uses in/value/out blocks per key and tangents are converted
from seconds to source ticks. Node weights override mesh weights, then zero defaults.
This adapter is not yet wired to project import. Source 1.1's nonempty TRS track
requirement does not express morph-only clips; a versioned solution is pending.
Do not advertise end-to-end morph support until import, MCP edits and both runtimes
have passed the P51-05 acceptance scenario.

### Source 1.2: clock-only pose clips for morph animation

Source 1.2 preserves 1.1 binding semantics and allows zero pose tracks in a clip.
Duration remains strictly positive and bounded to 1e9 source ticks. A clock-only
clip leaves every node/bone at its authored rest pose while associated morph tracks
sample its independent instance clock. It needs no fabricated transform channel.
Sources 1.0/1.1 still reject empty tracks. The explicit 1.1 migration refuses to
downgrade 1.2; conversion must never silently discard later-version semantics.

Studio and native Player accept the version and share clock/rest-pose behavior.
Shared discovery includes the 1.2 schema. The GLB core converts explicitly mapped
morph channels before determining clip duration, emits 1.2 only for morph-bearing
imports, and keeps 1.1 for existing imports. The static primitive reader receives
base geometry only after morph data has been decoded into the returned morph map.
Missing target mapping fails; morph data is never intentionally discarded.

This supersedes the earlier pending pure-morph-clock design note. Project import
identity/persistence, unskinned morph geometry and actual deformation in Player
remain pending and must not be inferred from schema support.

### Morph first-import identity and transaction integration

Automatic import now assigns morph-target semantic IDs through the existing
fingerprint reconciliation. Target content includes the part, name, default weight
and sparse vertex deltas; clip fingerprints include expression channels. Target
reordering with corresponding weight-channel reordering preserves semantic IDs.
Unnamed targets use a neutral name rather than a positional authoring identity.

The first import creates animations/morphs/*.morph.json in the same guarded ChangeSet
as the model, animation source, manifest and retained GLB/identity snapshot. Each
morph resource pins the exact model-source bytes; inspect returns its ID/path/hash
and bound semantic skin/part. Rollback restores the complete import transaction.
The morph resource is editable authoring data; the GLB is retained provenance.

Morph reimport still requires its own three-way merge and guards. Until implemented,
the reimport service explicitly rejects morph-bearing imports, preserving local
expression edits instead of passing them through the model/TRS-only merge.

### Shared morph authoring and sampling commands

animation.morph.preview validates a complete candidate against expected animation,
model and morph hashes; new resources explicitly expect null for the morph hash.
An existing resource retains its ID. The returned animation.morph.write operation
uses ordinary native-approved ChangeSets, retaining source/model guards and exact
inverse history. No alternate approval or direct MCP mutation path is introduced.

animation.morph.sample accepts an admitted instance checkpoint and fixed simulation
tick, returning independent scalar weights and semantic authoring vertex positions
before skinning. Derived corner normals/tangents are intentionally outside this
query; renderer integration must apply those channels to actual draw geometry.
The initial commands bind via a source skin and editable control-mesh part;
unskinned morph resources and scene playback remain pending P51-05 requirements.

### Morph reimport merge and guard semantics

The earlier temporary rejection of all morph reimports is superseded. Reimport
performs semantic three-way merge keyed by target ID, delta vertexId, track ID and
key ID; numeric tuples are atomic. Independent local/upstream edits coexist, while
competing edits and delete/edit conflicts return exact resource/field paths.
Source/model inputs and each local morph resource must admit at their own revisions.
The merged resource is validated against the merged source/model and pins the exact
final model hash; the model hash is derived metadata, not an expression conflict.

Preview returns expectedMorphHashes for all affected resource paths, including null
for new paths. Commit requires an exact guard map for morph-bearing reimports;
legacy non-morph imports retain compatibility without that optional field. Existing
morph files join owned import files in the same preview/approval/audit/inverse
transaction. New-path collisions and missing owned resources fail. Removing a morph
resource still requires reference migration; it is not an implicit cleanup action.

### Morph render corners before skinning

The initial draw-stage implementation applies sparse morph deltas on the CPU to the
128-byte GPU skin input, then uses existing GPU skinning. A semantic vertex may
appear in multiple draw corners; each corner keeps its own base normal/tangent.
After delta accumulation, normal/outline directions normalize and tangent XYZ is
orthogonalized against the new normal. Tangent W and all joint/weight bytes remain
unchanged. Each update derives from immutable base input, preventing accumulation
across frames or instances. Browser and native implementations are independently
checked against analytic values and actual GPU output.

WebGlSkinner permits changing position/direction input with the same vertex count
and influence bytes, rejecting invalid input before upload and restoring GL state.
This is a CPU morph stage feeding GPU skinning, not a GPU morph shader. Scene binding
and runtime resource integration are not yet connected; performance remains P52.

### 2026-09-19 P51-05 未蒙皮 GLB 导入增量（未验收）

GLB 导入器与资源计划现将未蒙皮 primitive 保存为 AnimationSource 1.3 的
mesh-binding，保留节点、稳定顶点、变形目标和权重轨道；生成可编辑模型，
不创建虚拟骨架。导入源的局部坐标对应 identity bindMatrix，变形后应用节点世界矩阵。
重导入身份映射、源表语义合并及 morph 三方合并已支持 meshes；保留最高兼容协议版本。

证据 artifacts/p51-unskinned-glb-3C50LY：61 帧独立解析值、父节点旋转、
稳定身份重建、可编辑模型链接，以及上游默认值和本地关键帧合并/冲突保护。
该三方合并检查为共享核心检查，不代表未蒙皮编辑命令或完整重导入 MCP 已验收。
artifacts/p51-morph-transaction-gkKY9p：真实 MCP 导入预览、过期拒绝、应用、
新进程读取、精确逆操作及重新应用；metadata 使用 meshBindingId，不伪装为 skinId。
蒙皮回归 artifacts/p51-morph-glb-PVRfbm 通过；TypeScript 与定向 Lint 通过。

场景绑定、脚本控制、Studio/原生实际绘制及未蒙皮编辑命令仍待接通。
本增量不是画面验收；P51-05 保持未完成，R8 24/30，无发版或活跃客户端重启。

### 2026-09-19 P51-05 未蒙皮变形编辑与重导入 MCP 增量（未验收）

animation.morph.preview/sample/write 现接收 skinId 或 meshBindingId，严格二选一，
并通过对应模型顶点绑定验证资源。采样仍明确返回节点变换前的模型局部位置。
错误绑定、缺少绑定、同时提供两种绑定均拒绝；保留源/模型/变形文件版本钉住。

artifacts/p51-morph-authoring-pJoGTU：真实 MCP 新建、修改关键帧与顶点增量、
解析位置对照、过期拒绝、审批审计及两次精确逆操作通过。
artifacts/p51-morph-reimport-Wut9if：真实 MCP 保留本地关键帧并合并上游默认值，
显式身份冲突解决、同字段冲突保护、过期拒绝、新进程重建与精确逆操作通过。
这补齐上一增量仅验证共享三方合并核心的限制。TypeScript、定向 Lint 通过。

场景播放尚未接通：当前场景绑定解析与加载仍要求 skinId，需要独立版本的节点网格
绑定及相应共享运行时、Studio/原生绘制路径。不得将本增量当成场景/画面验收。
P51-05 未完成，R8 保持 24/30；未发布或重启用户客户端。

### 2026-09-19 P51-05 节点网格绑定加载与采样基础（未验收）

新增独立 1.5 节点绑定类型/纯解析器（meshBindingId，非 skinId）及项目加载器。
加载已注册可编辑模型、材质依赖和可选变形资源；采样顺序为局部变形、部件矩阵、
节点世界矩阵乘绑定矩阵。模型顶点位置查询不伪造绘制用的法线/切线。
固定 tick 采样不读文件；调用方可检查所有版本守卫。返回元数据与内部采样数据隔离。

artifacts/p51-node-binding-Rc34iB：61 帧独立解析值、负权重覆盖、JSON 重建一致，
错误资源及 6 类非法绑定拒绝；四种资源改动触发过期检查。
额外修改部件平移并加入父节点平移轨道，tick 30 的预期点 (1,3.5,0) 通过，
证明部件变换与动态节点变换次序正确。TypeScript 与定向 Lint 通过。

这是共享资源加载与采样基础，尚未接入场景 JSON admission、脚本宿主或绘制入口；
不代表用户现已能从场景 UI 使用 1.5 绑定，也不代表原生或画面验收。
下一步接场景事务/运行时捕获，然后接 Studio 与原生绘制。R8 24/30，未发布。

### 2026-09-19 P51-05 节点绑定场景事务与脚本宿主增量（未验收）

scene.mesh.animation / scene.animation.control 接受独立 1.5 meshBindingId，
验证源、模型链接与实例唯一性。场景可绑定普通 morph 资源；捕获校验使用节点网格
身份且包括资产清单守卫。投影协议能保留该绑定，脚本宿主加载同一纯解析器并支持
固定 tick 播放控制与变形权重覆盖。状态机扫描器正确跳过已校验的节点绑定。

artifacts/p51-node-scene-L8BWX7：真实 MCP 预览不写入、绑定动画/变形、tick 30
暂停、逐项精确逆操作；错误捕获身份拒绝。脚本 tick 10 暂停、20 恢复、30 设负权重，
61 帧与 30+31 分段 JSON 恢复场景及投影一致；最终 positionTick=10、anchorTick=20、
playing=true，权重=-0.5。原有蒙皮控制回归 artifacts/p51-morph-runtime-SEfXYF 通过。
脚本宿主增量编译 2.14 秒（格式同步后 1.35 秒）；TypeScript 与定向 Lint 通过。

注意：脚本宿主验证不是原生 Player 绘制验证。Studio GPU 资源与原生绘制尚未接通；
当前 GPU 入口对新绑定明确报告 ANIMATION_NODE_DRAW_PENDING，不能声称场景已经可见播放。
节点绑定的无 morph 资源捕获闭包、层/状态机组合也仍需后续综合验证。
P51-05 未完成，R8 保持 24/30；文档看板同步，无发布或活跃客户端重启。

### 2026-09-19 P51-05 未蒙皮 Studio 实际绘制增量（未验收）

资源 worker/请求/缓存接入 1.5 节点绑定，校验发布 GLB 与可编辑模型来源。
节点网格角点复用变形载体，关节/权重槽为零且不参与蒙皮；没有创建虚拟骨架。
新增独立节点帧变换及 drawable 私有缓冲，计算逆转置法线、正交切线及反射手性。
当前节点变换为 CPU 计算后上传 GPU 绘制，不宣称 GPU 节点计算或已达 P52 性能指标。
移除了此前 ANIMATION_NODE_DRAW_PENDING；骨骼约束/根运动组合仍显式拒绝。

artifacts/p51-morph-viewport-431hzk：隔离 Electron 实际 WebGL 绘制，带父子部件
变换和阵列的两个未蒙皮三角网格，17,995 像素通道变化；seek、覆盖、资源释放重建
画面精确一致，过期 morph 拒绝。两张截图已查看，确有几何变化；这是技术夹具，
不是正式表情资产或自然角色动画验收。原有蒙皮绘制回归 p51-morph-viewport-lGD6tT 通过。
check-p51-node-corners.ts：独立解析位置、非均匀缩放法线、切线、反射手性、
输入不变与非法数据通过（测试修正正负零比较）；动画资源缓存回归、TypeScript、
定向 Lint 通过。没有全量发布构建，没有重启用户活跃客户端。

原生 Player 节点绑定/绘制、无 morph 资源闭包、层/状态机组合、完整工作台入口及
正式表情资产仍待完成。R8 保持 24/30，P51-05 不增加验收数。

### 2026-09-19 P51-05 原生节点网格绘制与恢复增量（未验收）

原生 Player 通过独立 1.5 路径验证节点绑定、资产注册、可编辑模型身份与完整顶点表、
发布 GLB 来源和变形文件。使用真实角点数据做变形及节点矩阵变换，法线逆转置、切线
正交化并保留反射手性，然后上传绘制；不建立虚拟蒙皮。矩阵退化判断已与共享相对阈值一致。
原生 morph 资源捕获接入节点网格身份；脚本使用同一节点控制解析器。

artifacts/p51-morph-viewport-431hzk/native-result.json：实际原生绘制改变 5,885 像素，
seek、权重覆盖与重建精确一致，过期资源拒绝；与 Studio 平均像素通道误差最大
0.035111，差值大于 2 的通道占比最大 0.001168。两端 rest/motion 截图已查看。
首次编译 24.61 秒/绘制测试 4.51 秒；矩阵判定修正后编译 11.86 秒/测试 4.54 秒。
原有蒙皮实际绘制回归 p51-morph-viewport-lGD6tT 通过（缓存构建，测试 4.60 秒）。

artifacts/p51-node-scene-0HBSps：共享捕获与原生捕获资源相同，改错 modelHash 拒绝；
原生 61 tick observe、批量、逐帧及 30+31 JSON 恢复一致，场景动画与 morph 绑定同
Studio；native-runtime-result.json 通过，运行测试 0.25 秒。TypeScript/定向 Lint 通过。
这些是原生开发夹具验证，未打包、安装、发布或重启活跃客户端。

完整工作台选择/编辑入口、无 morph 脚本资源闭包、层/状态机组合、正式表情资产及
综合 P51-05 验收仍待完成。CPU 变形/节点变换不代表 P52 性能验收。R8 保持 24/30。

### 2026-09-19 P51-05 无表情节点动画资源闭包（未验收）

animationSources 对含节点网格的源新增 nodeMeshes 注册模型/部件/源文件版本目录及
nodeManifestHash。共享与原生读取都校验资产注册、模型身份及完整顶点库存，限制
读取字节数；同一源的后续实例仍逐个校验绑定，不能利用缓存绕过错误网格检查。
脚本控制、输出投影与 Studio 回收输出均对照捕获目录，覆盖没有 morph 的节点动画。

artifacts/p51-node-capture-DtTTwZ：无 morph 的 61 帧及 30+31 恢复一致；模型过期拒绝，
资产清单变化改变执行版本；合法网格赋值脚本可运行，相同脚本替换为错误网格被宿主拒绝。
纯校验器明确返回 NODE_CAPTURE 错误；宿主顶层异常目前只返回通用 SCRIPT_HOST_FAILED，
因此该负例同时保留合法脚本对照，不声称用户已获得详细错误提示。
native-capture-result.json：两端目录完全一致、错误网格及过期模型拒绝（编译 27.30 秒，
测试 0.01 秒）。native-runtime-result.json：原生 observe/批量/逐帧/分段恢复与共享
场景和绑定一致，测试 0.18 秒；格式同步后的增量编译 6.51 秒。
蒙皮 morph 控制回归 p51-morph-runtime-bnFLqk、TypeScript 和定向 Lint 通过。

本轮补齐无 morph 脚本资源闭包；工作台入口、节点层/状态机组合、正式表情资产及
P51-05 综合验收继续。R8 保持 24/30；未打包发布或重启活跃客户端。

### 节点网格编辑入口（2026-09-19）

编辑器统一列出 source.skins 与 source.meshes，以绑定种类选择 skinId/meshBindingId 和依赖模型修订；节点场景绑定写入 1.5.0，所有修改仍走共享预览和事务。节点模式尚未接通的骨骼功能不显示为可用。隔离编辑组件证据与剩余边界见 docs/testing/P51-ACCEPTANCE-AUDIT.md“节点网格编辑入口”。


2026-09-19 节点 Workbench 增量：完整编辑、创建、迁移、绑定、重开与逆事务通过 p51-morph-workbench-qBRhli；界面添加关键帧后实际轮廓变化 6,770 像素且重开一致。渲染器改用纯节点采样，修复 Ajv 动态编译触发 CSP 空白页，共享入口保留完整验证。详情及限制见 docs/testing/P51-ACCEPTANCE-AUDIT.md“节点 Workbench 闭环与 CSP 修复”。R8 保持 24/30，组合与完整资产验收待续。

2026-09-19 节点分层采样基础：共享内部采样可将最终混合姿态用于节点网格，并使用同一层实例采样表情。覆盖/附加、显式节点遮罩共 244 tick 解析位置及恢复检查通过 p51-node-layers-Nd6I7Y；单片段回归 OmuDba 通过。尚未接入场景/脚本/UI/原生运行，P51-05 不勾选，R8 24/30。详细证据见 P51-ACCEPTANCE-AUDIT 同日条目。

2026-09-19 节点层绑定加载：内部 1.6.0 以 meshBindingId+完整层 checkpoint 绑定，资源加载检查源/层/模型/表情与注册清单。五档混合、JSON 恢复、元数据隔离及五类过期保护通过 p51-node-layer-binding-fuLncA；尚未注册场景协议、MCP、脚本及两端分发，不代表可运行节点分层完成。细节见 P51-ACCEPTANCE-AUDIT 同日条目，R8 24/30。

2026-09-19 节点层场景事务：1.6.0 已注册共享场景 schema，MCP 可绑定、控制叶时钟和保存表情覆盖；真实预览/应用/精确逆事务通过 p51-node-layer-scene-sY1l5P，原节点脚本场景回归 JgYXmA 通过。脚本捕获、两端运行及 UI 尚待接通，不代表运行验收；详情见 P51-ACCEPTANCE-AUDIT 同日条目。R8 24/30。

2026-09-19 节点层脚本链路：1.6.0 共享捕获、快照与 QuickJS 宿主支持完整层状态、参数、整体/单叶控制及表情覆盖。真实 61 tick 与 30+31 JSON 恢复通过 p51-node-layer-runtime-muoXMR，旧蒙皮附加层回归 V8nYo5 通过。Studio 绘制仍明确 pending，原生 Player 捕获/运行/绘制及 UI 待续；不能以宿主执行代替 Player 验收。详情见 P51-ACCEPTANCE-AUDIT 同日条目，R8 24/30。

2026-09-19 Studio 节点分层绘制：1.6.0 预览 receipt 与 WebGL 最终节点姿态/表情已接通，移除绘制 pending。实际画面解析对照、释放重建、错误 tick 拒绝通过 UeGTw3，旧蒙皮附加层回归 RfFeNT；隔离位移轨道测试改变 47,187 通道，CSP 保持禁用 unsafe-eval。详情见 P51-ACCEPTANCE-AUDIT 同日条目。原生 Player、UI、完整资产待续，R8 24/30。

2026-09-19 原生节点分层：1.6.0 资源捕获、层运行/表情及节点姿态实际绘制接通。原生 61 tick/30+31 恢复通过 31T5Jq；文件中的节点位移轨道与表情两端画面对照通过 quRiUL，平均通道差最大 0.035993，旧节点单片段绘制回归通过。详见 P51-ACCEPTANCE-AUDIT 同日记录。UI/节点状态机/完整资产待续，R8 24/30，无发布。

2026-09-20 节点层 UI：场景选择层栈并写入 1.6.0，参数和播放控制沿用共享事务。组件 100%/150% 绑定/取消/应用/逆操作通过 v3FvFk；完整 Workbench 参数 0.75、实际画面及重开通过 qmprRj，轮廓变化 1,715 像素且重开一致。旧节点回归 eCF1bf 通过。详情见 P51-ACCEPTANCE-AUDIT 同日条目，节点状态机与完整资产待续，R8 24/30。

2026-09-20 节点状态机基础：333 个解析时刻及过渡恢复通过 FTkn8m，内部 1.7 项目加载中点与五类依赖守卫通过 XNomQ9；尚未注册场景/MCP/脚本/两端/UI。详见 docs/testing/P51-ACCEPTANCE-AUDIT.md 同日条目。P51-05 未验收，R8 24/30。

2026-09-20 节点状态机场景事务：1.7 绑定/参数/表情的 MCP 预览应用逆事务通过 GQnvIN，错误过渡/过期机器拒绝；旧节点层回归 W7iNM4 通过。运行/绘制/UI 尚待接入。详见 P51-ACCEPTANCE-AUDIT 同日场景条目，R8 24/30。

2026-09-20 节点机器脚本/Studio 绘制：61 tick 与 15+46 过渡恢复通过 zcJ00r，位移+表情实际绘制/重建/过期拒绝通过 bGKZQH；旧节点层和蒙皮机器回归通过。原生 Player/UI/完整资产待续，详见 P51-ACCEPTANCE-AUDIT 同日条目。R8 24/30。

2026-09-20 节点机器原生 Player：61 tick 与 15+46 过渡恢复通过 gxCs0Y，两端实际绘制/重建/非法绑定拒绝通过 bGKZQH；旧节点层运行和画面回归通过。UI/完整资产/综合验收待续，详见 P51-ACCEPTANCE-AUDIT 同日条目。R8 24/30。

2026-09-20 节点状态机 UI：选择/绑定/参数和精确逆事务通过 55UXBk，完整 Workbench 参数保存及项目重开通过 DnRV3I；旧节点层 UI 回归 JEHOu8 通过。完整表情资产/综合验收待续，详见 P51-ACCEPTANCE-AUDIT 同日条目。R8 24/30。

2026-09-20 完整表情头像：来源 ZTGW5J、导入事务 Fn8Y0T、三表情两端实际绘制/捕获 jVMTq3 通过。导入整网格重复哈希及模型依赖预算不一致已修复；完整资产 MCP 修正/项目重开与综合审计待续。详见 docs/testing/P51-EXPRESSION-ASSET.md 与 P51-ACCEPTANCE-AUDIT。R8 24/30。


2026-09-20 完整头像编辑组合：修复工作区模型读取与引用扫描的 4 MiB 旧限制，统一遵循模型 16,000,000 字节预算；引用扫描总预算与失败拒绝保持不变。时间轴接受动画源 1.2/1.3。完整头像 MCP 编辑、采样、原生审批审计及精确逆事务通过 artifacts/p51-morph-authoring-4YGGoJ。Workbench QHHjmY 已通过编辑、刷新、创建删除恢复、目标迁移与项目重开，但最终定位画面断言失败；截图显示头像裁切，旧黑色轮廓判定不适用于彩色头像，取景和断言需修正后重跑，不能记作完整通过。TypeScript 与定向 Lint 通过。R8 保持 24/30，未发布。


2026-09-20 P51-05 机器基线验收通过：完整头像 MCP 修正/审计/逆事务 4YGGoJ，重导入合并/冲突/逆事务 7jcfcA，两端三表情绘制及恢复 jVMTq3，Workbench 编辑/迁移/重开 pD2bR1（914 个模型轮廓像素变化，重开精确一致）。协议、蒙皮/节点、片段/层/机器、脚本恢复与显式表情映射证据逐项核对，详见 P51-ACCEPTANCE-AUDIT 最终矩阵。R8 为 25/30（83%），P47–P51 处于 validation，P52-01 压缩/LOD/批量更新开始。负责人验收、性能验收与发布未执行；历史段落保留当时状态。


2026-09-20 P52-01 压缩增量（未验收）：新增 animation.compress.preview，共享确定性 LINEAR 关键帧削减及 STEP 等值平台合并，显式局部位移/旋转/缩放容差与误差报告。4,005 个独立采样点通过 vtTzAi；真实 MCP 预览/过期拒绝/原生审批审计/重新读取采样/精确逆事务通过 pPkHU2。测试源紧凑 JSON 2740→2210 字节（约 19%）；不代表完整资产或运行性能。三次曲线和变形资源保留，旋转误差仅采样认证；LOD、批量更新、后台任务、Studio 入口及两端画面验证待续，R8 25/30。详见 P52-ACCEPTANCE-AUDIT。


2026-09-20 P52-01 三次向量曲线压缩增量：位移/缩放 Hermite 曲线使用 Bernstein 控制包络及有界细分检查连续局部误差，不以有限采样点替代上界。三次多项式 5→2 帧，采样点之间隐藏峰值的反例正确保留；16,004 个细分检查通过 UMJq7q。真实 MCP/审计/逆事务 cUkpbd 通过，原生 1,608 个曲线样本一致（缓存准备 0.23 秒、测试 0.01 秒）。三次旋转及变形轨道压缩、LOD、批量更新、Studio 操作入口和实际模型画面尚未验收，R8 保持 25/30。


2026-09-20 P52-01 三次旋转压缩增量：Bernstein 差包络结合四元数范数下界，保守界定归一化后的角度误差；无法证明非退化的候选不删帧。16,002 个细分样本及检查点之间零四元数反例通过 uCy3YG（5→2 帧，实测角误差约 5.96e-9 弧度）。真实 MCP 修正/审批审计/回滚 V3FgEA、原生 804 个样本一致通过（0.01 秒）；向量回归 EgHonk 通过。实际资产画面、变形轨道压缩、LOD、批量更新及 Studio 入口待续，R8 25/30。


2026-09-20 P52-01 批量采样增量：新增 animation.sample_batch 和 AnimationRuntime.sampleBatch，单次请求按片段/实际源时间复用姿态及骨骼矩阵，返回缓冲独立；4096 实例/100 万姿态条目/64 MiB 打包输出预算。运动夹具 X6217I 的 256 实例只计算 2 组姿态与矩阵，逐实例字节一致，暂停/循环/半速/定位、逆序、返回值隔离和真实 MCP 过期/非法输入拒绝通过。尚未替换渲染主循环或接入原生批处理，不能据此宣称帧率提升；LOD/性能/完整交付待续，R8 25/30。


2026-09-20 P52-01 原生批量姿态增量：AnimationResource.sample_playback_batch 按片段及有效源时间复用单次请求内姿态，先校验全部请求，输出独立。fTjRlg 的 256 实例/2 组姿态与共享端和原生逐实例一致，定位后重新分组、返回值隔离、非法输入及空请求通过；增量编译 25.19 秒，实际测试 0.02 秒。51 项原有播放回归 VaUdav 通过。尚未接入两端渲染主循环或原生矩阵批量，未进行帧率/LOD 验收，R8 25/30。


2026-09-20 P52-01 原生绘制帧内复用：Player/快照共同绘制入口按源内容哈希、片段、有效源时间缓存纯片段姿态，仍逐实例验证资源和执行蒙皮/表情。真实 GPU 三实例变形 _ex7hquz、骨骼位移 sp_wa_wt 均从 3 次采样降至 2 次，缓存/未缓存及重建画面逐像素一致；错误缓存同伴拒绝，截图已检查。原蒙皮变形回归通过。Studio 绘制、机器/层/节点等组合、LOD 和固定硬件性能仍待验收，R8 25/30。


2026-09-20 P52-01 Studio 真实绘制帧内复用：WebGL 每次 draw 新建 AnimationFrameCache，按已验证源哈希/片段/源时间复用基础姿态，保留实例变形、约束及 GPU 输出独立。技术蒙皮 Zz00aU 与完整头像 eGF9z2 均 3 实例→2 次采样，缓存前后及重建逐像素一致，错误同伴拒绝；截图已检查。版本/隔离/4096 组容量回退 tsSE8R 通过，完整头像原生画面对照回归 11.14 秒通过。未做帧率/LOD 验收，R8 25/30。


2026-09-20 P52-01 动画时间 LOD 基础：新增版本化距离分级策略、保留原始模拟时钟的视觉降频调度及 animation.lod.sample 只读误差查询。G6xej1 的共享/MCP 边界、时钟控制、恢复和非法输入检查通过；原生 384 个调度/姿态样本一致（测试 0.02 秒）。尚未持久化绑定或启用两端实际绘制降频，骨骼裁减、画面和性能验收待续；P52-01 不勾选，R8 25/30。


2026-09-20 P52-01 LOD 策略资源事务：新增 animation.lod.preview/read 与 ChangeSet animation.lod.write，源和策略修订校验、16 KiB 严格解析及原生审批审计。dOzaDS 通过创建/编辑、双方过期拒绝、项目重开和新 MCP 进程读取采样、精确撤销编辑及删除创建资源。尚未绑定场景或启用实际绘制 LOD，骨骼裁减与性能待续；R8 25/30，P52-01 未验收。


2026-09-20 P52-01 LOD 绑定资源基础：新增浏览器安全的版本化绑定解析和接收端源/策略/网格解析器。aSaqvB 验证蒙皮片段、完整表情头像、节点分层及节点机器四类资源，过期哈希、错误网格、路径/版本/预算错误拒绝，JSON 重建一致。尚未注册场景写入、依赖捕获或实际绘制；P52-01 未验收，R8 25/30。


2026-09-20 P52-01 LOD 捕获/预览依赖增量：按路径捕获策略与源修订，逐宿主验证共享策略；生产动画资源预览可接收 LOD 并将策略纳入依赖记录和 revision。HUzijT 验证技术蒙皮及完整头像、多实例去重、错误同伴拒绝、策略过期拒绝和刷新版本变化。场景协议尚未注册该字段，运行/绘制未启用；R8 25/30，P52-01 未验收。


2026-09-20 P52-01 Studio LOD 请求与缓存版本：预览请求入口严格验证 animationLod；加载器传递并在刷新时保留绑定，策略版本进入缓存键及内存预算。7 类正常/错误响应检查和原加载器生命周期回归通过；CX1vfc 的技术蒙皮/完整头像经请求管理器和生产预览返回一致策略与 revision。场景与绘制未启用，R8 25/30，P52-01 未验收。


2026-09-20 P52-01 Studio 普通片段视觉 LOD：按实际预览相机到实例的距离选择分级，原时钟先校验，再用降频时刻采样姿态/表情。真实 WebGL 技术蒙皮 wvscmE、完整头像 SCG8nV 通过保持区间/边界更新/近处全速/释放重建/播放不变检查，截图已检查。场景写入、原生绘制、动画图与根运动/约束组合待续；R8 25/30，未验收。


2026-09-20 P52-01 原生普通片段 LOD 绘制：Player 读取并校验源/策略后仅调整临时绘制副本时钟，覆盖蒙皮与节点片段。真实 GPU 完整头像 JWtLxB、技术蒙皮 PFkPnA 的保持/边界/近处全速/状态不变/过期拒绝通过；两端降频画面平均通道差分别 0.08567/0.02462。场景写入与复杂图、骨骼 LOD/性能待续，R8 25/30。


2026-09-20 P52-01 共享运行 LOD 捕获/快照：捕获记录每个源/网格/策略关联，QuickJS 和外层校验只允许已捕获修订；编辑投影与脚本快照传递 animationLod。完整头像 MJsU1o、蒙皮 wDqWPZ 的 61 tick 与 15+46 JSON 恢复一致，除元数据外原运行输出不变、过期拒绝。原生捕获/场景事务待续，R8 25/30。


2026-09-20 P52-01 原生 LOD 捕获/运行：公共 attach_script_resources 按源/策略修订捕获并核对网格关联，结果与共享端完全一致。完整头像 4Y4Gmv、蒙皮 U4abXA 的 observe/批量/逐 tick/15+46 重建恢复通过，快照 LOD 与共享端一致；384 样本调度回归通过。场景事务、复杂图、骨骼 LOD 与性能待续，R8 25/30。


2026-09-20 P52-01 LOD 场景事务：新增 scene.mesh.animation_lod 绑定/版本刷新/解绑，场景计划包含源与策略原文校验。蒙皮 wo9B6T、完整头像 EQLKL8 的真实 MCP 预览/原生审批/审计/逐字节逆事务及保存后运行快照通过，源/策略过期和遗留无宿主绑定拒绝。多实例批量迁移、UI、导出与复杂图/骨骼 LOD 待续，R8 25/30。


2026-09-20 P52-01 多实例 LOD 原子刷新：新增 scene.mesh.animation_lod_batch，按语义目标一次修改再验证最终场景。1jHI47 通过同一 ChangeSet 修改策略与两个实例绑定、批量解绑、原生审批审计和策略/场景逐字节回滚；不完整刷新/重复/缺失/空目标拒绝且不写盘。跨场景自动发现迁移、UI、复杂图/骨骼 LOD 与性能待续，R8 25/30。


2026-09-20 P52-01 骨骼 LOD 派生基础：保留指定骨骼及祖先/根，将移除骨骼权重合并到最近保留祖先，删除相应轨道并重建所需蒙皮绑定。xAJPN7 的两骨骼条带降为一骨骼、8→6 权重项；两种绑定模式/非单位矩阵静止姿态检查和 1446 个变形样本通过。最大误差 2.03961，不代表可接受画质；MCP/运行派生选择/误差门限与真实画面待续，R8 25/30。


2026-09-20 P52-01 骨骼 LOD 误差门限：新增只读 animation.bone_lod.inspect，锁定源/模型/清单修订，检查全部片段和受影响蒙皮的静止姿态、端点、作者关键帧及有界采样网格；失真超限不返回派生源。dbRled 的真实 MCP 验证刚性子骨骼可裁减、完整保留零误差、第二片段/第二蒙皮不遗漏，测量途中修订变化拒绝。仍为离散 mesh-local 位置检查，运行选择、外部骨骼引用保护、两端画面与性能待续；R8 25/30。


2026-09-20 P52-01 骨骼 LOD 配置事务：新增 animation.bone_lod.preview/read 和 ChangeSet 写操作，保存误差门限、保留骨骼与源/模型/清单修订，重开时重新验证并派生，不覆盖作者源。zw50yr 通过真实 MCP 创建/修改/保存重开、过期拒绝、原生审批审计与逐字节逆事务。运行绑定、外部骨骼引用保护、两端画面及性能待续；R8 25/30。


2026-09-20 P52-01 骨骼 LOD 运行准备：版本化距离绑定在资源准备时校验配置与宿主源/网格/骨架，预建完整和裁减输入，按距离无状态采样。2x8Gxb 的 244 组近远/暂停/半速/重建与隔离检查通过，矩阵 128→64 字节；真实 WebGL k9q87Q 的 3 时刻/576 分量差为零。场景接入、Player、外部引用及最终画面/性能待续，R8 25/30。


2026-09-20 P52-01 Studio 骨骼 LOD 预览/绘制：生产预览按修订加载裁减配置并从已发布模型角点生成独立输入，加载器保留请求/预算与版本，绘制按相机距离切换独立源哈希和 GPU 缓存。AWY5dj 的两骨骼→单骨骼实际画面逐像素一致，切回/重建/原状态检查通过；7 类加载器响应回归通过。场景事务/运行传递、Player、复杂组合与性能待续，R8 25/30。


2026-09-20 P52-01 骨骼 LOD 场景与共享运行：新增 scene.mesh.bone_lod 原生审批绑定/解绑，事务校验源/配置/模型/清单；运行捕获修订和宿主关联，QuickJS 与编辑投影传递 boneLod。rNLNhM 通过真实 MCP 过期拒绝/审计/精确逆事务，以及 61 tick 与 15+46 序列化重建一致、多实例共享准备。Player 接入、复杂组合及性能待续；R8 25/30。


2026-09-20 P52-01 原生骨骼 LOD 捕获/恢复：Player 公共资源捕获校验配置、宿主和源/模型/清单修订，rNLNhM 的原生捕获与共享记录完全一致；observe、61 tick 批量/逐步及 15+46 完整状态重建一致，快照保留 boneLod。原生质量复测与实际骨骼裁减绘制尚未实现，不能视为 LOD 性能完成；R8 25/30。


2026-09-20 P52-01 原生骨骼裁减算法：新增语义骨架派生，保留根/指定骨骼祖先、按首次出现顺序合并权重、移除对应轨道并补齐绑定矩阵。Yvzjhg 六组共享/原生派生对照通过，含 rest-pose/mesh-to-joint 及非单位父骨骼 TRS；源不变、未知/重复保留 ID 拒绝。原生误差复测和绘制调用尚未接入，R8 25/30。


2026-09-20 P52-01 原生骨骼 LOD 误差门限：原生捕获现在派生骨架并按真实控制网格顶点测量全部相关蒙皮/片段，包含静止、端点、关键帧和固定步长；超限拒绝。kJ2ugE 五组接受/拒绝及最大/RMS 误差与共享端一致，rNLNhM 捕获和 Player 重建回归通过。原生距离选择/GPU 绘制及性能缓存待续；R8 25/30。


2026-09-20 P52-01 原生骨骼 LOD 绘制：Player/快照绘制按相机距离选择经质量校验的派生源，校验发布模型修订并用派生内容区分姿态缓存。AWY5dj 的原生单骨骼/完整画面逐像素一致，近远选择、重建、播放不变和过期拒绝通过；与 Studio 平均通道差 0.02945。重复准备成本、复杂组合与完整性能验收待续，R8 25/30。


2026-09-20 P52-01 原生骨骼 LOD 缓存：Renderer 持有经质量校验的派生源，命中仍检查全部文件 hash，最多 64 项/64 MiB 数据，本帧不再使用即释放。AWY5dj 的缓存失效/返回隔离/64 项限制检查通过；同一 Renderer 四帧近远切换只准备 1 次、复用 3 次，画面一致、空帧释放。文件 IO/上传、复杂组合与完整性能待续；R8 25/30。


2026-09-20 P52-01 骨骼 LOD 多实例原子刷新：新增 scene.mesh.bone_lod_batch，1–4096 个明确目标修改后统一验证最终场景。7AZl79 通过配置写入+两个实例刷新、批量解绑、原生审批审计和配置/场景精确回滚；不完整更新、重复/缺失/空目标拒绝不写盘。原时间 LOD 批量回归 1rPsG2 通过，R8 25/30。


2026-09-20 P52-01 Studio 压缩入口：动画文档新增“动画压缩与误差”，共享命令生成局部误差/连续界和关键帧/字节报告，经现有人工确认事务保存，支持持久化历史撤销重做。隔离 Electron OKKBGL 在 100%/150% 验证非法间隔禁用、待审锁定、预览/取消不写盘、8→5 帧保存、组件重开历史、精确逆事务及无削减时不建提案；截图已检查，TypeScript/定向 Lint 通过。完整 Workbench 动画画面对照、LOD 编辑入口及 P52 性能/交付尚待验收，R8 25/30；未发布或重启活跃客户端。


2026-09-20 P52-01 Studio LOD 操作：场景 Inspector 新增时间/骨骼 LOD。时间配置可新建、编辑距离级别，与当前实例绑定一次事务保存；骨骼配置可读取误差报告并设置裁减距离、刷新或解除。SoaHej 在 100%/150% 验证预览取消不写盘、非法距离禁用、待审锁定、配置+场景创建/编辑的精确逆事务、两类解绑和重开保持播放状态，文件列表滞后仍显示已保存配置。TypeScript/定向 Lint 通过；截图 limpye 已检查。骨骼配置可视化创建、完整 Workbench 播放、复杂组合及性能交付仍待续，R8 25/30。


2026-09-20 P52-01 Studio 骨骼配置创建/编辑：场景 LOD 面板可选择显式保留骨骼，设置位置误差/采样间隔，检测全部片段与相关蒙皮后，将配置和当前场景绑定同事务保存。QqjrJ0 的 100%/150% 验证超限拒绝、条件变化重新检查、预览取消不写盘、创建/编辑精确逆事务、重开与作者源不变；活动骨骼裁减误差 2.03961 在 0.01 上限下拒绝。图像已检查，TypeScript/定向 Lint 通过。完整 Workbench 使用链路及 P52 性能/交付尚待验收，R8 25/30。


2026-09-20 P52-01 机器基线验收通过：压缩误差报告、时间/骨骼 LOD、批量采样与绘制复用均有共享/原生及事务证据。完整 Workbench 73IiSB 完成压缩撤销重做、两类 LOD 创建绑定、真实模型移动 50,881 像素、关闭项目重开及完整/裁减骨骼轮廓一致；100%/150% 布局通过。验收矩阵见 P52-ACCEPTANCE-AUDIT，证据索引 artifacts/p52-01-audit-8113k_c6/result.json。R8 26/30（87%），下一项 P52-02 可见性节流、后台任务、取消和资源释放；P52-03/04/05 及负责人验收、发布仍未完成。历史进度保留。


2026-09-20 P52-02 动画后台计算：压缩预览与骨骼 LOD 检测/预览/读取接入既有受限后台进程（最多 2 个、512 MiB 堆、默认 30 秒），主进程返回前异步核对依赖哈希。界面提供阶段提示/取消，关闭编辑器或切换项目丢弃旧结果。MPtkeC 验证四命令结果一致、事件循环响应、取消/超时/并发上限/所有者隔离/过期拒绝及关闭后重试；qkQflf 完整 Workbench 取消不写盘后重试，压缩和 LOD 保存重开画面回归通过。TypeScript/定向 Lint 通过。提案/应用阶段计算、可见性节流及完整资源生命周期仍待完成，P52-02 不勾选，R8 26/30。


2026-09-20 P52-02 后台提案/审批重算：动画资源写入与场景 LOD 组合提案复用后台预览；人工审批前的副本重算也移至后台，主进程复核提案/所选操作/项目基线和预览差异后才授予批准。j4xpBO 验证取消无持久提案/批准、拒绝竞态、过期源与非法选择拒绝、两文件原子应用/精确逆事务及 Codex 原生审批不变，临时目录释放。AXMB5X 完整 Workbench 保存、回滚、动画观察和重开通过（构建 4.789 秒、交互 28.129 秒）。TypeScript/Lint 通过；独立取消入口、提交阶段大项目扫描、可见性节流和资源生命周期仍待续，R8 26/30。


2026-09-20 P52-02 Studio 视图生命周期：场景/游戏视图与时间轴预览按实际可见性控制资源读取；隐藏时取消加载、释放渲染缓存和图片、将画布缩至 1×1，恢复时重新加载绘制。生产 Workbench GB0R8q 验证 display:none 和 visibility:hidden 两种路径的资源条目归零、恢复轮廓逐像素一致、源文件及保存的动画时钟不变；构建 4.471 秒、交互 33.160 秒。TypeScript/定向 Lint 通过。原生 Player 隐藏行为、提案阶段取消入口和大项目提交响应性尚未验收；P52-02 保持未完成，R8 26/30。


2026-09-20 P52-02 原生 Player 可见性：隐藏/最小化/零尺寸窗口停止请求和处理重绘，释放模型、纹理和骨骼 LOD 缓存，隐藏时按下一模拟 Tick 定时等待；固定步长模拟独立继续，恢复后重绘。74ed1a2d 的实际 GPU 缓存释放/重建逐像素一致；生命周期测试验证隐藏恢复不修改时钟、Tick 或快照，隐藏期间脚本生命周期与批量执行一致。增量编译 25.01 秒、GPU 检查 1.33 秒。Windows 实际最小化/恢复尚未验收，不以离屏 GPU 检查替代窗口事件验收；P52-02 未勾选，R8 26/30。


2026-09-20 P52-02 Windows 窗口验收补齐：34d19226 实际创建隔离 Player 窗口并最小化/恢复，隐藏帧数保持 2，模拟从 Tick 32 推进至 66，模型/纹理缓存为空；恢复后呈现 4 帧，最终 Tick 74 的场景、随机状态、事件和生命周期与无窗口切换的固定步长对照一致。增量编译 26.59 秒、窗口检查 1.46 秒。此前 Windows 最小化 NOT_RUN 缺口已关闭；提案阶段取消入口和大项目提交响应性仍待验收，P52-02 未勾选，R8 26/30。


2026-09-20 P52-02 动画提案 UI 取消：压缩与场景 LOD 提案使用工作区归属的请求 ID 和已有取消/并发限制，关闭编辑器取消在途任务；完成与关闭竞态中的未批准提案通过 reject 审计退役。BoHyO3 生产 Workbench 实际等到提案校验阶段再取消，确认源文件未变、无待审批孤立提案，随后重试、保存、逆事务、LOD 画面和重开均通过。隔离构建 4.456 秒、交互 34.343 秒，TypeScript/定向 Lint 通过。人工审批准备尚无独立取消入口，大项目提交响应性仍待验收；P52-02 未勾选，R8 26/30。


2026-09-20 P52-02 审批准备取消入口：压缩及场景动画确认步骤通过带请求 ID 的原有 approveAsync 接入工作区取消表，准备期间可取消，后续 apply 不再继续；若批准已完成才收到取消，界面保存返回的真实批准状态，必须再次显式确认才应用。rihFbN 生产 Workbench 在压缩审批准备阶段取消，验证源文件不变且无 approved/applied 提案，再次确认、保存、逆事务和重开通过（构建 4.452 秒、交互 34.771 秒）。TypeScript/定向 Lint 通过。已完成批准与取消晚响应竞态尚未单独自动化注入；同步项目指纹扫描和最终提交响应性仍待验收，P52-02 未勾选，R8 26/30。


2026-09-20 P52-02 项目指纹内存改进：保留原遍历顺序和哈希协议，改用单个 64 KiB 缓冲逐文件读取，不再为指纹累计全部文件 Buffer。G2M9ix 验证旧算法指纹精确一致，在额外 256 文件/16 MiB 下提案/审批/应用/回滚耗时约 5394/5180/67/5 毫秒，主线程最大延迟约 23/58/63/4 毫秒；这是单次规模测量，不是普遍响应性预算通过。g0nFKw 验证取消、拒绝竞态、过期源拒绝、原子应用、精确回滚及原生审批不变。TypeScript/定向 Lint 通过。同步校验与提交仍存在，晚到审批取消竞态仍待专门注入验证；P52-02 未勾选，R8 26/30。


2026-09-20 P52-02 晚审批响应取消竞态：8R3cnG 使用真实事务服务先完成批准，再仅延迟向生产 React hook 交付响应；期间取消后源文件不变，界面保留真实 approved 状态，再次明确确认可应用且无需重复批准，撤销重做/重开通过。100% 与 150% 各通过（18.689/5.809 秒），TypeScript/定向 Lint 通过。此证据验证响应交付竞态，不替代既有生产 IPC 取消测试 rihFbN。首次 MTP7Qe 因误用缺少 compression.animation.json 的夹具失败，保留记录；修正输入为 V3FgEA 后通过。晚到批准取消缺口关闭；同步提交响应性与 P52-02 整体验收仍待收口，R8 26/30。


2026-09-20 P52-02 审查发现并修复绑定后台覆盖缺口：自动权重、笔刷预览、权重编辑预览、镜像配对加入既有后台白名单；权重编辑器和镜像面板使用后台查询与取消入口，权重提案复用可取消生成。ONVbyX 验证八个查询（原四项加权重四项）后台/同步结果一致，以及事件循环响应、取消/超时/并发限制/工作区隔离/过期拒绝/资源回收。TypeScript/定向 Lint 通过；新权重界面入口的真实交互验收尚待完成，不能由后台测试替代。P52-02 未勾选，R8 26/30。


2026-09-20 P52-02 权重取消生产界面验收：m15DYz 的真实 Workbench 打开蒙皮权重绘制，启动自动权重后取消，源文件未变且无确认提案；重新计算生成有效提案，再取消提案仍不写盘。原压缩取消/审批取消/保存逆事务、LOD 实际运动、可见性恢复和项目重开回归通过。隔离构建 18.989 秒、交互 41.399 秒，定向 Lint 通过。证据 lod-workbench.json 中 weightCancelRetryNoWrite=true；使用生产 IPC 和取消表，没有用 stub 代替。权重独立绘制视图的隐藏资源生命周期仍需核对，P52-02 未勾选，R8 26/30。


2026-09-20 P52-02 权重视图隐藏生命周期：AnimationWeightEditor 复用可见性观察，隐藏时销毁 ModelPreviewRenderer 的 GPU 缓冲/纹理/程序并缩小画布，恢复时从现有网格与编辑状态重建，不重新挂载权重表单。r3PBeC 生产 Workbench 验证实际隐藏后画布 1×1、恢复像素完全一致及源文件不变；权重取消重试、压缩审批/逆事务、LOD 运动与项目重开回归通过（构建 5.848 秒、交互 45.780 秒）。TypeScript/定向 Lint 通过；GPU 显存峰值和未提交笔触跨隐藏的单独交互断言未包含于此测试。P52-02 整体验收待收口，R8 26/30。


2026-09-20 P52-02 骨架绑定后台覆盖：animation.skeleton.edit_preview 纳入既有后台查询，骨架编辑器使用可取消预览与提案。删除仍运行 scanAnimationReferences，将已扫描文档纳入回执哈希检查；提案/审批重新计算仍保留，预览不直接授权写入。rVJVN1 验证骨架重绑和删除未引用骨架的后台/同步结果一致，新增外部语义引用后删除拒绝，既有取消、并发、超时、过期/归属及资源回收检查通过。TypeScript/定向 Lint 通过。骨架界面实际取消交互与更多动画预览后台覆盖仍待核对，P52-02 未勾选，R8 26/30。


2026-09-20 P52-02 骨架取消生产界面验收：qMJSub 实际打开骨架编辑、选择 skin:chain 重绑，计算中取消后源文件不变且无确认提案，重新预览成功后取消提案仍不写盘；权重/压缩取消、审批、可见性恢复、LOD 和重开回归通过（构建 5.114 秒、交互 43.910 秒）。另将独立 animation.skeleton.references 查询及界面入口接入后台，qUmf5G 验证引用扫描与同步结果一致及既有取消/过期/并发/回收检查；此查询新增入口未由前述隔离构建覆盖，不能合并声称界面验收。TypeScript/定向 Lint 通过。P52-02 整体后台覆盖审查仍未结束，R8 26/30。


2026-09-20 P52-02 重定向后台覆盖：动作/表情 retarget.preview 与 retarget.sample 四命令接入既有有界查询；两个资源编辑器使用后台预览和可取消提案。nr9FtG 验证四命令与同步实现逐字段一致及预取消拒绝；js0RDH 表情配置编辑在 100%/150% 完成读取、预览取消、保存、重开及逆事务回归（15.486/14.046 秒）。TypeScript/定向 Lint 通过。组件桥接回归不能替代生产 IPC 的新取消按钮验收，动作配置编辑器交互尚未在本次覆盖；剩余预览后台覆盖继续审查，P52-02 未勾选，R8 26/30。


2026-09-20 P52-02 MCP 后台路径修复：已列入后台白名单的动画查询及 animation.import.inspect 从 MCP 改调 executeAsync，接入现有请求 AbortController、notifications/cancelled 和 progressToken；动画阶段不伪报固定总步数。后台传输保留 AnimationSourceError 全部字段诊断，避免变成模型预览通用错误。e8SvHk 使用真实 stdio 验证进度、计算中取消、取消期间 ping、无晚回复、重试与同步结果一致、源文件不变及非法参数保留动画错误码/字段详情（6.957 秒）。TypeScript/定向 Lint 通过。MCP 普通查询在独立进程，此修复确保其自身事件循环可处理取消，不宣称原路径必然阻塞 Electron；原生 apply 授权入口不变。P52-02 仍待整体覆盖审查，R8 26/30。


2026-09-20 P52-02 关键帧/裁剪后台闭环：源预览、关键帧预览、片段裁剪加入共享后台白名单，关键帧编辑器接通可取消查询和提案。GjXKI7 验证后台/同步结果一致及取消/过期/回收；wosvry 生产 Workbench 对关键帧修改和裁剪分别执行计算中取消、重试、提案取消，源文件不变，骨架/权重/压缩/LOD 与重开回归通过（构建 5.083 秒、交互 46.252 秒）。TypeScript 通过，Lint 发现并修复 Hook 在提前返回之后的问题；修复仅前移 Hook，随后 Lint 通过，Workbench 证据来自此前隔离构建。其余动画预览覆盖仍待审查，P52-02 未勾选，R8 26/30。


2026-09-20 P52-02 后台预览覆盖批次：共享 ANIMATION_READ_COMMANDS 中 21 个 preview 命令均进入后台路由（覆盖清单 artifacts/p52-preview-coverage/coverage.json，仅证明路由，不含独立导入命令）。状态机、分层、约束、变形编辑器接入后台预览/提案与取消入口。真实 MCP 状态机 VOjX2J、分层 R6bfOP 的编辑/拒绝/应用/回滚通过；普通变形编辑 Cb1yvk 在 100%/150% 各通过 42.817/41.516 秒。GHq0bg 增补事件/挂点预览后台与同步一致，并通过既有取消、过期、并发、归属与回收检查；TypeScript/定向 Lint 通过。测试曾因错误夹具和不合规事件 ID 失败，修正后重跑通过。组件桥接不等于生产 IPC 取消验收，约束/迁移等新增路由仍需核对行为覆盖；P52-02 保持未完成，R8 26/30。后续合并验证批次，复用无相关改动的既有证据。


2026-09-20 P52-02 重导入后台缺口修复：animation.import.preview_reimport 经 executeAsync 与真实 MCP 使用既有有界后台进程、进度和取消流程。重建快照、当前动画/模型/变形、清单、输入图片及引用扫描文档的读取形成回执；相同依赖读取期间变更拒绝，父进程异步复核后才交付。F3kSbQ 验证后台/同步/MCP 结果一致、事件循环继续、预取消/计算中取消、零写入，并逐个修改所有已读取依赖验证旧回执拒绝。沿用 263 文件/264 MiB 回执预算，超限明确拒绝；扫描完成后新增路径仍由提案/审批重新校验，不宣称目录快照原子性。本批真实 MCP 约束 0IVtpU、变形迁移 ydXSUx、LOD 9x2JN1 的语义与应用/逆事务通过；原导入后台/提案/取消临时目录回归 U90X4d 通过。TypeScript/定向 Lint 通过。未增加重导入 UI、发布或重启客户端；P52-02 整体验收尚未勾选，R8 26/30。


2026-09-20 P52-02 机器验收通过：可见性节流、有界后台任务、取消/过期丢弃与资源释放四项证据完成核对，索引 artifacts/p52-02-acceptance-e31208f0/result.json。最后补齐所有动画场景绑定/控制提案的后台路由；yeo0DH 实际变形解绑验证后台提案/审批、取消不持久化/不授权、同步提案一致与精确回滚（约 5 秒）。已有生产 Workbench、原生实际最小化恢复、MCP 取消与重导入依赖证据按行为复用；不是逐控件穷举或通用延迟/显存预算证明。TypeScript/定向 Lint 通过。R8 27/30（90%），下一项 P52-03 依赖闭包、迁移、导出限制与干净环境重建；P52-04/05、负责人验收及发布仍未完成。下方历史计数保留。


2026-09-20 P52-03 依赖交付增量：发现 StudioGameBuildService 仅复制发布网格，未包含动画源/模型源/导入快照/图与变形等运行依赖。新增 animationDeliveryClosure，复用实际动画资源准入与回执、事件/根运动/挂点/LOD 校验收集有界文件闭包；构建纳入动画间接引用的资源记录，校验复制前后哈希，保留过滤后的运行资产清单。新增 ANIMATION-EXPORT-COMPATIBILITY.json，区分原始清单 guard 与过滤后交付清单哈希，并明确发布 GLB 为静态网格、不等于完整外部动画导出。RObaCP 两个通用骨骼/表情夹具在仅复制依赖文件的干净目录中重建逐字段一致，损坏动画源被拒绝（约 1.2 秒）；TypeScript/定向 Lint 通过。尚未运行完整打包、独立运行、更多图/重定向组合、迁移验收；不能据此勾选 P52-03。R8 27/30，未发布或重启客户端。


2026-09-20 P52-03 扩展交付证据：VGwYQx 对骨骼状态机、分层、动作/表情重定向、IK、节点分层和节点状态机六类输入验证仅依赖目录重建、过滤资产清单后重建及损坏源拒绝。节点运动夹具的磁盘场景保留旧哈希，首次拒绝记录保留；改用该夹具已验证的运行快照绑定，不覆盖原场景。o7x2NU 通过正常预览/提案/原生授权将 1.0 rest-pose 源迁移至 1.1，干净目录重建、121 时刻采样一致及原字节回滚；旧版本发现测试补入 1.3 并验证禁止降级后通过。zKT8a0 使用隔离测试项目实际构建 development 包（约 7 秒），包内动画依赖可重建，导出报告每个交付文件的大小/哈希准确。此测试包服务 R8 交付验收，没有发布、安装或重启用户客户端；独立程序实际启动与负责人验收 NOT_RUN。TypeScript/定向 Lint 通过，P52-03 尚待原生包验证；R8 27/30。


2026-09-20 P52-03 机器验收通过：依赖闭包/过滤清单、显式迁移及回滚、导出限制报告、干净重建和解压后独立启动证据完成核对，索引 artifacts/p52-03-acceptance-7f14b660/result.json。首次 zKT8a0 包使用 9 月 15 日旧 Player，启动拒绝当前动画协议，失败记录保留；定向增量 cargo build -p ai-game-player --bin ai-game-player 用时 58.18 秒后，9EZeMh 启动通过但无相机/照明截图不合格。隔离夹具补取景和灯光生成 bePZNy：18 文件校验，启动脚本 completed、externalDependencies 为空，真实 wgpu 窗口 5 帧/48 Tick，截图已检查可清晰看到技术变形三角形。TypeScript/定向 Lint 通过；开发测试包未发布、安装或替换用户 Studio。此证据不证明连续动画观感、完整角色质量、性能或负责人验收；P52-04/05 仍未完成。R8 28/30（93%），下一项固定硬件与规模 CPU/GPU/内存测量。


2026-09-20 P52-04 CPU 基线与性能修正：固定本机 i7-12700H/20 逻辑核/约 32 GiB、Node v24.11.1、原创双骨骼四轨道源，1/32/256 实例、同相位/分散相位、20 帧预热与 3×120 Tick，记录 P50/P95/最大采样耗时、进程 CPU 时间与观察到的 RSS/堆。Sl6VIq 首测发现 structuredClone 开销使批量慢于单实例；改为固定姿态结构复制后 eDPGl0 的 256 同相位批量 P95 2.545→0.124 ms，分散相位 4.675→2.132 ms（后者单实例约 1.825 ms，仍有分组开销）。Ln5RuZ 缓存修订、同相位复用、输出修改隔离及容量回退通过；TypeScript/定向 Lint 通过。首版基准错误比较了批量附带 instanceId 与无 instanceId 的单实例返回，统一返回结构后测量，未更改产品协议。数据仅 CPU 局部姿态采样，进程内存包括 V8 缓存/测量开销，不代表 GPU、整帧、独立实例占用或显存峰值，也不承诺帧率。P52-04 尚未勾选，R8 28/30。

2026-09-20 P52-04 原生性能增量：c7556808 在 RTX 3060 Laptop/Vulkan/592.00 上测量生产蒙皮 GPU dispatch，1024/16384/65536 顶点 P95 为 0.01024/0.024576/0.058368 ms，每规模 200 次首尾顶点解析校验通过；不含上传、包围盒、绘制或显存峰值。修复每实例每帧重建蒙皮管线，Renderer 复用并随展示资源释放，1a156d4f 释放/重建像素回归通过。包围盒回读改为最多 32 实例集中等待；60efd705 验证 35 实例跨批次与串行像素完全一致、重建一致、非法实例拒绝（2.29 秒）。独立开发 Player 固定 Tick 60、1920×1080、60 帧测试 d1a018ee：1/32 实例 host redraw P95 5.6975/151.2982 ms，此前 2f91bfdd 为 6.1085/188.1251 ms。256 实例仍在原 30 秒边界超时，只完成 18 帧（此前 14），失败日志及 CPU/内存观察保留。32 实例实际技术三角形画面已检查，不能代表复杂角色；窗口实际 GPU 尚未确认，不与指定独显微基准直接比较。后续定位重复资源读取、解码、上传成本。定向 Rust 编译与回归通过；首次测试编译缺少常量作用域限定，修正后通过。P52-04/05 未勾选，R8 28/30（93%），未发布或重启用户 Studio。

2026-09-20 P52-04 测量验收通过：索引 artifacts/p52-04-acceptance/result.json，固定本机 CPU、独立 GPU 蒙皮时间戳、原生窗口 CPU/内存/共享 GPU 内存及实际运动图片均有证据。帧内读取复用最多 1024 文件/64 MiB，绘制前以原路径检查重读比较、帧后释放；文件变更拒绝/限制/工作区隔离/容量回退测试及 35 实例缓存开关像素一致通过。完整 release profile 测量 b77043f3（Intel Iris Xe/Vulkan、1920×1080、固定 Tick 60、60 帧/10 预热）：1/32/256 实例 P95 5.3036/14.541/113.7516 ms，均在原超时边界完成。GPU 微基准 c7556808 单独使用 RTX 3060，不混作同一显卡数据；256 实例不满足 60 FPS，保留性能缺口。修正首次 GPU 计数器初始化阻塞采样，测量前预热并记录进程总 CPU 时间。开发配置已对 Player/脚本宿主/serde_json 优化，不能简称全未优化；完整优化构建耗时 94 秒。227691d9 实际窗口 Tick 1/30/60 全形对照与图像差异通过；初次 Tick 0 被参数约束拒绝、初次近距画面裁切均未计入验收。这里验收的是明确规模的指标记录，不是复杂角色质量、通用帧率或负责人签收。R8 29/30（97%），下一项 P52-05 通用资产 MCP/Studio/独立包端到端与负责人验收；未发布或重启用户 Studio。

2026-09-20 负责人明确回复“验收通过”。已将本任务的验收结论记录到 artifacts/p52-05-handoff/result.json，P52-05 完成；P47–P52 全部 completed，R8 30/30（100%）。此前机器证据哈希复核无变化，文档、Checklist、路线图与工程看板同步收口。保留已知格式/导出及性能限制，尤其 256 技术实例未达到 60 FPS；不将负责人验收解释为发布、安装或重启授权。历史待验收记录保留其当时状态。
