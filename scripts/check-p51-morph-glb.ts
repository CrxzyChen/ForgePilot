import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { importAnimationGlb } from '../studio/animation/animation-glb-import.ts';
import { parseAnimationMorph } from '../studio/animation/animation-morph-parser.ts';
import { deformAnimationMorph, sampleAnimationMorphWeights } from '../studio/animation/animation-morph.ts';
import { parseAnimationInstance } from '../studio/animation/animation-instance.ts';
import { skinAnimationPositions } from '../studio/animation/animation-skinning.ts';
import { sampleAnimationNodeMeshTransform } from '../studio/animation/animation-node-mesh.ts';
import { transformAnimationPoint } from '../studio/engine-math/animation-math.ts';
import { planAnimationGlb } from '../studio/animation/animation-glb-plan.ts';
import { planAnimationModel } from '../studio/animation/animation-model-plan.ts';
import { animationMorphAddress, mergeAnimationImportMorphs } from '../studio/animation/animation-morph-reimport.ts';
import { createHash } from 'node:crypto';
const unskinned = process.argv.includes('--unskinned');
// Original analytic GLB, full binary import: one skinned triangle and one expression.
const chunks: Buffer[] = [],
  accessors: Record<string, unknown>[] = [],
  bufferViews: object[] = [];
