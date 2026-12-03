# P43 normal-map pipeline — work in progress

Status: internal Model Editor, Scene renderer and native Player normal-map shading
are exercised on a curved test mesh. Published GLB resource preparation now reaches
Scene through the real worker and image loader. Source authoring, material controls
and packaged runtime now have bounded evidence. Strict static GLB/glTF imports
retain normal maps; imported normal-channel editing remains incomplete. No
character completion count is advanced.

## Strict external import retention

Workflow repair: an existing normal-mapped imported material previously broke
`node.add-parametric` and `node.geometry`, because newly derived geometry lacked
tangents. The parametric fixture reproduced `Normal maps require prepared tangent
frames` before the fix. Local geometry now prepares fresh Mikk frames whenever
its bound material has a normal map, while preserving the parameter source and
semantic IDs. Box add/resize checks, typecheck, lint and Electron build pass.
`p43-normal-import-94MWdU` (source MCP) and `p43-normal-import-yLX4WL` (built MCP)
add then resize a sphere with the imported normal material, preview without
writes, apply, capture the actual Player and exactly roll back. Native screenshot
inspected; this simple shape is a workflow fixture, not accepted character art.

Imported normal edits now have backend/MCP evidence in `p43-normal-import-lIdY5r`.
`material.texture` accepts `channel:normalTexture`, using the same exact-hash owned
PNG/JPEG snapshot mechanism as other channels; replacement retains sampler and
strength, removal deletes the channel. Missing tangents are prepared on the
disposable derived clone, never the original mesh file. `material.normal-scale`
accepts finite 0–4 only with an assigned normal texture. The bounded override test
covers replacement/removal, strength preservation, missing assignment, invalid
range and degenerate UV rejection with source clone atomicity.

The rebuilt stdio MCP successfully previews the normal image + zero-strength
transaction without modifying the descriptor. Both authored/generated tangent
fixtures commit, reimport preserving the new normal settings, render exactly the
source zero-strength reference, and roll back exactly. Typecheck, affected lint,
override checks and Electron build passed. This is an executed MCP transport test,
not a live external Copilot conversation or completed imported-material UI.

`p43-normal-import-Kskqha` (`node scripts/check-p43-normal-import.ts --bundled`)
checks project-owned GLB with authored tangents and glTF with missing tangents.
Strict import retains the normal image, sampler and scale; missing frames are
generated with the shared Mikk preparation from complete UV0. Authored frames
are not regenerated. The explicit base-color-only conversion retains its old
loss reporting and is not silently substituted for strict import.

Both fixtures pass create, editable material rename, reimport retaining the
rename and normal channel, exact transaction rollback, and exported GLB reimport
with exact material/frame values. Their native front captures exactly match the
source-authoring fixture. The rebuilt import-preview Worker also reconstructs
both normal-mapped documents and supplies prepared tangents. This verifies the
worker data path, not a new full-screen editor visual journey or arbitrary
external character quality. Unsupported skinning/extensions/PBR remain unchanged.

Affected primitive/material/document, imported-geometry and import-transaction
checks passed; typecheck and Electron build passed. The normal-import test's first
bundled run used an incorrect nested return field; corrected to the actual draw
field before the passing run. No production bypass was added.

Remaining: imported normal strength/image editing UI, update
the template's prior imported-normal limitation after that workflow is verified,
patterned texture/UV and mirrored/back-face visual coverage, and real character
material/visual acceptance. Do not infer these from the simple retained-map fixture.

## Patterned normal-map direction evidence

`check-p43-normal-preview.ts --pattern` now uses an asymmetric 64×64 normal map
with different X/Y directions in four unequal regions and alternating zero/full
alpha. Unlike the original uniform map, this exercises spatial sampling. Fixed
camera/light quadrant ordering asserts the expected U/V shading direction, so
agreement between consumers alone cannot hide a common flipped-image result.
`p43-normal-preview-xBauYK` passes direction ordering, unchanged silhouette,
zero/removal exactness, authored tangent preservation and rotated authored-frame
sensitivity. Same-pattern original evidence `p43-normal-preview-eWhOFj` feeds
native `p43-normal-native-uF4nLj` and built resource Worker/Scene
`p43-normal-resource-5iE0iR`: all five compared cases have interior RGB mean error
below 0.056/255 and no sampled channel error above 3. Native image inspected;
the four asymmetric lighting regions are visible, with no alpha-cutout holes.
Typecheck and affected lint passed. No production code changed for this check.
This covers a synthetic curved surface, not final hair/face/clothing maps,
arbitrary mip/anisotropy behavior, cast shadows or full PBR.

