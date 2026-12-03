import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readAnimationGltfMorph } from '../studio/animation/animation-gltf-morph.ts';
import { parseAnimationMorph } from '../studio/animation/animation-morph-parser.ts';
import { sampleAnimationMorphWeights } from '../studio/animation/animation-morph.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import type { AnimationInstance } from '../studio/contracts/animation-bindings.ts';
// Original binary fixture: two targets, two vertices, sparse POSITION and dense
// NORMAL/TANGENT deltas. Distinct cubic channels expose row-interleaving mistakes.
const bytes = new Uint8Array(512),
  view = new DataView(bytes.buffer);
const views: { buffer: number; byteOffset: number; byteLength: number }[] = [];
let cursor = 0;
function floats(values: number[]) {
  const byteOffset = cursor;
  values.forEach((v) => {
    view.setFloat32(cursor, v, true);
    cursor += 4;
  });
  views.push({ buffer: 0, byteOffset, byteLength: values.length * 4 });
  return views.length - 1;
}
const timeView = floats([0, 1]);
const weightView = floats([0, 0, 0, 1, 12, 0, -12, 0, 0, 2, 0, 0]);
const sparseView = floats([0, 2, 0]);
const normalView = floats([0, 0, 0, 0, 1, 0]);
const tangentView = floats([0, 0, 0, 0, 0, 1]);
const indexView = views.length;
views.push({ buffer: 0, byteOffset: cursor, byteLength: 1 });
bytes[cursor] = 1;
cursor++;
const accessors = [
  {
    bufferView: timeView,
    componentType: 5126,
    count: 2,
    type: 'SCALAR',
    min: [0],
    max: [1],
  },
  { bufferView: weightView, componentType: 5126, count: 12, type: 'SCALAR' },
  {
    componentType: 5126,
    count: 2,
    type: 'VEC3',
    sparse: {
      count: 1,
      indices: { bufferView: indexView, componentType: 5121 },
      values: { bufferView: sparseView },
    },
  },
  { bufferView: normalView, componentType: 5126, count: 2, type: 'VEC3' },
  { bufferView: tangentView, componentType: 5126, count: 2, type: 'VEC3' },
];
const document = {
  buffers: [{ byteLength: cursor }],
  bufferViews: views,
  accessors,
  nodes: [{ mesh: 0, weights: [0.3, -0.2] }],
  meshes: [
    {
      weights: [0.1, 0.2],
      primitives: [
        {
          attributes: { POSITION: 2, NORMAL: 3, TANGENT: 4 },
          targets: [{ POSITION: 2, NORMAL: 3, TANGENT: 4 }, { POSITION: 2 }],
        },
      ],
    },
  ],
  animations: [
    {
      samplers: [{ input: 0, output: 1, interpolation: 'CUBICSPLINE' }],
      channels: [{ sampler: 0, target: { node: 0, path: 'weights' } }],
    },
  ],
};
const input = {
  document,
  buffers: [bytes.subarray(0, cursor)],
  nodeIndex: 0,
  primitiveIndex: 0,
  vertexIds: ['vertex:a', 'vertex:b'],
  targets: [
    { id: 'morph-target:smile', name: 'Smile' },
    { id: 'morph-target:width', name: 'Width' },
  ],
  clipIds: new Map([[0, 'clip:expression']]),
  ticksPerSecond: 60,
};
const before = JSON.stringify(document);
const result = readAnimationGltfMorph(input);
assert.equal(JSON.stringify(document), before);
assert.deepEqual(
  result.targets.map((t) => t.defaultWeight),
  [0.3, -0.2],
);
assert.deepEqual(result.targets[0].deltas, [
  {
    vertexId: 'vertex:b',
    position: [0, 2, 0],
    normal: [0, 1, 0],
    tangent: [0, 0, 1],
  },
]);
assert.equal(result.tracks[0].keys[0].outTangent, 0.2);
assert.equal(result.tracks[0].keys[1].inTangent, -0.2);
const source: AnimationSource = {
  schemaVersion: '1.1.0',
  animationId: 'animation:face',
  ticksPerSecond: 60,
  nodes: [
    {
      id: 'node:face',
      parentId: null,
      pose: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
  skeletons: [],
  skins: [],
  clips: [
    {
      id: 'clip:expression',
      durationTicks: 60,
      tracks: [
        {
          id: 'track:face-motion',
          target: { kind: 'node', id: 'node:face' },
          path: 'translation',
          interpolation: 'LINEAR',
          keys: [
            { id: 'key:face-start', tick: 0, value: [0, 0, 0] },
            { id: 'key:face-end', tick: 60, value: [1, 0, 0] },
          ],
        },
      ],
    },
  ],
};
parseAnimationSource(JSON.stringify(source));
const mesh = {
  resourceId: 'resource:face',
  partId: 'part:face',
  sourceHash: 'b'.repeat(64),
  vertexIds: input.vertexIds,
};
const resource = parseAnimationMorph(
  JSON.stringify({
    schemaVersion: '1.0.0',
    id: 'morph-set:face',
    animationId: source.animationId,
    meshResourceId: mesh.resourceId,
    meshPartId: mesh.partId,
    meshSourceHash: mesh.sourceHash,
    ...result,
  }),
  source,
  mesh,
);
const state: AnimationInstance = {
  schemaVersion: '1.0.0',
  instanceId: 'animation-instance:face',
  animationId: source.animationId,
  clipId: 'clip:expression',
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: false,
};
assert.deepEqual(
  sampleAnimationMorphWeights(resource, source, state, 30).weights,
  { 'morph-target:smile': 3, 'morph-target:width': 1.5 },
);
const withoutNode = structuredClone(document);
delete (withoutNode.nodes[0] as { weights?: number[] }).weights;
assert.deepEqual(
  readAnimationGltfMorph({ ...input, document: withoutNode }).targets.map(
    (t) => t.defaultWeight,
  ),
  [0.1, 0.2],
);
const absent = structuredClone(withoutNode);
delete (absent.meshes[0] as { weights?: number[] }).weights;
assert.deepEqual(
  readAnimationGltfMorph({ ...input, document: absent }).targets.map(
    (t) => t.defaultWeight,
  ),
  [0, 0],
);
const reject = (edit: (d: typeof document) => void, pattern: RegExp) => {
  const d = structuredClone(document);
  edit(d);
  assert.throws(
    () => readAnimationGltfMorph({ ...input, document: d }),
    pattern,
  );
};
reject((d) => (d.accessors[1].count = 11), /count mismatch/);
reject((d) => (d.accessors[1].type = 'VEC4'), /SCALAR/);
reject(
  (d) => d.animations[0].channels.push(d.animations[0].channels[0]),
  /Duplicate morph/,
);
reject((d) => (d.nodes[0].weights = [0]), /default weights/);
reject((d) => {
  delete (d.meshes[0].primitives[0].attributes as { NORMAL?: number }).NORMAL;
}, /base attribute/);
assert.throws(
  () =>
    readAnimationGltfMorph({
      ...input,
      targets: [input.targets[0], input.targets[0]],
    }),
  /Duplicate target/,
);
assert.throws(
  () => readAnimationGltfMorph({ ...input, clipIds: new Map() }),
  /Missing clip/,
);
const bad = bytes.slice(0, cursor);
bad[cursor - 1] = 2;
assert.throws(
  () => readAnimationGltfMorph({ ...input, buffers: [bad] }),
  /within accessor count/,
);
const root = mkdtempSync(join('artifacts', 'p51-morph-import-'));
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      checks: [
        'sparse vertex identity',
        'node/mesh/zero default precedence',
        'multiple cubic scalar channels',
        'per-second to per-tick tangents',
        'signed weights',
        'strict binary/semantic failures',
      ],
      limitations: [
        'Conversion adapter only; project import service and rendering are not yet connected.',
      ],
    },
    null,
    2,
  ),
);
console.log(`Morph import adapter passed: ${root}`);
