# Static mesh distance detail in Studio builds

Add `build/static-mesh-lod.json` to a project to select static meshes by their admitted resource IDs. A normal Studio desktop or Android build generates a second triangle index stream from each selected mesh. Author the model once. The runtime selects detail by camera distance and uses the existing opaque distance-band transition. The project file and original GLBs remain editable.

```json
{
  "version": "static-mesh-lod-policy/1",
  "rules": [{
    "resources": ["mesh:station-tree"],
    "farTriangleRatio": 0.45,
    "maxRelativeError": 0.018,
    "minSilhouetteOverlap": 0.975,
    "transitionMeters": [175, 220]
  }]
}
```

The example keeps original geometry through 175 metres. From 175 to 220 metres the two levels share coverage. At 220 metres the colour pass uses the reduced geometry. The ratio is a target. The relative simplification error takes priority and includes weighted normals and UVs. Millimetres or display pixels cannot be inferred from this value. Use an empty rules list to turn off cooking.

The optional `minSilhouetteOverlap` checks occupied pixels from eight directions at build time. In the example every tested view of a reduced primitive must retain at least 97.5% intersection over union. The builder retries with a smaller error allowance when narrow branches disappear, and keeps the original primitive if all candidates fail.

A rule may use `"resourcePatterns": ["mesh:*railway-beech-*-vista"]` in place of `resources`. Studio resolves the rule against admitted static GLB resource IDs each build. Matching is case-sensitive and `*` stands for zero or more characters. Multiple patterns within one rule select a union. A mesh matched by different rules causes an error identifying that mesh. A family with no current members is allowed. Family membership does not bypass the checks for animation, explicit LOD, budgets or silhouette. Pattern matches are processed in resource ID order.

This version handles indexed opaque triangle GLBs with float positions, normals and optional UV0. It retains the source texture, node transformations and material response. Explicit scene LOD pairs, bound animation files, morphs, skins, special materials and authored distance bands take precedence. A model that cannot be safely reduced keeps its source geometry. The project setting applies to packaged games. It does not modify the editor source preview.

`STATIC-MESH-LOD.json` in the desktop build records source and generated hashes, per-mesh triangle counts, achieved error and skip reasons. The desktop and Android packages carry the same small index patches under `game/render-lod/`. The rendering resource worker authenticates the result before decoding it. The original resource catalog and World save identity stay byte-for-byte identical when changing this policy. Studio can rebuild the disposable cache after cleanup. The policy, source bytes, algorithm revision and simplifier version determine cache identity. Check frame intervals and silhouettes on the target device before enabling a rule widely.
