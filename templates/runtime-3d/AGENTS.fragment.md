## Native 3D preset

New empty-3d projects start with `game-project/7`: hierarchy, Transform3D,
spatial bounds, affine Camera3D, cube Mesh3D and opaque material tint/roughness.
Use the shared Game SDK gameplay and validation skills. Registered editor
components are not automatically supported by this runtime. Select resources,
physics and persistence through their installed contracts when needed; do not
create a legacy manifest to bypass a missing native feature. Lights, transparency,
other primitives, animation, audio and game UI need their own native adapters.
This preset does not certify complete 3D rendering or R10 performance.
