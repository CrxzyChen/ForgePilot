# Animation analytic fixtures

`analytic-chain.animation.json` was authored specifically for Studio R8 on
2026-09-15. It contains only mathematical values, no downloaded or generated art,
third-party geometry, or game-project content. It may be used and modified under
the repository license.

The two bones share an identity bind pose. A semantic mesh reference and one
vertex's normalized influences exercise the source validator; this is not yet a
renderable mesh fixture. `model:analytic-triangle` is an unresolved external
resource reference and must be checked by the future resource linker.

`deformation-strip.model.json` and `deformation-strip.animation.json` are a
complete linked control-mesh test asset authored from mathematical coordinates
on the same date, under the same repository license. Six semantic vertices and
two quad faces tessellate into four triangles. Lower vertices follow the root,
middle vertices split weight equally, and upper vertices follow the offset arm.
At tick 30 the upper-left position is (0,0.8,0), joint-right is (1.1,1.1,0),
and lower-left is (0.8,0,0). The source is not a third-party character or game asset.

The draft skin protocol now includes `meshPartId`, because resource identity
alone cannot distinguish authoring vertices from different model parts. Earlier
evidence hashes identify the earlier draft; fresh reports identify current bytes.

At source tick 30 of 60: root translation is (1,0,0), arm rotation is 90 degrees
about +Z, marker scale stays (1,1,1), and marker cubic translation is (0.5,0,0).
These expectations follow linear interpolation, quaternion slerp, and Hermite
basis evaluation independently of the implementation.

`scripts/check-p47-animation.ts` derives named invalid variants by changing one
property at a time. It checks diagnostics and writes a source-hashed evidence
report plus a serialized source for reopen verification under artifacts.