## Material controls and authoring guidance

Imported-material UI evidence: `p36-model-document-ui-znCikE` exercises the real
built Studio with `AIGAME_STUDIO_P43_IMPORT_NORMAL_ONLY=1` and the isolated
`artifacts/p43-normal-import-lIdY5r/project` via the bounded alpha UI runner
(`--toon`). Normal texture uses the existing snapshot selector; normal strength
uses the same ImportedModelEditForm transaction as other controls. The journey
rejects 4.1, previews zero without writes, confirms then exactly undoes it,
removes the map, verifies disabled strength, and exactly undoes removal. Computed
styles and visibility pass at 960px / 100% and 150%; screenshots were inspected.
Rubric 8/10 (1/2/2/2/1): retained narrow-center/high-zoom shell crowding is not
claimed fixed; no global visual redesign. UI contract, typecheck, affected lint
and Electron build passed. This does not establish final character quality.

Both template Skills (`author-static-model`, `edit-imported-model`) now describe
strict import retention and normal texture/strength commands rather than the
old unsupported-import statement. Both skill validators pass. Existing private
project Skills were not overwritten.

`p36-model-document-ui-oLKoLA` exercises the built Studio on the isolated normal
authoring project: the existing sphere preview reaches ready with automatic Mikk
tangents, strength zero changes 6,120 pixels, 4 is accepted and 4.1 is rejected
without writing. Removing the texture disables strength; selecting it again
restores the saved source and preview pixels exactly. Controls retain the current
model-property grammar; computed styles, visibility and document overflow pass
at 960px window width with 100% and 150% zoom. Screenshots reviewed at both scales.
Rubric 8/10 (hierarchy 1, surfaces 2, typography 2, states 2, finish 1): the narrow
center and horizontal toolbar scrolling remain existing shell limitations, not
claimed resolved. No global theme values changed.

Typecheck, affected-file lint, Studio UI contract and Electron build passed.
Reproduce with `AIGAME_STUDIO_P43_NORMAL_ONLY=1` and
`node scripts/check-p43-alpha-ui.ts artifacts/p43-normal-authoring-XJ8fqT/projects/normal --toon`.
The template author-static-model Skill documents linear normal data, strength,
UV0 requirements, automatic preparation, geometry-vs-shading limits and the still
unsupported editable-import path; its skill validator passed. Private character
project instructions were not overwritten. This is not final character acceptance.

## Source authoring integration

Publication/package evidence: `p43-normal-package-bMSNYv` uses normal project
commands to publish/bind the authored model, creates a camera/light scene and
builds a release game. `normal-enabled.zip` is retained with its verified SHA-256.
Fresh extraction into a path with spaces runs successfully and produces exactly
the original frame. Editing shared normal strength to zero makes the published
resource stale; rebuilding changes 188,356 pixels in the actual game. This is a
same-host test, not independent clean-machine validation or character acceptance.
The extracted screenshot was inspected.

This test exposed and fixed immediately-stale normal publications: the resource
service had duplicated the old adapter tuple. Build and staleness now share
`modelAdapterTuple`, using resolved shared materials to include Mikk preparation.
The fix does not relax stale-image/material/adapter checks. Typecheck, affected
lint and existing shared-material foundation checks pass.

`normalTexture: {resourceId, scale?}` is now accepted in shared material source
and recipe 1.1 (not recipe 1.0). Scale defaults to 1 and is bounded 0–4. Normal
images participate in project dependency validation/loading/export but are excluded
from the color-only UI/upload enumeration. Existing Material Editor selectors
therefore do not gain a mislabeled control; dedicated normal controls remain pending.