let offset = 0;
function add(
  type: string,
  width: number,
  values: number[],
  byte = false,
  bounds?: object,
) {
  const data = Buffer.alloc(
    Math.ceil((values.length * (byte ? 1 : 4)) / 4) * 4,
  );
  values.forEach((v, i) =>
    byte ? data.writeUInt8(v, i) : data.writeFloatLE(v, i * 4),
  );
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length });
  chunks.push(data);
  offset += data.length;
  accessors.push({
    bufferView: bufferViews.length - 1,
    componentType: byte ? 5121 : 5126,
    count: values.length / width,
    type,
    ...bounds,
  });
  return accessors.length - 1;
}
const p = add('VEC3', 3, [1, 0, 0, 0, 1, 0, 0, 0, 0], false, {
  min: [0, 0, 0],
  max: [1, 1, 0],
});
const n = add('VEC3', 3, [0, 0, 1, 0, 0, 1, 0, 0, 1]);
const j = add('VEC4', 4, Array(12).fill(0), true);
const w = add('VEC4', 4, [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
const ibm = add('MAT4', 16, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const time = add('SCALAR', 1, [0, 1], false, { min: [0], max: [1] });
const weight = add('SCALAR', 1, [0, 1]);
const delta = add('VEC3', 3, [1, 0, 0, 0, 0, 0, 0, 0, 0]);
const binary = Buffer.concat(chunks);
const document = {
  asset: { version: '2.0', generator: 'ForgePilot original morph fixture' },
  scene: 0,
  scenes: [{ nodes: [0, 1] }],
  nodes: [
    { name: 'Joint', rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2] },
    { name: 'Face', mesh: 0, skin: 0 },
  ],
  skins: [{ joints: [0], inverseBindMatrices: ibm }],
  meshes: [
    {
      weights: [0.2],
      primitives: [
        {
          attributes: { POSITION: p, NORMAL: n, JOINTS_0: j, WEIGHTS_0: w },
          targets: [{ POSITION: delta }],
        },
      ],
    },
  ],
  animations: [
    {
      samplers: [{ input: time, output: weight, interpolation: 'LINEAR' }],
      channels: [{ sampler: 0, target: { node: 1, path: 'weights' } }],
    },
  ],
  buffers: [{ byteLength: binary.length }],
  bufferViews,
  accessors,
};
function glb(doc: object) {
  const json = Buffer.from(JSON.stringify(doc)),
    padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const out = Buffer.alloc(28 + padded.length + binary.length);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(padded.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(out, 20);
  out.writeUInt32LE(binary.length, 20 + padded.length);
  out.writeUInt32LE(0x004e4942, 24 + padded.length);
  binary.copy(out, 28 + padded.length);
  return out;
}
const part = {
  nodeIndex: 1,
  primitiveIndex: 0,
  skinId: 'skin:face',
  meshResourceId: 'model:face',
  meshPartId: 'part:face',
  vertexIds: ['vertex:a', 'vertex:b', 'vertex:c'],
  morphTargets: [{ id: 'morph-target:smile', name: 'Smile' }],
};
const input = {
  bytes: glb(document),
  animationId: 'animation:face',
  ticksPerSecond: 60,
  nodeIds: new Map([
    [0, 'node:joint'],
    [1, 'node:face'],
  ]),
  skeletonIds: new Map([[0, 'skeleton:face']]),
  clipIds: new Map([[0, 'clip:expression']]),
  parts: [part],
};
const plainDocument = JSON.parse(JSON.stringify(document));
delete plainDocument.skins;
delete plainDocument.nodes[1].skin;
plainDocument.nodes[0].children = [1];
plainDocument.scenes[0].nodes = [0];
delete plainDocument.meshes[0].primitives[0].attributes.JOINTS_0;
delete plainDocument.meshes[0].primitives[0].attributes.WEIGHTS_0;
const { skinId: _skinId, ...plainPart } = part;
const bindingId = unskinned ? 'mesh-binding:face' : part.skinId;
const actualInput = unskinned
  ? {
      ...input,
      bytes: glb(plainDocument),
      skeletonIds: new Map<number, string>(),
      parts: [{ ...plainPart, meshBindingId: bindingId }],
    }
  : input;
const imported = importAnimationGlb(actualInput);
assert.equal(imported.source.schemaVersion, unskinned ? '1.3.0' : '1.2.0');
if (unskinned) {
  assert.equal(imported.source.skins.length, 0);
  assert.equal(imported.source.skeletons.length, 0);
  assert.equal(imported.source.meshes?.length, 1);
  const planInput = {
    bytes: actualInput.bytes,
    importId: 'import:plain-face',
    animationId: 'animation:face',
    ticksPerSecond: 60,
    meshResourceId: part.meshResourceId,
  };
  const planned = planAnimationGlb(planInput);
  assert.ok(planned.result);
  assert.ok(planned.identity.mapping);
  const rebuilt = planAnimationGlb({
    ...planInput,
    previous: planned.identity.mapping,
  });
  assert.deepEqual(rebuilt.result?.source, planned.result.source);
  const model = planAnimationModel({
    imported: planned.result,
    modelId: 'model:plain-face',
    name: 'Original unskinned triangle',
  });
  assert.deepEqual(model.limitations, []);
  assert.equal(model.model?.parts.length, 1);
  const modelText = JSON.stringify(model.model);
  const meshBinding = planned.result.source.meshes![0];
  const expression = planned.result.morphs.get(meshBinding.id)!;
  const address = animationMorphAddress(planInput.importId, meshBinding.id);
  const local = {
    schemaVersion: '1.0.0',
    id: address.id,
    animationId: planInput.animationId,
    meshResourceId: meshBinding.meshResourceId,
    meshPartId: meshBinding.meshPartId,
    meshSourceHash: createHash('sha256').update(modelText).digest('hex'),
    ...structuredClone(expression),
  };
  local.tracks[0].keys[1].value = 1.5;
  const incoming = structuredClone(planned.result);
  incoming.morphs.get(meshBinding.id)!.targets[0].defaultWeight = 0.4;
  const mergeInput = {
    importId: planInput.importId,
    base: planned.result,
    incoming,
    localSource: planned.result.source,
    finalSource: incoming.source,
    baseModel: modelText,
    localModel: modelText,
    incomingModel: modelText,
    finalModel: modelText,
    read: (path: string) =>
      path === address.path ? Buffer.from(JSON.stringify(local)) : null,
  };
  const merged = mergeAnimationImportMorphs(mergeInput);
  assert.deepEqual(merged.conflicts, []);
  assert.equal(merged.resources![meshBinding.id].targets[0].defaultWeight, 0.4);
  assert.equal(merged.resources![meshBinding.id].tracks[0].keys[1].value, 1.5);
  local.targets[0].defaultWeight = 0.8;
  const conflict = mergeAnimationImportMorphs(mergeInput);
  assert.equal(conflict.resources, null);
  assert.ok(conflict.conflicts.some((c) => c.path.endsWith('/defaultWeight')));
}
assert.equal(imported.source.clips[0].durationTicks, 60);
assert.deepEqual(imported.source.clips[0].tracks, []);
assert.equal(imported.morphs.size, 1);
const mesh = {
  resourceId: part.meshResourceId,
  partId: part.meshPartId,
  sourceHash: 'a'.repeat(64),
  vertexIds: part.vertexIds,
};
const morph = parseAnimationMorph(
  JSON.stringify({
    schemaVersion: '1.0.0',
    id: 'morph-set:face',
    animationId: imported.source.animationId,
    meshResourceId: mesh.resourceId,
    meshPartId: mesh.partId,
    meshSourceHash: mesh.sourceHash,
    ...imported.morphs.get(bindingId),
  }),
  imported.source,
  mesh,
);
const state = parseAnimationInstance(
  JSON.stringify({
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:face',
    animationId: imported.source.animationId,
    clipId: 'clip:expression',
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: false,
  }),
  imported.source,
);
const positions = imported.positions.get(bindingId)!;
for (let tick = 0; tick <= 60; tick++) {
  const sampled = sampleAnimationMorphWeights(
    morph,
    imported.source,
    state,
    tick,
  );
  const vertices = deformAnimationMorph(
    morph,
    [...positions].map(([id, position]) => ({ id, position })),
    sampled.weights,
  );
  const skinned = unskinned
    ? new Map(
        vertices.map((v) => [
          v.id,
          transformAnimationPoint(
            sampleAnimationNodeMeshTransform(
              imported.source,
              bindingId,
              part.meshResourceId,
              part.meshPartId,
              state,
              tick,
            ),
            v.position,
          ),
        ]),
      )
    : skinAnimationPositions(
        imported.source,
        part.skinId,
        new Map(vertices.map((v) => [v.id, v.position])),
      );
  const actual = skinned.get('vertex:a')!;
  assert.ok(Math.abs(actual[0]) < 1e-12);
  assert.ok(Math.abs(actual[1] - (1 + tick / 60)) < 1e-12);
}
assert.throws(
  () =>
    importAnimationGlb({
      ...actualInput,
      parts: [{ ...actualInput.parts[0], morphTargets: undefined }],
    }),
  /morph/i,
);
assert.throws(
  () =>
    importAnimationGlb({
      ...actualInput,
      parts: [{ ...actualInput.parts[0], morphTargets: [] }],
    }),
  /mapping/,
);
const root = mkdtempSync(
  join('artifacts', unskinned ? 'p51-unskinned-glb-' : 'p51-morph-glb-'),
);
writeFileSync(join(root, 'original-expression.glb'), actualInput.bytes);
writeFileSync(
  join(root, 'source.animation.json'),
  JSON.stringify(imported.source, null, 2),
);
writeFileSync(join(root, 'morph.json'), JSON.stringify(morph, null, 2));
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      unskinned,
      frames: 61,
      provenance:
        'Original mathematical triangle authored in scripts/check-p51-morph-glb.ts',
      checks: [
        'actual GLB byte decode',
        'pure morph clip duration/versioned source',
        'stable vertex/target IDs',
        unskinned
          ? 'morph before parent node rotation; stable identity and editable model link'
          : 'morph before 90-degree skin rotation',
      ],
      limitations: [
        'Core GLB importer only. Project transaction and render integration pending.',
      ],
    },
    null,
    2,
  ),
);
console.log(`PASS actual GLB morph import and deformation order: ${root}`);
