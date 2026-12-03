import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { parseAnimationMorph } from '../studio/animation/animation-morph-parser.ts';
import { sampleAnimationMorphWeights, deformAnimationMorph, type MorphVertex } from '../studio/animation/animation-morph.ts';
import { sampleAnimationNodeMeshTransform } from '../studio/animation/animation-node-mesh.ts';
import { animationIdentity, transformAnimationPoint } from '../studio/engine-math/animation-math.ts';
import { migrateAnimationSourceTo11 } from '../studio/animation/animation-migrate.ts';
import type { AnimationInstance } from '../studio/contracts/animation-bindings.ts';
const output = mkdtempSync(resolve('artifacts/p51-unskinned-source-'));
const bind = animationIdentity();
bind[12] = -2;
const pose = {
  translation: [0, 0, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
};
const source = parseAnimationSource(
  JSON.stringify({
    schemaVersion: '1.3.0',
    animationId: 'animation:unskinned',
    ticksPerSecond: 60,
    nodes: [
      { id: 'node:face', parentId: 'node:parent', pose },
      {
        id: 'node:parent',
        parentId: null,
        pose: { ...pose, translation: [2, 0, 0] },
      },
    ],
    skeletons: [],
    skins: [],
    meshes: [
      {
        id: 'mesh-binding:face',
        nodeId: 'node:face',
        meshResourceId: 'mesh:face',
        meshPartId: 'part:face',
        bindMatrix: bind,
        vertexIds: ['vertex:a', 'vertex:b', 'vertex:c'],
      },
    ],
    clips: [
      {
        id: 'clip:expression',
        durationTicks: 60,
        tracks: [
          {
            id: 'track:parent',
            target: { kind: 'node', id: 'node:parent' },
            path: 'translation',
            interpolation: 'LINEAR',
            keys: [
              { id: 'key:parent-a', tick: 0, value: [2, 0, 0] },
              { id: 'key:parent-b', tick: 60, value: [4, 0, 0] },
            ],
          },
          {
            id: 'track:scale',
            target: { kind: 'node', id: 'node:face' },
            path: 'scale',
            interpolation: 'LINEAR',
            keys: [
              { id: 'key:scale-a', tick: 0, value: [1, 1, 1] },
              { id: 'key:scale-b', tick: 60, value: [2, 1, 1] },
            ],
          },
        ],
      },
    ],
  }),
);
const vertices: MorphVertex[] = [
  { id: 'vertex:a', position: [2, 0, 0] },
  { id: 'vertex:b', position: [3, 0, 0] },
  { id: 'vertex:c', position: [2, 1, 0] },
];
const modelHash = 'a'.repeat(64);
const morph = parseAnimationMorph(
  JSON.stringify({
    schemaVersion: '1.0.0',
    id: 'morph-set:unskinned',
    animationId: source.animationId,
    meshResourceId: 'mesh:face',
    meshPartId: 'part:face',
    meshSourceHash: modelHash,
    targets: [
      {
        id: 'morph-target:smile',
        name: 'Smile',
        defaultWeight: 0,
        deltas: [{ vertexId: 'vertex:b', position: [0, 1, 0] }],
      },
    ],
    tracks: [
      {
        id: 'morph-track:smile',
        clipId: 'clip:expression',
        targetId: 'morph-target:smile',
        interpolation: 'LINEAR',
        keys: [
          { id: 'morph-key:a', tick: 0, value: 0 },
          { id: 'morph-key:b', tick: 60, value: 1 },
        ],
      },
    ],
  }),
  source,
  {
    resourceId: 'mesh:face',
    partId: 'part:face',
    sourceHash: modelHash,
    vertexIds: source.meshes![0].vertexIds,
  },
);
const state: AnimationInstance = {
  schemaVersion: '1.0.0',
  instanceId: 'animation-instance:unskinned',
  animationId: source.animationId,
  clipId: 'clip:expression',
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: false,
};
const cases = [];
for (const tick of [0, 7, 15, 30, 45, 60, 90])
  for (const loop of [false, true]) {
    const playback = { ...state, loop },
      t = (loop ? tick % 60 : Math.min(tick, 60)) / 60;
    const matrix = sampleAnimationNodeMeshTransform(
      source,
      'mesh-binding:face',
      'mesh:face',
      'part:face',
      playback,
      tick,
    );
    const sampled = sampleAnimationMorphWeights(morph, source, playback, tick);
    const positions = [
      ...deformAnimationMorph(morph, vertices, sampled.weights).values(),
    ].map((v) => transformAnimationPoint(matrix, v.position));
    const expected = [
      [2 + 2 * t, 0, 0],
      [3 + 3 * t, t, 0],
      [2 + 2 * t, 1, 0],
    ];
    positions.forEach((p, i) =>
      p.forEach((v, j) => assert(Math.abs(v - expected[i][j]) < 1e-10)),
    );
    assert.deepEqual(
      sampleAnimationNodeMeshTransform(
        JSON.parse(JSON.stringify(source)),
        'mesh-binding:face',
        'mesh:face',
        'part:face',
        JSON.parse(JSON.stringify(playback)),
        tick,
      ),
      matrix,
    );
    cases.push({
      tick,
      state: playback,
      matrix,
      weights: sampled.weights,
      positions,
    });
  }
const invalid: unknown[] = [];
const reject = (mutate: (value: typeof source) => void) => {
  const value = structuredClone(source);
  mutate(value);
  assert.throws(() => parseAnimationSource(JSON.stringify(value)));
  invalid.push(value);
};
reject((v) => delete v.meshes);
reject((v) => Object.assign(v, { meshes: null }));
reject((v) => (v.schemaVersion = '1.2.0'));
reject((v) => (v.meshes![0].nodeId = 'node:missing'));
reject((v) => v.meshes![0].vertexIds.push('vertex:a'));
reject((v) => (v.meshes![0].vertexIds = []));
reject((v) => (v.meshes![0].bindMatrix[0] = 0));
reject((v) => (v.meshes![0].bindMatrix[3] = 1));
reject((v) =>
  v.meshes!.push({ ...v.meshes![0], id: 'mesh-binding:duplicate' }),
);
reject((v) => Object.assign(v.meshes![0], { unexpected: true }));
reject((v) => (v.meshes![0].id = 'mesh-binding:UPPER'));
assert.throws(
  () => migrateAnimationSourceTo11(JSON.stringify(source)),
  /DOWNGRADE/,
);
assert.throws(
  () =>
    sampleAnimationNodeMeshTransform(
      source,
      'mesh-binding:face',
      'mesh:other',
      'part:face',
      state,
      0,
    ),
  /REFERENCE/,
);
const weightOnly = structuredClone(source);
weightOnly.clips[0].tracks = [];
parseAnimationSource(JSON.stringify(weightOnly));
writeFileSync(
  join(output, 'fixture.json'),
  JSON.stringify(
    { source, morph, modelHash, vertices, cases, invalid, weightOnly },
    null,
    2,
  ),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      cases: cases.length,
      invalidSources: invalid.length,
      noBones: true,
      noSkins: true,
      jsonRestoreExact: true,
      analyticPositions: true,
    },
    null,
    2,
  ),
);
console.log(output);
