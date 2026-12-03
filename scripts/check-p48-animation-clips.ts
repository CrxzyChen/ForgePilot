import assert from 'node:assert/strict';
import { readAnimationGltfClips } from '../studio/animation/animation-gltf-clips.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationTrack } from '../studio/animation/animation-sampler.ts';
import type { AnimationTrack } from '../studio/contracts/animation-source.ts';

const data: number[] = [];
const accessors: Record<string, unknown>[] = [];
const bufferViews: Record<string, unknown>[] = [];
function accessor(type: string, values: number[], width: number, time = false) {
  const index = accessors.length;
  bufferViews.push({
    buffer: 0,
    byteOffset: data.length * 4,
    byteLength: values.length * 4,
  });
  data.push(...values);
  accessors.push({
    bufferView: index,
    componentType: 5126,
    type,
    count: values.length / width,
    ...(time ? { min: [Math.min(...values)], max: [Math.max(...values)] } : {}),
  });
  return index;
}
const times = accessor('SCALAR', [0, 2], 1, true);
const translation = accessor('VEC3', [0, 0, 0, 4, 0, 0], 3);
const rotation = accessor('VEC4', [0, 0, 0, 1, 0, 0, 1, 0], 4);
const cubic = accessor(
  'VEC3',
  [0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0],
  3,
);
const late = accessor('SCALAR', [0.25, 1.75], 1, true);
const scale = accessor('VEC3', [1, 1, 1, 2, 2, 2], 3);
const singleTime = accessor('SCALAR', [0], 1, true);
const singleValue = accessor('VEC3', [3, 2, 1], 3);
const bytes = new Uint8Array(data.length * 4);
data.forEach((value, index) =>
  new DataView(bytes.buffer).setFloat32(index * 4, value, true),
);
const document = {
  nodes: [{}, {}, {}],
  buffers: [{ byteLength: bytes.length }],
  bufferViews,
  accessors,
  animations: [
    {
      samplers: [
        { input: times, output: translation, interpolation: 'LINEAR' },
        { input: times, output: rotation, interpolation: 'LINEAR' },
        { input: times, output: cubic, interpolation: 'CUBICSPLINE' },
        { input: late, output: scale, interpolation: 'STEP' },
      ],
      channels: [
        { sampler: 0, target: { node: 0, path: 'translation' } },
        { sampler: 1, target: { node: 0, path: 'rotation' } },
        { sampler: 2, target: { node: 1, path: 'translation' } },
        { sampler: 3, target: { node: 2, path: 'scale' } },
      ],
    },
  ],
};
const nodeTargets = new Map<number, AnimationTrack['target'][]>([
  [0, [{ kind: 'bone', id: 'bone:root' }]],
  [1, [{ kind: 'node', id: 'node:curve' }]],
  [2, [{ kind: 'node', id: 'node:marker' }]],
]);
const input = {
  document,
  buffers: [bytes],
  ticksPerSecond: 60,
  clipIds: new Map([[0, 'clip:test']]),
  nodeTargets,
};
const result = readAnimationGltfClips(input);
assert.deepEqual(result.conversions, []);
const clip = result.clips[0];
assert.equal(clip.durationTicks, 120);
const fractional = readAnimationGltfClips({ ...input, ticksPerSecond: 59 });
assert.deepEqual(
  fractional.clips[0].tracks[3].keys.map((key) => key.tick),
  [14.75, 103.25],
);
assert.deepEqual(
  sampleAnimationTrack(fractional.clips[0].tracks[2], 59),
  [3, 0, 0],
);
assert.deepEqual(sampleAnimationTrack(clip.tracks[0], 60), [2, 0, 0]);
const q = sampleAnimationTrack(clip.tracks[1], 60);
assert.ok(Math.abs(q[2] - Math.SQRT1_2) < 1e-12);
assert.deepEqual(sampleAnimationTrack(clip.tracks[2], 60), [3, 0, 0]);
assert.deepEqual(sampleAnimationTrack(clip.tracks[3], 0), [1, 1, 1]);
assert.deepEqual(sampleAnimationTrack(clip.tracks[3], 105), [2, 2, 2]);
const pose = {
  translation: [0, 0, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
};
const source = parseAnimationSource(
  JSON.stringify({
    schemaVersion: '1.0.0',
    animationId: 'animation:imported',
    ticksPerSecond: 60,
    nodes: [
      { id: 'node:curve', parentId: null, pose },
      { id: 'node:marker', parentId: null, pose },
    ],
    skeletons: [
      {
        id: 'skeleton:test',
        bones: [{ id: 'bone:root', parentId: null, pose }],
      },
    ],
    skins: [],
    clips: result.clips,
  }),
);
assert.deepEqual(JSON.parse(JSON.stringify(source.clips)), result.clips);
const reordered = structuredClone(document);
reordered.animations[0].channels.reverse();
assert.deepEqual(
  readAnimationGltfClips({
    ...input,
    document: reordered,
  }).clips[0].tracks.toSorted((a, b) => a.id.localeCompare(b.id)),
  clip.tracks.toSorted((a, b) => a.id.localeCompare(b.id)),
);
const expanded = new Map(nodeTargets);
expanded.set(0, [
  ...nodeTargets.get(0)!,
  { kind: 'bone', id: 'bone:second-instance' },
]);
assert.equal(
  readAnimationGltfClips({ ...input, nodeTargets: expanded }).clips[0].tracks
    .length,
  6,
);
const constant = structuredClone(document);
constant.animations[0] = {
  samplers: [{ input: singleTime, output: singleValue, interpolation: 'STEP' }],
  channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }],
};
assert.equal(
  readAnimationGltfClips({ ...input, document: constant }).clips[0]
    .durationTicks,
  1,
);
assert.match(
  readAnimationGltfClips({ ...input, document: constant }).conversions[0],
  /PADDED_ZERO_DURATION/u,
);
let rejected = 0;
function reject(mutate: (copy: typeof document) => void) {
  const copy = structuredClone(document);
  mutate(copy);
  assert.throws(() => readAnimationGltfClips({ ...input, document: copy }));
  rejected++;
}
reject((d) => {
  d.animations[0].channels[0].target.path = 'weights';
});
reject((d) => {
  d.animations[0].channels[0].target.node = 99;
});
reject((d) => {
  d.animations[0].channels[0].sampler = 99;
});
reject((d) => {
  d.animations[0].channels.push(d.animations[0].channels[0]);
});
reject((d) => {
  d.animations[0].samplers[0].interpolation = 'UNKNOWN';
});
reject((d) => {
  d.animations[0].samplers[0].output = cubic;
});
reject((d) => {
  d.animations[0].samplers[2].input = singleTime;
});
assert.throws(() =>
  readAnimationGltfClips({ ...input, nodeTargets: new Map() }),
);
assert.throws(() => readAnimationGltfClips({ ...input, ticksPerSecond: 0 }));
assert.throws(() => readAnimationGltfClips({ ...input, clipIds: new Map() }));
console.log(
  `PASS P48 clip conversion: linear/slerp/step/cubic derivative units, semantic identities, source validation/reopen, target expansion, constant pose, ${rejected + 3} rejected inputs.`,
);
