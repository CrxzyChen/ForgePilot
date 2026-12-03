## Create and revise

Read `model.describe` for the current recipe schema and command vocabulary; do not guess operation fields. Use the project's art direction, units and intended gameplay scale. If no art direction exists, make a task-appropriate choice and state it rather than imposing the Studio shell's visual style on game art.

For an absent source, preview `model.create` with `{path, expectedSourceHash: null, recipe}` through `model.preview`. For an existing source, query `model.query({path})`, then preview `model.edit` with `{path, expectedSourceHash: sourceHash, operations}`. Review the part/material changes and diagnostics. Submit the same operation through `change.propose` and the configured approval/application path. On a hash conflict, query and reconsider the diff; do not overwrite the file directly.

## Edit continuous control surfaces

`change.propose` creates a previewed proposal. For an edit the user has authorized,
inspect the returned diff and call `change.apply` with its `id` and exact
`proposalHash`, including when the proposal status is `awaitingApproval`.
That status is a ChangeSet lifecycle state, not a separate Studio permission gate.
Codex handles approval of the apply tool call under the current native permission
mode. Continue within the same task; do not ask the user to manually transfer or
apply the proposal. If the user asked only for preview, stop after previewing.
Never bypass an actual native approval request, validation, audit or rollback.
There is no public `change.authorize` tool and a Skill cannot grant authority.
Missing tools are capability gaps, not reasons to find private desktop endpoints.

For sphere parts, check the live geometry schema for optional `shading:"smooth"`.
It requires recipe 1.1 and enables smooth radial normals, including nonuniformly
scaled ellipsoids; omission or `"flat"` retains faceted lighting. Use a previewed
`part.update` with the complete sphere geometry, preserving radius, segments,
rings and stable part identity. Upgrade a 1.0 source explicitly first. This changes
normals only, not topology, UVs or silhouette: increase tessellation only when the
outline needs it. More segments or normal maps are not substitutes for selecting
the intended shading. For eyes, smooth normals do not fix protruding globes or
poor lid/socket fit; inspect those shapes in neutral-clay closeups separately.

Check the installed `model.describe` before using `controlMesh`; older Studio builds may not support it. Existing 1.0 recipes require an explicit `model.upgrade` to 1.1 in the same previewed edit batch before adding a control mesh. Preserve the editable cage; subdivision is derived geometry, not a replacement source.

After reading the model's semantic IDs, use `model.query({path, selection: {partId, kind: "vertex" | "edge" | "face", id}})` for a local element and its incident topology. Coordinates are part-local. The response includes the saved source hash and bounded neighbor lists with `total`/`truncated`; it neither changes visible UI selection nor authorizes an edit. Query the whole source if the local result is insufficient.

Use `mesh.vertices.set`, `mesh.edge.split` and `mesh.face.extrude` through the shared preview/change workflow. New vertex/edge/face IDs must be explicit and unused. Preview/edit receipts include `topology`: removed IDs invalidate references; `replacements` describes known successors, not an automatic choice. Follow chained splits to the final IDs, and re-query when lists are truncated or a successor is unknown. A retained face ID after extrusion denotes the moved cap, not its old position.

`mesh.vertices.mirror` is currently a one-shot operation with explicit source/target pairs and axis/plane; it is not a persistent symmetry modifier. A self-pair projects a seam vertex onto the mirror plane. Include the paired edit in the same batch when maintaining symmetry. Smooth shading and subdivision levels 0–3 belong to control-mesh geometry; preserve the mesh when updating these settings. For a character, reshape connected shoulder/neck/face topology rather than hiding joints with more primitives.

When advertised, `mesh.vertices.relax` takes `{partId,vertexIds,strength,iterations}`. It moves only the explicit vertex IDs toward their edge-neighbor average, simultaneously per iteration (strength >0 through 1, iterations 1–20). Mesh boundary and crease-edge endpoints stay fixed; an entirely fixed selection is rejected. IDs/topology and UV corners remain intact. This is cage reshaping, not smooth shading or extra subdivision. It can shrink volume and erase facial features: use a small local selection and inspect the same closeups afterward, undoing an unsuitable result. Preserve bilateral correspondence explicitly; selection is not inferred from a camera or screen coordinates.

Control-mesh UVs address stable face/vertex corners, not generated triangle offsets. Discover `mesh.uv.project`, `mesh.uv.transform` and `mesh.uv.pack` in the installed operation schema. Projection creates coordinates; transform edits selected face islands; packing is a deterministic shelf layout, not distortion-minimizing unwrap. Inspect a checker texture before final painting. A textured mesh without complete UVs reports `MODEL_CONTROL_MESH_UV_REQUIRED`; fix the mapping rather than hiding the error. Use neutral clay first to assess geometry independently of color.

For an existing mapped control mesh, query
`model.query({path,selection:{partId,kind:"uv-island",id:faceId}})` using a
source face as the anchor. The island follows shared-edge UV continuity, not
geometric adjacency alone. Inspect UV bounds and `faces.total/truncated`:
the response contains at most 100 face IDs. A truncated list is not the full
island; resolve its complete membership from the source before passing explicit
face IDs to `mesh.uv.transform`. Query again after topology or UV changes.
The central UV workspace uses the same commands; its image background is a
read-only alignment aid, not a material binding or a generated atlas.

## Shape with editable loft sections

When the installed schema advertises `loft`, use it for a varying closed cross-section along a curved form. It requires recipe 1.1. Each ordered section has a stable `id` and 3–64 local-XYZ points; all sections use the same ordered point IDs to define correspondence. Keep 2–128 sections. `interpolation` is `linear` or `catmull-rom`, `steps` is 1–32 samples per interval, and `caps` closes or opens the two ends. The generated control mesh is disposable, not authoring source.

