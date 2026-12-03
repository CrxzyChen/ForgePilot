# Native scene contract notes

When the installed `/10` backend explicitly admits `render:environment`, select
that builtin and attach one `native-environment/1` companion to the scene's sole
enabled directional light. Its `image` is a catalog PNG/JPEG semantic ID with a
content hash; `intensity` is [0,8], `rotationDegrees` is a Y rotation [-360,360],
and `tint` is linear RGB in `{x,y,z}` [0,1]. The declared image uses global
equirectangular UV mapping and sRGB decoding. The renderer derives diffuse
irradiance and GGX roughness reflections once per image version and shares them
with PBR meshes and water; do not bake these in gameplay scripts. Rotation,
intensity and tint do not require another convolution. Source resolution is
bounded to 16..4096 by 8..2048. This is distant single-environment IBL, not GI,
local probes or dynamic captures; an ordinary image is not an HDR panorama.
Check compiler and installed Player support, not editor registration alone.

For an installed Game SDK backend whose discovery explicitly admits
`render:camera-imaging`, manifest `game-project/10` may select that builtin and
attach one companion to a 3D camera: `{exposureEV: 0, toneMapping: "reinhard"}`.
The delivered DTO is `native-camera-imaging/1`; exposure is bounded to [-8,8].
It operates after HDR 3D scene blending and before 2D/UI. `linear` with zero EV
is the default when absent. This is manual exposure and a hue-preserving
Reinhard curve, not automatic exposure, image-based lighting, GI or HDR monitor
output. Verify compiler and installed Player support before authoring it;
editor registration or these template notes alone do not admit the capability.

These versioned examples help interpret an existing native scene. The installed
manifest and runtime discovery remain authoritative; do not upgrade a project
merely to match an example.

Native projects using manifest /3 or /4 require flat, enabled,
visible objects; explicit `game-project/5` supports object hierarchy and inherited
enabled/visible state and component enabled flags. Check the installed
native contract for supported rendering and camera transforms; do not infer
support for additional component types from authoring-tool acceptance.
Manifest /6 retains /5 object semantics and explicitly adds spatial snapshots;
this does not establish physics or 3D rendering support. Explicit /7 can select
3D transforms, spatial bounds, Camera3D, cube Mesh3D and opaque Material
tint/roughness. Check installed discovery for the selected scene and components;
resource meshes require an installed resource-catalog adapter: explicit /7 may
declare `resource_catalog` with `native-resource-catalog/1` OBJ/GLB entries,
stable mesh IDs, project-relative paths and content hashes. Bind Mesh3D by the
declared resource ID; a path or editor asset alone is not runtime admission.
This does not imply texture overrides, lights or other primitives. For newer
versions, consult their installed contract instead of
extrapolating these examples.

For an installed Game SDK 2 backend that admits `native-resource-catalog/3`,
explicit manifests /7 (3D) and /8 (mixed) can bind an opaque Material's
`texture` field to a declared PNG/JPEG image ID. The catalog's image entry has
`id`, `kind: "image"`, `projectPath`, `sourceHash` and optional `derivedHash`;
Mesh3D still binds a declared `kind: "mesh"` ID. Paths are project-relative,
while the selected SHA256 is the content version. Ordinary Player packages use
`native-player/9`, or `/10` when a scene catalog is present. Older content
envelopes do not acquire image support. This is not another game SDK.

The host owns asynchronous file reading/decode, compatible residency, stale
completion rejection and release after the last visible reference. Do not make
game scripts manage GPU caches or expose filesystem/GPU/thread handles. Replacing
content requires a new hash and validated project revision; changing a path or
mtime alone is not a valid new content identity. Check installed diagnostics for
missing/corrupt/hash/kind/path/format/capacity errors before claiming readiness.

For installed `game-project/10` / `native-player/15`, `render:particle-medium`
explicitly selects `native-particle-medium/1` on one sprite `render:burst3d`
and its static Mesh3D. Set burst lighting to `unlit`; the companion owns
`lighting: smoke` for alpha smoke/dust or `unlit` for additive fire. Its
`softDistance` is 0–10 world scene units, unaffected by emitter scale; `density`
is 0.01–4 and `scattering` is -0.5–0.6. Use scene geometry and a declared
meters-per-unit convention to calibrate particle size and intersection width;
do not assume every project uses meters. `scripts/measure-particle-scale.ts`
in the engine workspace reports committed size, duration and world velocity.
No depth copying, game-specific render branch or script-owned GPU resources
are needed. This is depth-faded lit sprites, not volume simulation or self shadows.
Changing the medium invalidates old detached emission appearances. Respect
existing bounded counts, deterministic lifetimes and cancellation behavior.

For installed `game-project/10` / `native-player/15`, `render:mesh-variants`
selects `native-mesh-variants/1`: one static Mesh3D base and distinct hash-verified
GLB `alteredMesh` / `brokenMesh` resources, with `state: base | altered | broken`.
All three versions are prepared and retained while visible; removal releases
them. Do not combine it with mesh LOD, animation or burst. Author actual holes,
bent panels and interior surfaces in editable model sources; this is not a
fracture solver and does not alter collision or damage state.

`render:water-interaction` selects `native-water-interaction/1` on one Mesh3D
owner. Write `startTick` to the next committed tick to capture world XZ, or -1
to cancel. Set `durationTicks` 1–600, `radius` .05–30 scene units, `speed` 0–20
units/second, `strength` and `foam` 0–1, `surfaceY` -10000–10000 and
`maxImpulses` 1–4. At most eight owners / 32 captured records are admitted.
Use the exact world height of the horizontal v2 water material. New records
retain their origin after the owner moves; committed tick age controls expansion
and expiry. Session pause freezes them; scripts can explicitly cancel their own
effects. Replacement/retirement discards records and cold restore never invents
old origins. These analytic normals/foam do not establish buoyancy, fluid
simulation or displaced water geometry. Keep gameplay decisions in scripts.

This image adapter does not establish Sprite2D authoring admission, audio playback,
skeletal animation or performance qualification. Selection/metadata, decoded
content, Studio/Player delivery and measured hardware scope remain separate.