`p43-normal-authoring-XJ8fqT` exercises actual project material/model commands,
shared-source resolution, automatic Mikk preparation, standard GLB normalTexture
and TANGENT output, native observation, ModelPreviewRenderer, strength edits via
ChangeSet and exact rollback. The model source remains unchanged. Invalid scales
and legacy recipe versions reject. This is a test plane, not a character or final
publication/package scenario. Native/editor internal comparison passes.

The browser model-preview worker now also prepares missing tangent data outside
the UI thread. `p43-normal-preview-worker-jbqwZO` loads the actual built worker
and verifies its shared-material geometry exactly matches the Node artifact builder.
Typecheck, lint, shared material foundation and Studio build pass. Model tool
guidance now describes linear normal maps, UV0, scale, generated tangents and
degenerate-UV rejection. Skills and human normal-map controls still need updating.

Earlier notes below describe previous integration states and are superseded by
this section where they say normalTexture is rejected by source parsers.

## Published-resource integration

Build preparation: `model-normal-preparation.ts` expands disposable corners only
for normal-mapped meshes lacking tangents; existing authored frames are validated
and preserved, including intentionally rotated frames. Source input and semantic
part IDs are unchanged. Invalid UV charts reject and cancellation is checked.
`check-p43-normal-preparation.ts artifacts/p43-normal-preview-EmuVdT` passes
generation/preservation, repeatability, source immutability and negative cases.
The artifact builder is wired to invoke it for normal-mapped derived slots and
include the adapter version in its build tuple. The recipe parser still rejects
normalTexture, so ordinary source authoring cannot reach this path yet. Typecheck,
affected lint and Studio build pass; no user-facing completion is claimed.

Studio production build also passes. Running the resource test with `--bundled`
uses `dist/electron/import-preview-worker/worker.js`; evidence
`p43-normal-resource-WoAqOQ` matches the source-worker comparisons below and
rejects stale hashes. This verifies the built worker, not an installed release.

`artifacts/p43-normal-resource-lhtxsf/result.json` covers disk GLB + manifest hash
-> child-process resource worker -> material inspection and stable derived bindings
-> real browser image hash verification/decoding -> Scene renderer. Five captured
cases match native interiors within mean 0.058 byte levels. Stale expected hashes
are rejected. This replaces the earlier in-memory-only Scene evidence for those
cases, but does not validate material authoring, reimport editing or packaging.

The published-resource path explicitly enables normal maps and prepared tangent
preservation. Existing authoring import defaults and explicit base-color-loss
policy are unchanged. Missing frames/UV0, invalid normal strength and unsupported
UV sets reject instead of displaying a silently simplified material. Derived node
transforms preserve orthogonality and handedness. Material and geometry identity
fingerprints include normal bindings and tangents when present.

Affected material, primitive, whole-document, imported-geometry and resource-worker
checks pass, along with typecheck and lint. The resource-worker regression retains
read-only, event-loop responsiveness, stale/path rejection, cancellation and
missing/empty resource recovery. Browser test pages load as local files so the
real cryptographic image check runs; no hash verification is disabled.

## Scene renderer evidence

`artifacts/p43-normal-scene-Tq5YiG/result.json` tests the actual Scene WebGL
renderer with prepared in-memory resource data: base, zero, directional, mirrored
UV, neutral and rotated authored tangents. Every compared interior channel matches
ModelPreviewRenderer exactly; base/zero whole frames are equal. This fixture uses
a supplied decoded ImageBitmap, not project resource-worker loading or import.
The renderer now allocates separate linear normal-map textures and tangent buffers,
resets normal state for nonmapped objects, and disposes both allocations. Normal
strength is bounded and missing image/sampler/tangent data rejects upload.

The shared tangent-buffer validator is used by both WebGL consumers. Resource
admission accounts for tangent payload/buffers and extra linear texture allocations;
the resource-loader check covers these estimates and missing normal image metadata.
An old test's expected 32-byte stride was corrected to the existing 44-byte outline
stride, then extended to 60 bytes when tangents are present. Resource lifecycle,
typecheck and affected lint pass. Public recipe parsing still rejects this channel;
the derived geometry type alone has been extended for renderer integration.

## Native consumer evidence

