import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AnimationResourceLoader, animationResourceKey, type AnimationResourceTarget, type AnimationResourceState } from '../studio/electron/renderer/animation-resource-loader.ts';
import type { AnimationResourcePreview, AnimationResourcePreviewRequest } from '../studio/electron/model-import-preview-requests.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
const source = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  ),
);
const target: AnimationResourceTarget = {
  resourceId: source.skins[0].meshResourceId,
  expectedArtifactHash: 'a'.repeat(64),
  binding: {
    schemaVersion: '1.0.0',
    sourcePath: 'animations/test.animation.json',
    descriptorPath: `models/imports/animation-${'a'.repeat(32)}/animation.import.json`,
    skinId: source.skins[0].id,
    state: {
      schemaVersion: '1.0.0',
      instanceId: 'animation-instance:test',
      animationId: source.animationId,
      clipId: source.clips[0].id,
      simulationTicksPerSecond: 60,
      anchorTick: 0,
      positionTick: 0,
      speed: { numerator: 1, denominator: 1 },
      playing: true,
      loop: true,
    },
  },
};
const paused = structuredClone(target);
assert(paused.binding.schemaVersion === '1.0.0');
paused.binding.state.instanceId = 'animation-instance:other';
paused.binding.state.playing = false;
assert.equal(animationResourceKey(target), animationResourceKey(paused));
const pending: {
  request: AnimationResourcePreviewRequest;
  resolve: (data: AnimationResourcePreview) => void;
}[] = [];
const cancelled: string[] = [];
let states: AnimationResourceState[] = [];
let notifications = 0;
let sourceHash = 'b'.repeat(64);
const loader = new AnimationResourceLoader(
  {
    readSource: async () => ({ hash: sourceHash }),
    load: (request) =>
      new Promise((resolve) => pending.push({ request, resolve })),
    cancel: (id) => cancelled.push(id),
  },
  (value) => {
    states = value;
    notifications++;
  },
);
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const response = (
  request: AnimationResourcePreviewRequest,
): AnimationResourcePreview => ({
  kind: 'animation-resource-preview',
  requestId: request.requestId,
  resourceId: request.resourceId,
  artifactHash: request.expectedArtifactHash,
  sourceHash: request.expectedSourceHash,
  skinId: source.skins[0].id,
  source,
  machine: undefined,
  layerStack: undefined,
  parts: [
    {
      partId: 'part:test',
      sourcePartId: 'part:strip',
      boneIds: ['bone:test'],
      vertexBytes: new Uint8Array(128),
      vertexCount: 1,
      renderVertexIds: ['vertex:test'],
    },
  ],
  guards: [],
  revision: request.expectedSourceHash,
});
loader.setTargets([target, paused]);
await flush();
assert.equal(pending.length, 1);
assert.equal(states.length, 1);
pending[0].resolve(response(pending[0].request));
await flush();
assert.equal(states[0].status, 'ready');
loader.setTargets([target]);
await flush();
assert.equal(pending.length, 1, 'Playback state does not reload geometry');
loader.refresh();
await flush();
assert.equal(pending.length, 2);
sourceHash = 'c'.repeat(64);
loader.refresh();
assert(cancelled.includes(pending[1].request.requestId));
pending[1].resolve(response(pending[1].request));
await flush();
assert.equal(pending.length, 3);
assert.equal(states[0].status, 'loading');
pending[2].resolve(response(pending[2].request));
await flush();
assert.equal(states[0].data?.sourceHash, sourceHash);
loader.refresh();
await flush();
pending[3].resolve({
  ...response(pending[3].request),
  artifactHash: 'd'.repeat(64),
});
await flush();
assert.equal(states[0].status, 'error');
loader.retry();
await flush();
pending[4].resolve(response(pending[4].request));
await flush();
assert.equal(states[0].status, 'ready');
loader.refresh();
await flush();
const disposedNotifications = notifications;
loader.dispose();
pending[5].resolve(response(pending[5].request));
await flush();
assert.equal(notifications, disposedNotifications);
// A file watcher refresh must retain the complete target, including morph
// revisions and per-instance weights, even after a previous request failed.
const morphTarget: AnimationResourceTarget = {
  ...structuredClone(target),
  morph: {
    schemaVersion: '1.0.0',
    morphPath: 'animations/morphs/expression.morph.json',
    morphHash: 'e'.repeat(64),
    sourceHash,
    modelHash: 'f'.repeat(64),
    weights: { 'morph-target:smile': 0.35 },
  },
};
const morphRequests: AnimationResourcePreviewRequest[] = [];
const morphLoader = new AnimationResourceLoader(
  {
    readSource: async () => ({ hash: sourceHash }),
    load: async (request) => {
      morphRequests.push(request);
      throw Error('Simulated resource read failure');
    },
    cancel: () => {},
  },
  () => {},
);
morphLoader.setTargets([morphTarget]);
await flush();
morphLoader.refresh();
await flush();
assert.equal(morphRequests.length, 2);
for (const request of morphRequests)
  assert.deepEqual(request.morph, morphTarget.morph);
