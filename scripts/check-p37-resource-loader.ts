import assert from 'node:assert/strict';
import { ModelResourceLoader, modelResourceUsage, type ResourceLoadState } from '../studio/electron/renderer/model-resource-loader.ts';
import type { ModelResourcePreview, ModelResourcePreviewRequest } from '../studio/electron/model-import-preview-requests.ts';
const pending: {
  request: ModelResourcePreviewRequest;
  resolve: (value: ModelResourcePreview) => void;
  reject: (error: Error) => void;
}[] = [];
const cancelled: string[] = [];
let states: ResourceLoadState[] = [];
let closed = 0;
const loader = new ModelResourceLoader(
  {
    load: (request) =>
      new Promise((resolve, reject) =>
        pending.push({ request, resolve, reject }),
      ),
    cancel: (id) => {
      cancelled.push(id);
    },
  },
  (next) => {
    states = next;
  },
  async () => ({
    bindings: new Map(),
    close: () => {
      closed++;
    },
  }),
);
const a = { resourceId: 'mesh:a', expectedArtifactHash: 'a'.repeat(64) };
const b = { resourceId: 'mesh:b', expectedArtifactHash: 'b'.repeat(64) };
const reply = (index: number) =>
  ({
    ...pending[index].request,
    kind: 'resource-preview',
    artifactHash: pending[index].request.expectedArtifactHash,
    path: 'assets/test.glb',
    preview: {
      images: [],
      draw: { textures: [], geometry: { meshes: [], materials: [] } },
    },
  }) as unknown as ModelResourcePreview;
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
loader.setTargets([a, a, b]);
assert.equal(pending.length, 1);
assert.equal(states.length, 2);
loader.setTargets([{ ...a, expectedArtifactHash: 'c'.repeat(64) }, b]);
assert(cancelled.includes(pending[0].request.requestId));
pending[0].resolve(reply(0));
await flush();
assert.equal(pending.length, 2);
assert.equal(
  states.some((state) => state.data?.artifactHash === a.expectedArtifactHash),
  false,
);
pending[1].resolve(reply(1));
await flush();
assert.equal(pending.length, 3);
pending[2].reject(new Error('decode failed'));
await flush();
assert(states.some((state) => state.status === 'error'));
loader.retry();
assert.equal(pending.length, 4);
pending[3].resolve(reply(3));
await flush();
assert(states.every((state) => state.status === 'ready'));
loader.setTargets([b]);
assert.equal(closed, 1);
assert.equal(pending.length, 4);
loader.dispose();
assert.equal(closed, 2);
loader.setTargets([a]);
assert.equal(pending.length, 4);
let crowded: ResourceLoadState[] = [];
let unexpectedLoads = 0;
const crowdedLoader = new ModelResourceLoader(
  {
    load: async () => {
      unexpectedLoads++;
      throw new Error('should not load');
    },
    cancel: () => {},
  },
  (next) => {
    crowded = next;
  },
);
const tooMany = Array.from({ length: 65 }, (_, i) => ({
  ...a,
  resourceId: `mesh:item-${i}`,
}));
crowdedLoader.setTargets(tooMany);
crowdedLoader.retry();
assert(
  crowded.every((item) => item.status === 'error'),
  'Over-budget retries must not leave queued work without a running request',
);
assert.equal(unexpectedLoads, 0);
crowdedLoader.setTargets([tooMany[0]]);
crowdedLoader.retry();
await flush();
assert.equal(unexpectedLoads, 1);
assert(crowded.every((item) => item.status === 'error'));
crowdedLoader.dispose();

// Transport/decoder doubles deliberately avoid allocating hundreds of MiB.
// Exercise aggregate accounting and admission before any bitmap decode occurs.
let budgetStates: ResourceLoadState[] = [];
let decodes = 0,
  releases = 0;