Native GLB decoding now accepts normalTexture UV0 with finite scale 0–4 and
requires prepared authored tangents. It preserves sampler settings and transforms
directions/handedness under node reflection and nonuniform scale. Texture uploads
use linear RGBA8 and data mips; base/emissive retain sRGB. GPU instance and vertex
layouts carry normal strength and tangent frames, with a separate texture binding.
Missing prepared tangents are rejected rather than silently approximated. Automatic
shared Mikk preparation before publication is still required by the authoring path.

`node scripts/check-p43-normal-native.ts artifacts/p43-normal-preview-EmuVdT`
passes in `artifacts/p43-normal-native-GVrXvA/result.json`. Real native observation
versus ModelPreviewRenderer covers base, zero, directional, neutral and rotated
authored frames. Internal-region mean errors are 0.0263, 0.0263, 0.0579, 0.0474,
0.0316 byte levels; no compared channel differs by more than 3. Native base and
zero frames are exactly equal. Native screenshot inspected. Background/edges are
not compared; this is not a character, Scene or packaged-game acceptance claim.

Native GLB tests cover missing tangents, nonorthogonal frames, invalid UV set and
scale, and reflected nonuniform transforms. Ten GLB and three texture-upload
tests pass. Native build passes; affected TypeScript checks pass. Existing emission
GPU regression `p44-emission-texture-oMrTrH` preserves native 37530/37530 and
editor 37800/37800 red/green counts with exact rollback. Previous notes below are
historical; no whole-R6 regression was performed.

## Internal preview evidence

Authored GLB frames: `artifacts/p43-normal-preview-EmuVdT/result.json` adds a
real GLB container/binary -> whole glTF document decoder -> ModelPreviewRenderer
check. Internal `preserveTangents` keeps the supplied float32 direction and sign
without regeneration, requires authored normals/UV0, and rejects nonorthogonal
frames or contradictory drop/preserve policies. Legacy strict and explicit-loss
import policies are unchanged. Unit checks cover both handedness signs and
missing attributes. The unchanged decoded GLB renders exactly like its source;
an intentionally vertical authored frame changes 68,595 pixels without changing
the silhouette, proving the decoded frame is consumed. Screenshot inspected.
Typecheck and affected lint pass. Public import planning does not opt into this
path yet; normal-map material decoding/export, reimport and Player remain pending.

`artifacts/p43-normal-preview-rjRKxS/result.json` and `lifecycle.json` exercise
the actual ModelPreviewRenderer in hidden Electron. Prepared per-corner Mikk
tangents are supplied as derived mesh data, not generated synchronously in the
UI thread. Normal images use linear allocations separate from color images;
the shader scales XY, normalizes and transforms the tangent frame.

Directional normal mapping changes 69,604 pixels; mirrored UV changes 76,426.
Neutral-map mean error is 0.297 byte levels. Strength zero and removal of a
normal map restore the baseline exactly. Mirrored model transforms preserve
the silhouette after correcting face winding together with tangent handedness.
Missing tangents, missing images and invalid deformation each reject without
changing the previous valid image; an unchanged deformation refresh is exact.
The directional screenshot was inspected. These fixtures do not prove authored
character appearance, rotated-chart rendering, backface parity or three-consumer
equivalence. Public material selectors remain unavailable for this channel.

Affected existing-emission check `p44-emission-texture-uxDVeE` retains native
red/green counts 37530/37530 and editor 37800/37800 with exact rollback.

## Verified foundation

Shared WebGL upload: `model-texture-upload.ts` now owns validated sampling,
explicit sRGB/RGBA8 allocation, no implicit premultiplication/color conversion,
mip generation and cleanup on failure for both Model Editor and Scene. Existing
callers continue to request sRGB; no normal-map binding is advertised. Actual GPU
evidence `p43-texture-space-mfTgqc` samples the same bytes as color/data, including
LOD 1: sRGB `[55,55,255,128]` / `[27,55,255,128]`, linear
`[128,128,255,128]` / `[64,128,255,128]`. Invalid sampler is rejected.

