import assert from 'node:assert/strict';
import { assertViewportResourceBudget as check, viewportResourceGpuBudget } from '../studio/electron/renderer/viewport-resource-budget.ts';
import type { ResourceLoadState } from '../studio/electron/renderer/model-resource-loader.ts';
import type { RuntimeDrawableProjection } from '../studio/contracts/runtime-session-protocol.ts';

const mib = 1024 * 1024;
const model = (bytes: number) => {
  // 44 bytes/index without tangents, 60 with tangents. Use integer metadata
  // lengths while representing exact byte boundaries, without allocating GPU memory.
  const tangentIndices = ((bytes / 4) * 3) % 11;
  const plainIndices = (bytes - tangentIndices * 60) / 44;
  assert(Number.isSafeInteger(plainIndices) && plainIndices >= 0);
  return {
    key: 'mesh:model@hash',
    resourceId: 'mesh:model',
    status: 'ready',
    data: {
      preview: {
        images: [],
        draw: {
          textures: [],
          geometry: {
            materials: [],
            meshes: [
              {
                positions: [],
                normals: [],
                uvs: [],
                indices: { length: plainIndices },
              },
              {
                positions: [],
                normals: [],
                uvs: [],
                indices: { length: tangentIndices },
                tangents: { length: tangentIndices * 4 },
              },
            ],
          },
        },
      },
    },
  } as unknown as ResourceLoadState;
};
const drawable = (glb = true) =>
  ({
    visible: true,
    space: '3d',
    transform3d: {},
    asset: { projectPath: glb ? 'model.glb' : 'model.obj' },
    texture: { id: 'image:override', projectPath: 'override.png' },
  }) as unknown as RuntimeDrawableProjection;
const images = new Map([
  ['override.png', { complete: true, naturalWidth: 4096, naturalHeight: 4096 }],
]);
assert.equal(check([model(256 * mib)], [], images), 256 * mib);
assert.equal(check([], [drawable()], images), 128 * mib);
assert.equal(
  check([model(256 * mib)], [drawable()], images),
  viewportResourceGpuBudget,
);
assert.throws(
  () => check([model(256 * mib + 32)], [drawable()], images),
  /VIEWPORT_RESOURCE_BUDGET_EXCEEDED: image:override/,
);
assert.equal(
  check([model(128 * mib), model(128 * mib)], [drawable(), drawable()], images),
  256 * mib,
);
assert.equal(check([], [drawable(), drawable(false)], images), 256 * mib);
assert.equal(check([], [{ ...drawable(), visible: false }], images), 0);
assert.equal(check([], [{ ...drawable(), space: '2d' }], images), 0);
assert.equal(check([], [drawable()], new Map()), 0);
assert.equal(
  check(
    [],
    [drawable()],
    new Map([
      [
        'override.png',
        { complete: false, naturalWidth: 4096, naturalHeight: 4096 },
      ],
    ]),
  ),
  0,
);
assert.throws(
  () =>
    check(
      [],
      [drawable()],
      new Map([
        [
          'override.png',
          { complete: true, naturalWidth: Infinity, naturalHeight: 1 },
        ],
      ]),
    ),
  /BUDGET_INVALID/,
);
assert.equal(
  check([model(256 * mib + 32)], [], images),
  256 * mib + 32,
  'Removing the override recovers without stale reservations.',
);
console.log(
  'PASS combined GLB/object texture preflight, boundary, deduplication, sampler distinction, unavailable images and recovery (metadata fixtures; no GPU allocations).',
);
