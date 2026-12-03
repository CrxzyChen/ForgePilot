/** Internal directional-shadow projection. Not an authoring capability until the
 * depth pass, alpha cutouts and all consumers have vertical-slice evidence. */
export type ShadowVector = readonly [number, number, number];
export type DirectionalShadowFrame = {
  /** Column-major world-to-light clip matrix; depth in [0,1] for native/WebGPU. */
  matrix: number[];
  texelWorldSize: number;
  depthSpan: number;
};
export function directionalShadowFrame(input: {
  center: ShadowVector;
  radius: number;
  direction: ShadowVector;
  resolution: number;
}): DirectionalShadowFrame {
  const { center, radius, direction, resolution } = input;
  const finite = (v: ShadowVector) =>
    v.length === 3 && v.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6);
  if (
    !finite(center) ||
    !finite(direction) ||
    !Number.isFinite(radius) ||
    radius < 0.001 ||
    radius > 1e5 ||
    ![256, 512, 1024, 2048].includes(resolution)
  )
    throw new Error('Invalid bounded directional shadow volume');
  const length = Math.hypot(...direction);
  if (length < 1e-8) throw new Error('Shadow light direction must be nonzero');
  const forward = direction.map((v) => v / length) as [number, number, number];
  const cross = (
    a: ShadowVector,
    b: ShadowVector,
  ): [number, number, number] => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const dot = (a: ShadowVector, b: ShadowVector) =>
    a.reduce((sum, v, i) => sum + v * b[i], 0);
  const raw = cross(
      forward,
      Math.abs(forward[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0],
    ),
    rawLength = Math.hypot(...raw);
  const right = raw.map((v) => v / rawLength) as [number, number, number],
    up = cross(right, forward);
  // One-texel margin protects a bounding sphere after snapping its center.
  const extent = radius / (1 - 2 / resolution),
    texelWorldSize = (2 * extent) / resolution;
  const snap = (v: number) => Math.round(v / texelWorldSize) * texelWorldSize;
  const cx = snap(dot(center, right)),
    cy = snap(dot(center, up)),
    cz = dot(center, forward);
  const depthSpan = 2 * extent;
  return {
    matrix: [
      right[0] / extent,
      up[0] / extent,
      forward[0] / depthSpan,
      0,
      right[1] / extent,
      up[1] / extent,
      forward[1] / depthSpan,
      0,
      right[2] / extent,
      up[2] / extent,
      forward[2] / depthSpan,
      0,
      -cx / extent,
      -cy / extent,
      0.5 - cz / depthSpan,
      1,
    ].map((value) => (value === 0 ? 0 : value)),
    texelWorldSize,
    depthSpan,
  };
}
