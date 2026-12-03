# Optional Blender character authoring

`character.py` is the fixed Studio authoring adapter. It is not imported by the
game compiler, Player, or runtime. Studio supplies a validated JSON request and
launches the configured Blender executable with factory settings, auto-execution
disabled, a time limit, cancellation, and isolated user-resource directories.
The adapter never installs an extension or saves Blender preferences.

The initial recipe uses MPFB 2.0.18's human base, native `default` deform rig,
and the separately installed MakeHuman core assets. The rig already includes
eyelid, eye, mouth, and finger bones; this route does not require Rigify or a
face-unit target pack. Gender, age, height, weight, and muscle are MPFB's
normalized `[0, 1]` controls, not physical units. The preset selects an Asian
skin appropriate to the gender control, short hair, and a fitted everyday outfit.

Outputs remain in the host-created task directory:

- `source.blend`: editable modeling targets, native face/body rig, materials,
  packed images, and authored review actions.
- `character.glb`: an export duplicate with the chosen static body/face targets
  baked, hidden clothing-covered body geometry removed, embedded PBR images,
  and bone animation. Dynamic shape-key animation is rejected before export;
  it is never silently discarded.
- `recipe.json`: normalized inputs, tool versions, asset dependency hashes,
  static-target decisions, texture resizing, per-mesh four-influence reduction,
  and the declared clips.
- `report.json`: bounded machine-readable probe/generation result.

The default four clips inspect blinking, gaze, a gentle expression, and idle
breathing/head motion. Selecting **包含原地步行与跑步** in Studio's local character
panel adds editable `walk` and `run` cycles. Each uses the fitted hip, knee,
ankle and toe positions, a planted support phase, heel/toe roll and opposite
arm swing. Each recipe clip records its full stride length, cycle duration,
stance fraction and matching controller speed in metres per second. Move the
character's game entity at this speed when playing the clip at normal speed.
Only moved bones receive keyframes. The export uses
normal animation optimization and does not force sampling every bone.
The source retains MPFB's full vertex weights. The export obeys the engine's
four-influence contract; the recipe reports affected vertices and discarded
weight, so this reduction is not described as an exact deformation equivalence.
UVs, normals, and normal maps are retained while the existing project importer
prepares MikkTSpace tangents. Skin and clothing keep 2048-pixel textures; smaller
features use their declared lower resolutions to stay within review budgets.

Generation does not publish a resource or choose a candidate. Studio must run
the existing strict GLB/material/animation admission and review budgets before
registering a pending candidate. The user reviews the actual exported geometry,
materials, eyes, and motion before the ordinary single-confirmation import.
The game receives admitted project-owned files and has no Blender or MPFB
dependency after import.
