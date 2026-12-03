import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { planAnimationGlb } from '../studio/animation/animation-glb-plan.ts';
const original = readGlbContainer(readFileSync(process.argv[2]));
const doc = original.document;
const meshes = doc.meshes as {
  weights: number[];
  extras?: { targetNames: string[] };
  primitives: { targets: object[] }[];
}[];
const accessors = doc.accessors as Record<string, unknown>[],
  views = doc.bufferViews as object[];
const animations = doc.animations as { samplers: { output: number }[] }[];
meshes[0].primitives[0].targets.push(
  structuredClone(meshes[0].primitives[0].targets[0]),
);
meshes[0].weights = [0, 0.3];
meshes[0].extras = { targetNames: ['Smile', 'Squint'] };
const binary = Buffer.concat([original.binary!, Buffer.alloc(16)]);
const values = [0, 0, 1, 0.5],
  offset = original.binary!.length;
values.forEach((v, i) => binary.writeFloatLE(v, offset + 4 * i));
views.push({ buffer: 0, byteOffset: offset, byteLength: 16 });
accessors.push({
  bufferView: views.length - 1,
  componentType: 5126,
  count: 4,
  type: 'SCALAR',
});
animations[0].samplers[0].output = accessors.length - 1;
(doc.buffers as { byteLength: number }[])[0].byteLength = binary.length;
function glb(document: object, bin: Buffer) {
  const json = Buffer.from(JSON.stringify(document)),
    padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const out = Buffer.alloc(28 + padded.length + bin.length);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(padded.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(out, 20);
  out.writeUInt32LE(bin.length, 20 + padded.length);
  out.writeUInt32LE(0x004e4942, 24 + padded.length);
  bin.copy(out, 28 + padded.length);
  return out;
}
const args = {
  importId: 'import:identity',
  animationId: 'animation:identity',
  meshResourceId: 'mesh:identity',
  ticksPerSecond: 60,
};
const first = planAnimationGlb({ ...args, bytes: glb(doc, binary) });
assert(first.result && first.identity.mapping);
const reordered = structuredClone(doc),
  nextBinary = Buffer.from(binary);
const changed = (reordered.meshes as typeof meshes)[0];
changed.primitives[0].targets.reverse();
changed.weights.reverse();
changed.extras!.targetNames.reverse();
[0, 0, 0.5, 1].forEach((v, i) => nextBinary.writeFloatLE(v, offset + 4 * i));
const second = planAnimationGlb({
  ...args,
  bytes: glb(reordered, nextBinary),
  previous: first.identity.mapping,
});
assert(
  second.result && second.identity.mapping,
  JSON.stringify(second.identity),
);
const a = [...first.result.morphs.values()][0],
  b = [...second.result.morphs.values()][0];
for (const target of a.targets) {
  const matched = b.targets.find((t) => t.name === target.name)!;
  assert.equal(matched.id, target.id);
  assert.deepEqual(matched.deltas, target.deltas);
  assert.equal(matched.defaultWeight, target.defaultWeight);
  assert.deepEqual(
    b.tracks.find((t) => t.targetId === target.id),
    a.tracks.find((t) => t.targetId === target.id),
  );
}
assert.deepEqual(second.result.source, first.result.source);
assert.deepEqual(second.identity.removedIds, []);
assert(!JSON.stringify(second.result.source).includes('import-temporary'));
assert(!JSON.stringify(b).includes('import-temporary'));
console.log(
  'PASS morph target reorder: semantic targets, weights, key IDs, clip identity, source and vertices preserved.',
);
