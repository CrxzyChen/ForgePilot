# Opaque static mesh distance bands

A published static GLB can contain multiple representations of a prop or a ground cover. Give each representation its own glTF primitive and material. Place the geometry for all levels in the same coordinate system. Studio imports the GLB through the existing model resource path.

Each selected material can declare `extras.forgepilotDistanceBand`. Distances are world metres from the active camera. The following example describes a middle level.

```json
{
  "version": 1,
  "enter": [8, 16],
  "exit": [24, 35],
  "surface": "model"
}
```

Use `null` for the first level's entry or the last level's exit. Set the outgoing level's exit equal to the incoming level's entry. Between those distances the main opaque pass partitions pixel coverage using complementary ordered thresholds. Choose near and middle meshes with aligned silhouettes. A final exit can uncover an independently textured ground surface. The ordinary model contract keeps its previous behavior when the declaration is absent. Existing two-model component selection still has its own contract. Use one selector for a given mesh.

The main draw selector rejects bands fully outside the camera range using transformed conservative bounds. The mobile forward pass computes weights at vertices and interpolates them across triangles. The desktop main mesh pass evaluates the weights per fragment. This contract covers opaque static materials without outlines, water or custom material graphs. Camera-dependent shadows, reflections, skinned meshes and independent performance qualification are outside this acceptance.

## Triangulated ground

A material with `surface` set to `triangulated-grid/1` uses its embedded, lossless base-color PNG as a linear RGBA8 data texture. Leave its texture binding in place when applying material overrides. The surface is colored by the material and vertex shader. The renderer adds the sampled elevation to the model's world-space Y and measures band distance horizontally. Set the ground-cover instance's Y origin to zero at the ground reference plane. A root placed just below the reference plane stays below the sampled triangles.

Store little-endian 32-bit words in row-major texel order. Word 0 holds two unsigned 16-bit horizontal origin coordinates biased by 32768. Word 1 holds the two horizontal spans in metres. Word 2 holds the X and Z knot counts. Word 3 holds format revision 1. The next two tables contain one word per integer metre along X and Z respectively. Bits 0–15 hold the cell index, bits 16–23 the offset within the cell, and bits 24–31 the width in metres. Elevations follow in row-major order, X varying fastest. Encode each elevation as millimetres above −1000 metres. Every rectangular cell uses the diagonal from its minimum X/Z corner to its maximum X/Z corner. The decoder validates table continuity, spans and elevation bounds before GPU upload.

## Mobile sunlight and meadow detail

Project10 can select `rendering-mobile3d/5` and enable `shadowEnabled` on its directional light. The light's transform centers the shadow volume. Static opaque geometry casts into the regular directional depth map. For a banded caster the first model band supplies the silhouette. Animated meshes, wind-deformed ground cover and water do not contribute undeformed copies to this pass. Opaque forward surfaces, including moving blades and characters, receive the sun at their final world positions. Ambient sky lighting remains present in the shadow. The map uses the authored resolution capped by the selected quality tier and requires sampleable depth.

In this profile triangulated meadow cover keeps the near blade shape. From 5 to 21 horizontal metres the shader gradually averages blade color and daylight response and reduces the height of the distant fringe by up to 36%. The root stays fixed. The underlying geometry bands retain their authored transitions.