morphLoader.dispose();
let reads = 0;
let resolveSource: ((value: { hash: string }) => void) | undefined;
const duringRead = new AnimationResourceLoader(
  {
    readSource: () =>
      new Promise((resolve) => {
        resolveSource = resolve;
      }),
    load: async (request) => {
      reads++;
      return response(request);
    },
    cancel: () => {},
  },
  () => {},
);
duringRead.setTargets([target]);
duringRead.setTargets([]);
resolveSource!({ hash: sourceHash });
await flush();
assert.equal(reads, 0);
duringRead.dispose();
let budgetStates: AnimationResourceState[] = [];
let budgetLoads = 0;
const budget = new AnimationResourceLoader(
  {
    readSource: async () => ({ hash: sourceHash }),
    load: async (request) => {
      budgetLoads++;
      return response(request);
    },
    cancel: () => {},
  },
  (value) => (budgetStates = value),
);
budget.setTargets(
  Array.from({ length: 65 }, (_, i) => ({
    ...target,
    resourceId: `mesh:budget-${i}`,
  })),
);
await flush();
assert.equal(budgetLoads, 0);
assert(budgetStates.every((s) => s.status === 'error'));
budget.setTargets([target]);
await flush();
assert.equal(budgetStates[0].status, 'ready');
budget.dispose();
const memory = new AnimationResourceLoader(
  {
    readSource: async () => ({ hash: sourceHash }),
    load: async (request) => {
      const value = response(request);
      value.parts[0].vertexBytes = new Uint8Array(128 * 1024 * 1024);
      return value;
    },
    cancel: () => {},
  },
  (value) => (budgetStates = value),
);
memory.setTargets([target]);
await flush();
assert.equal(budgetStates[0].status, 'error');
assert.match(budgetStates[0].message!, /128 MiB/);
memory.dispose();
const ikTarget: AnimationResourceTarget = {
  ...target,
  constraints: {
    schemaVersion: '1.0.0',
    sourceHash: 'a'.repeat(64),
    constraintPath: 'animations/constraints/arm.constraints.json',
    constraintHash: 'b'.repeat(64),
    overrides: [],
  },
};
const ikChanged = structuredClone(ikTarget);
ikChanged.constraints!.overrides = [
  {
    id: 'constraint:arm',
    target: [1, 2, 3],
    pole: [0, 1, 0],
    weight: 1,
    enabled: true,
  },
];
assert.equal(
  animationResourceKey(ikTarget),
  animationResourceKey(ikChanged),
  'Instance targets must not reload shared resource buffers',
);
ikChanged.constraints!.constraintHash = 'c'.repeat(64);
assert.notEqual(
  animationResourceKey(ikTarget),
  animationResourceKey(ikChanged),
  'Resource revision must invalidate shared data',
);
const lodTarget: AnimationResourceTarget = {
  ...structuredClone(target),
  animationLod: {
    schemaVersion: '1.0.0',
    lodPath: 'animations/lod/distance.lod.json',
    lodHash: 'd'.repeat(64),
    sourceHash,
  },
};
const policy = {
  schemaVersion: '1.0.0' as const,
  id: 'animation-lod:distance',
  levels: [
    { id: 'lod-level:near', minimumDistance: 0, sampleEveryTicks: 1 },
    { id: 'lod-level:far', minimumDistance: 10, sampleEveryTicks: 4 },
  ],
};
const lodChanged = structuredClone(lodTarget);
lodChanged.animationLod!.lodHash = 'e'.repeat(64);
assert.notEqual(
  animationResourceKey(lodTarget),
  animationResourceKey(lodChanged),
);
for (const mutation of [
  'valid',
  'missing',
  'wrongHash',
  'wrongPath',
  'missingGuard',
  'unexpected',
  'badPolicy',
] as const) {
  let observed: AnimationResourceState[] = [];
  const sent: AnimationResourcePreviewRequest[] = [];
  const lodLoader = new AnimationResourceLoader(
    {
      readSource: async () => ({ hash: sourceHash }),
      cancel: () => {},
      load: async (request) => {
        sent.push(request);
        const value = response(request);
        value.animationLod = {
          binding: structuredClone(lodTarget.animationLod!),
          policy: structuredClone(policy),
        };
        value.guards = [
          {
            path: lodTarget.animationLod!.lodPath,
            sha256: lodTarget.animationLod!.lodHash,
            bytes: 200,
          },
        ];
        if (mutation === 'missing') delete value.animationLod;
        if (mutation === 'wrongHash')
          value.animationLod!.binding.lodHash = 'f'.repeat(64);
        if (mutation === 'wrongPath')
          value.animationLod!.binding.lodPath = 'animations/lod/other.lod.json';
        if (mutation === 'missingGuard') value.guards = [];
        if (mutation === 'badPolicy')
          value.animationLod!.policy.levels[0].sampleEveryTicks = 4;
        return value;
      },
    },
    (value) => (observed = value),
  );
  lodLoader.setTargets([mutation === 'unexpected' ? target : lodTarget]);
  await flush();
  assert.equal(
    observed[0].status,
    mutation === 'valid' ? 'ready' : 'error',
    mutation,
  );
  if (mutation === 'valid') {
    assert.deepEqual(sent[0].animationLod, lodTarget.animationLod);
    lodLoader.refresh();
    await flush();
    assert.deepEqual(sent[1].animationLod, lodTarget.animationLod);
    assert.equal(observed[0].status, 'ready');
  }
  lodLoader.dispose();
}
console.log(
  'PASS LOD request retention, revision invalidation and missing/stale/invalid receipt rejection.',
);
console.log(
  'PASS animation loader deduplication, playback independence, refresh, stale suppression, response identity, retry, cancellation, disposal and count/payload budgets.',
);
const boneTarget: AnimationResourceTarget = {
  ...structuredClone(target),
  boneLod: {
    schemaVersion: '1.0.0',
    resourcePath: 'animations/lod/test.bone-lod.json',
    resourceHash: 'e'.repeat(64),
    minimumDistance: 10,
  },
};
assert.notEqual(
  animationResourceKey(boneTarget),
  animationResourceKey({
    ...boneTarget,
    boneLod: { ...boneTarget.boneLod!, resourceHash: 'f'.repeat(64) },
  }),
);
for (const mutation of [
  'valid',
  'missing',
  'wrongHash',
  'missingGuard',
  'unexpected',
  'wrongSource',
  'wrongParts',
] as const) {
  let observed: AnimationResourceState[] = [];
  const sent: AnimationResourcePreviewRequest[] = [];
  const boneLoader = new AnimationResourceLoader(
    {
      readSource: async () => ({ hash: sourceHash }),
      cancel: () => {},
      load: async (request) => {
        sent.push(request);
        const value = response(request);
        value.boneLod = {
          binding: structuredClone(boneTarget.boneLod!),
          source: structuredClone(source),
          derivedHash: 'a'.repeat(64),
          parts: structuredClone(value.parts),
        };
        value.guards = [
          {
            path: boneTarget.boneLod!.resourcePath,
            sha256: boneTarget.boneLod!.resourceHash,
            bytes: 500,
          },
        ];
        if (mutation === 'missing') delete value.boneLod;
        if (mutation === 'wrongHash')
          value.boneLod!.binding.resourceHash = 'f'.repeat(64);
        if (mutation === 'missingGuard') value.guards = [];
        if (mutation === 'wrongSource')
          value.boneLod!.source.animationId = 'animation:wrong';
        if (mutation === 'wrongParts') value.boneLod!.parts = [];
        return value;
      },
    },
    (value) => (observed = value),
  );
  boneLoader.setTargets([mutation === 'unexpected' ? target : boneTarget]);
  await flush();
  assert.equal(
    observed[0].status,
    mutation === 'valid' ? 'ready' : 'error',
    mutation,
  );
  if (mutation === 'valid') {
    assert.deepEqual(sent[0].boneLod, boneTarget.boneLod);
    boneLoader.refresh();
    await flush();
    assert.deepEqual(sent[1].boneLod, boneTarget.boneLod);
    assert.equal(observed[0].status, 'ready');
  }
  boneLoader.dispose();
}
console.log(
  'PASS bone LOD request retention, revision invalidation and receipt rejection.',
);
