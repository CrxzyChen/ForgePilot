# Native water materials /1, /2 and /3

Select version 3 for gravity swell on a subdivided horizontal mesh. It accepts
the same optical fields as version 2: surfaceY remains the mean reflection
plane. Geometry height and normals follow the same four crossing wave packets;
waveScale sets wavelengths in meters, waveStrength scales displacement and
waveSpeed multiplies the committed presentation clock. Use vertex spacing below
one quarter of the shortest visible swell wavelength (1.72 times waveScale) in
the playable foreground. A four-corner plane cannot resolve crests. Version 3
affects rendering only; collisions and buoyancy do not follow it.

Check installed `model.describe` and schema before using `water` in a recipe 1.1
material or shared material source. This feature runs in native Studio Run/Player.
The WebGL model editing viewport does not render its effects; use native
`model.observe` and the ordinary game window for visual review.

Required parameters (linear RGB, asset-root XZ distances in meters):

```json
{
  "pbr": {"metallic": 0, "roughness": 0.16},
  "water": {
    "version": 2,
    "surfaceY": 0,
    "refractionStrength": 0.85,
    "absorptionDistance": 7,
    "sceneReflectionStrength": 1,
    "skyTexture": {"resourceId": "example:sky"},
    "waveScale": 5,
    "waveSpeed": 1,
    "waveStrength": 0.3,
    "shoreNormal": [0, -1],
    "shoreOffset": 65,
    "foamWidth": 10,
    "foamStrength": 0.95,
    "deepColor": [0.012, 0.065, 0.085],
    "shallowColor": [0.055, 0.20, 0.17],
    "reflectionStrength": 0.9
  }
}
```

Use an opaque, nonmetal, horizontal surface. Do not combine water with Toon,
outline, emission or normal/metallic-roughness maps. `skyTexture` is an explicit
ready equirectangular PNG/JPEG image, embedded and hash-bound on publication.
A background object does not implicitly select this image. Reflection responds
to view direction and scene lighting; version 2 also reflects opaque/masked scene objects using a planar mirrored view.
Base color/tint and optional base-color texture modulate the water's body color;
the existing occlusion map modulates ambient fill. Directional and bounded point
lights use the existing native light response. These do not change the sky image.

The unit `shoreNormal` points toward open water. Positive distance is
`dot(assetRootXZ, shoreNormal) - shoreOffset`. `foamWidth` defines the shoreline
band; `foamStrength=0` disables foam. `waveSpeed=0` freezes ripple and foam motion.
Host pause freezes committed presentation time. On versions 1 and 2 waves are dynamic normals,
without displaced silhouettes, buoyancy or fluid physics. The straight authored
shoreline controls the swash band; shallow depth adds limited contact foam.
Complex coastlines may need separate authored water sections.

Version 2 requires `surfaceY` (asset-root water height, -100000..100000 meters),
`refractionStrength` and `sceneReflectionStrength` (0..1), and `absorptionDistance`
(0.1..100 meters). Refraction samples scene color/depth behind the water with
bounded distortion and depth absorption; unavailable submerged depth uses body
tint. Reflection excludes other water, blended meshes and all 2D/HUD, clips below
surface geometry, and falls back to the explicit sky image. Half-resolution
captures share prepared mesh data, not animation computation or resource uploads.
One horizontal world plane per frame is supported; noncoplanar/tilted version 2
surfaces fail explicitly. Version 1 remains sky-only and must omit the four new
fields. Verify the installed native renderer supports version 2 before authoring it.

Reuse materials across surfaces/scenes; publish through the normal ChangeSet and
resource workflow. Remove replaced static foam geometry. Strict GLB-to-imported
model conversion rejects water to avoid silently dropping semantics; edit the
original recipe/source. Review native images at several times, then ordinary
input/lifecycle and same-load performance. Animation must not decode or upload
the mesh or sky texture each Tick.
