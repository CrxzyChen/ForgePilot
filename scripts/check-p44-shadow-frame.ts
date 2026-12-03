import assert from 'node:assert/strict';
import { directionalShadowFrame, type ShadowVector } from '../studio/engine-math/model-shadow-frame.ts';
const project = (m: number[], p: ShadowVector) =>
  [0, 1, 2].map(
    (row) =>
      m[row] * p[0] + m[4 + row] * p[1] + m[8 + row] * p[2] + m[12 + row],
  );
let samples = 0;
for (const direction of [
  [0, -1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0.4, -1, 0.6],
  [-0.7, 0.2, 0.1],
] as ShadowVector[]) {
  for (const resolution of [256, 512, 1024, 2048]) {
    const center: ShadowVector = [12.5, -3, 8],
      radius = 2,
      frame = directionalShadowFrame({ center, radius, direction, resolution });
    for (let ring = 0; ring <= 32; ring++)
      for (let segment = 0; segment < 64; segment++) {
        const pitch = (ring * Math.PI) / 32,
          yaw = (segment * Math.PI) / 32,
          p = center.map(
            (v, i) =>
              v +
              radius *
                [
                  Math.sin(pitch) * Math.cos(yaw),
                  Math.cos(pitch),
                  Math.sin(pitch) * Math.sin(yaw),
                ][i],
          ) as [number, number, number];
        const [x, y, z] = project(frame.matrix, p);
        assert(x >= -1 && x <= 1 && y >= -1 && y <= 1 && z >= 0 && z <= 1);
        samples++;
      }
    const l = Math.hypot(...direction),
      near = center.map((v, i) => v - (radius * direction[i]) / l) as [
        number,
        number,
        number,
      ],
      far = center.map((v, i) => v + (radius * direction[i]) / l) as [
        number,
        number,
        number,
      ];
    assert(
      project(frame.matrix, near)[2] < project(frame.matrix, far)[2],
      'Depth grows along emitted light rays',
    );
  }
}
const base = {
    center: [0, 0, 0] as ShadowVector,
    radius: 1,
    direction: [0, 0, 1] as ShadowVector,
    resolution: 1024,
  },
  a = directionalShadowFrame(base),
  b = directionalShadowFrame({
    ...base,
    center: [a.texelWorldSize * 0.2, 0, 0],
  });
assert.deepEqual(
  a.matrix,
  b.matrix,
  'Subtexel lateral translation should not shimmer',
);
for (const invalid of [
  { radius: 0 },
  { radius: Infinity },
  { direction: [0, 0, 0] as ShadowVector },
  { center: [NaN, 0, 0] as ShadowVector },
  { resolution: 16384 },
])
  assert.throws(() => directionalShadowFrame({ ...base, ...invalid }));
console.log(
  JSON.stringify({
    result: 'passed',
    samples,
    verticalDirections: true,
    depthOrder: true,
    texelSnapping: true,
    invalidRejected: true,
    gpuShadowPass: false,
  }),
);