const budgetLoader = new ModelResourceLoader(
  {
    load: async (request) =>
      ({
        ...request,
        kind: 'resource-preview',
        artifactHash: request.expectedArtifactHash,
        path: 'assets/budget.glb',
        preview: {
          images: [0, 1].map((i) => ({
            sha256: String(i).repeat(64),
            width: 4096,
            height: 4096,
            decodedBytes: 4096 * 4096 * 4,
            bytes: new Uint8Array([i]),
            mimeType: 'image/png',
          })),
          draw: {
            textures: [0, 1].map((i) => ({
              resourceId: `image:${i}`,
              imageHash: String(i).repeat(64),
            })),
            geometry: { meshes: [], materials: [] },
          },
        },
      }) as unknown as ModelResourcePreview,
    cancel: () => {},
  },
  (next) => {
    budgetStates = next;
  },
  async () => {
    decodes++;
    return {
      bindings: new Map(),
      close: () => {
        releases++;
      },
    };
  },
);
budgetLoader.setTargets([a, b]);
await flush();
assert.equal(decodes, 1);
assert.equal(budgetStates[0].status, 'ready');
assert.equal(budgetStates[1].status, 'error');
assert.match(budgetStates[1].message!, /gpu 384 MiB/u);
budgetLoader.setTargets([b]);
budgetLoader.retry();
await flush();
assert.equal(decodes, 2);
assert.equal(releases, 1);
assert.equal(budgetStates[0].status, 'ready');
budgetLoader.refresh();
await flush();
assert.equal(decodes, 3);
assert.equal(releases, 2);
assert.equal(budgetStates[0].status, 'ready');
assert.deepEqual(modelResourceUsage(reply(0)), {
  payload: 0,
  decoded: 0,
  gpu: 0,
});
const numeric = reply(0);
numeric.preview.draw.geometry.meshes = [
  { positions: [0, 0, 0], normals: [0, 1, 0], uvs: [0, 0], indices: [0] },
] as typeof numeric.preview.draw.geometry.meshes;
assert.deepEqual(modelResourceUsage(numeric), {
  payload: 72,
  decoded: 0,
  gpu: 44,
});
numeric.preview.draw.geometry.meshes[0].tangents = [1, 0, 0, 1];
assert.deepEqual(modelResourceUsage(numeric), {
  payload: 104,
  decoded: 0,
  gpu: 60,
});
numeric.preview.draw.geometry.materials = [
  {
    id: 'material:test',
    name: 'Test',
    baseColor: [1, 1, 1, 1],
    normalTexture: { resourceId: 'image:normal' },
  },
];
assert.throws(() => modelResourceUsage(numeric), /法线贴图缺少预算/);
budgetLoader.dispose();
assert.equal(releases, 3);

// One valid-size 100k-triangle numeric layout is shared by this test double;
// real worker replies own distinct arrays. Admission counts each resource.
const largeMesh = {
  positions: Array.from({ length: 900_000 }, () => 0),
  normals: Array.from({ length: 900_000 }, () => 0),
  uvs: Array.from({ length: 600_000 }, () => 0),
  indices: Array.from({ length: 300_000 }, () => 0),
};
let payloadStates: ResourceLoadState[] = [];
const payloadLoader = new ModelResourceLoader(
  {
    load: async (request) =>
      ({
        ...reply(0),
        ...request,
        artifactHash: request.expectedArtifactHash,
        preview: {
          images: [],
          draw: {
            textures: [],
            geometry: { meshes: [largeMesh], materials: [] },
          },
        },
      }) as unknown as ModelResourcePreview,
    cancel: () => {},
  },
  (next) => {
    payloadStates = next;
  },
  async () => ({ bindings: new Map(), close: () => {} }),
);
const payloadTargets = tooMany.slice(0, 13);
payloadLoader.setTargets(payloadTargets);
await flush();
assert.equal(
  payloadStates.filter((item) => item.status === 'ready').length,
  12,
);
assert.match(payloadStates[12].message!, /payload 256 MiB/u);
payloadLoader.setTargets(payloadTargets.slice(1));
payloadLoader.retry();
await flush();
assert(payloadStates.every((item) => item.status === 'ready'));
payloadLoader.dispose();
console.log(
  'PASS serial resource loading, deduplication, hash invalidation, forced refresh, stale response suppression, count/payload/GPU budgets, retry and bitmap disposal.',
);