Query the recipe to find section/point IDs, then preview `loft.point.set` with `{partId, sectionId, pointId, position}` through the normal edit workflow. Use `loft.section.insert` with `{partId, afterSectionId, newSectionId, fraction}` to interpolate a new section before the following section (fraction strictly between 0 and 1), or `loft.section.remove` with `{partId, sectionId}` while retaining at least two sections. Insertion changes shape; it is not shape-preserving spline knot insertion. Inspector uses these same commands. Current control-mesh selection queries are not loft-point queries.

Use whole-geometry `part.update` for settings, preserving section/point identities. Optional positive `thickness` requires `caps:false`; it generates a symmetric local-normal shell and connects boundaries. Omit the property to remove thickness. Inspector exposes the same parameter. Thickness is measured in model-local units before transforms, not guaranteed world-space wall thickness under nonuniform scale.

Optional `profileSampling:{interpolation:"catmull-rom",steps:8}` rounds the closed section between source points; longitudinal `steps` alone does not round a polygonal section. Profile steps are 1–16; capped profiles permit at most 64 sampled points. Source IDs and knots remain unchanged. Omit it for the original polygonal profile. Both interpolations can overshoot; inspect pinching and intersections. Use `loft.sections.transform` for explicit section-ID groups, part-local pivot/translation, unit quaternion rotation and positive scale.

Optional `uvMapping:{seamPointId,scale:[1,1],offset:[0,0]}` names a source profile point as the seam and derives parameter UVs across sampling changes. Caps and inner surfaces can overlap; this is not an optimized clothing atlas. Normal-offset thickness is not collision-aware and large values may self-intersect. Do not call a capped tube a finished garment.

## Sweep a profile along a path

When `model.describe` advertises `sweep`, use it for a pipe, cable, handle or
tapered trim whose cross-section follows a centerline. Prefer `loft` when the
cross-section itself needs independently shaped sections, or `controlMesh` for
local topology changes. Sweep requires recipe 1.1; explicitly upgrade older
sources before adding it. This is a static surface, not a spline animation path.

The following complete geometry is a small capped, diamond-profile bent rod in
part-local meters. It illustrates the source contract, not an art-quality preset:

```json
{
  "kind": "sweep",
  "path": [
    { "id": "node:base", "position": [0, 0, 0], "scale": [1, 1], "roll": 0 },
    { "id": "node:bend", "position": [0, 0.4, 0], "scale": [1, 1], "roll": 0 },
    {
      "id": "node:tip",
      "position": [0, 0.65, 0.3],
      "scale": [0.6, 0.6],
      "roll": 0
    }
  ],
  "profile": [
    { "id": "point:right", "position": [0.05, 0] },
    { "id": "point:top", "position": [0, 0.05] },
    { "id": "point:left", "position": [-0.05, 0] },
    { "id": "point:bottom", "position": [0, -0.05] }
  ],
  "up": [1, 0, 0],
  "interpolation": "catmull-rom",
  "steps": 4,
  "caps": true
}
```

Query the saved recipe, preserve the part/path/profile IDs, and preview
`part.update` with `patch:{geometry: ...}` containing the complete modified
sweep. Dedicated `sweep.*` edit commands do not exist. Do not address generated
station or triangle indices. New nodes/points need explicit unused semantic IDs;
keep profile winding counterclockwise with no repeated closing point or crossings.
Profile coordinates are local 2D; each node supplies positive XY taper and roll
in radians. `up` seeds the profile's first axis after projection perpendicular to
the initial tangent; it cannot be zero or parallel to that tangent. Subsequent
frames use minimal rotation. Do not assume `up` is a world-vertical lock.

Keep 2–128 nodes and 3–64 profile points. `steps` is 1–16 samples per path
interval, with `(path.length - 1) * steps + 1 <= 128`. Longitudinal samples do
not round a polygonal profile; add appropriate profile points for its silhouette.
Catmull–Rom can overshoot, scale/roll interpolate linearly, and sharp reversals or
coincident samples can fail validation. Optional `thickness` requires `caps:false`
and creates an offset shell with joined rims; it is not collision-aware. Optional
`uvMapping:{seamPointId,scale:[1,1],offset:[0,0]}` uses a profile point ID, not a
path node. End caps/inner surfaces can overlap in UV space; inspect a checker.
Closed path loops and adaptive/collision-free sweep are not implemented.

Inspector edits path nodes, taper, roll, profile coordinates and edge-midpoint
insertion/removal, sampling, thickness and UV seam/scale/offset through the same
transaction. A profile point used as the UV seam cannot be deleted until another
seam is chosen or mapping is disabled. Humans can select a sweep part and enter
the viewport's control-vertex mode to drag its path points, nudge a selected point
with the keyboard, or cancel an uncommitted gesture with Escape. These actions
use the same validated whole-geometry transaction; saving remains explicit.
Viewport path selection and Inspector node selection share a source node ID
within the active model document; they do not expose a renderer handle to AI.
For localized inspection, `model.query({path,selection:{partId,kind,id}})` accepts
`kind:"path-node"` or `"profile-point"` for sweep and `"loft-section"` for loft.
It returns the source element, ordered neighbor IDs and source hash. Path/loft
coordinates are part-local; profile coordinates are in the transported U/V
plane, not world XYZ. Profile neighbors wrap; open-path neighbors do not.
Query the full source before replacing geometry so unrelated controls are retained.
Copilot should use stable path node IDs and `part.update`, not simulated mouse
actions or private picking-edge IDs. After application,
re-query and observe at matched front/side/oblique views, checking bends, twist,
rim thickness and silhouette. Publish, bind and verify the running game separately.