Affected existing-color regression `p44-emission-texture-D1Wrc1` matches prior
native red/green counts 37530/37530 and Model Editor 37800/37800, with alpha
ignored and exact rollback. Actual Scene `p36-model-document-ui-kGVXHN` matches
36720/37260. Scene screenshot inspected. Native and Studio builds, typecheck
and affected lint pass. These results preserve the old color path and validate
the new uploader's data sampling; they do not prove normal-map shading.

Bundling extension: `scripts/mikktspace-bundle-plugin.mjs` adapts only the pinned
package's Node loader, embedding its original WASM bytes and using TextDecoder
from the host. Version/loader-shape assertions fail on upstream changes; no
runtime fetch or filesystem lookup is needed. Studio's Node builds, renderer
and renderer-worker configurations use this plugin. Real hidden Electron evidence
`artifacts/p43-tangent-bundle-dnPycb/result.json` proves flat/mirrored/rotated chart
results match unbundled Node exactly in both renderer and an actual Web Worker.
Studio build, typecheck and affected lint pass. The production material path
still does not call this adapter; this is not normal-map rendering evidence.

Native upload groundwork now keys cached allocations by sampler/image plus
sRGB/data role, selects Rgba8UnormSrgb or Rgba8Unorm and filters mip levels using
the corresponding transfer function. Existing base/emissive consumers continue
to request sRGB. `cargo test -p ai-game-player static_mesh_gpu::tests --offline`
passes 3 cases: unchanged sampler/old color mip behavior, odd-size coverage,
linear data midpoint 128 versus sRGB midpoint 188, and alpha always linear.
No normal-map consumer requests the linear path yet; real GPU cross-consumer
data-map captures remain required.

`studio/model/model-tangent-frame.ts` wraps pinned `mikktspace@1.1.1`, MIT license
preserved in THIRD-PARTY-NOTICES.md. It expands indexed geometry into disposable
corners, leaving authoring topology/IDs untouched. Inputs are bounded to 100,000
triangles, finite matching POSITION/NORMAL/UV0 arrays and unit normals. Degenerate
position/UV triangles are rejected after Float32 conversion. It validates generated
unit/orthogonal tangents and handedness. Cancellation is checked before and after
the synchronous WASM call, not during it; worker termination remains necessary
for hard cancellation of that call.

The glTF convention conversion follows the pinned package's documented sign flip.
glTF defines `B = cross(N,T.xyz) * T.w`, and normal texture RGB is linear data,
not sRGB. See [Khronos specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#meshes)
and [upstream adapter documentation](https://github.com/donmccurdy/mikktspace-wasm).

`node scripts/check-p43-tangents.ts` passes flat, mirrored and rotated UV charts,
distinct corner handedness, repeatability, invalid inputs, cancellation and
source immutability. Typecheck and affected lint pass. This is arithmetic evidence,
not a GPU normal-map visual test or blanket compatibility with baked maps.

Adding the dependency exposed a missing top-level `@emnapi/runtime` peer in the
existing WASM build-tool dependency graph. Pinned dev dependency 1.10.0 resolves
the graph; `npm run check:install:lock` passes with no existing node_modules in
`artifacts/install-lock-FmRWlM`, including the missing-required-dependency negative
case. That check is an offline dry run, not a full clean installation.

## Next vertical acceptance (not complete)

1. Separate color texture and data texture identity/upload/mipmap handling;
   the same image used in two roles must not share an incompatible sRGB GPU view.
2. Add source/schema/shared material normalTexture + normal strength, UV0 and
   dependency validation, imported authored tangent preservation, and GLB fields.
3. Integrate one preparation implementation into worker/bundled paths without
   runtime external downloads; preserve dependency notices and derived build keys.
4. Match tangent-frame transformation, mirrored transforms and double-sided
   handling in Model Editor, Scene and native Player. Sample normal maps linearly;
   scale XY then normalize; do not alter geometry or silhouette.
5. Real material controls and MCP transactions must use the same source commands,
   including preview, save, rollback and stale dependency rejection.
6. Observe neutral, directional, mirrored-UV and rotated-UV normal maps on a
   curved surface, comparing all three consumers. Include authored-tangent GLB,
   reimport, publish, fresh ZIP extraction and visible strength-zero equivalence.

Do not expose a working normal-map selector until the consumer paths actually
render it. Do not mark the character's material stage complete using these fixtures.
