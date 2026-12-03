import assert from 'node:assert/strict';
import { inspectStaticGltfMaterial } from '../studio/model/model-gltf-material.ts';
import { normalizeObjSource } from '../studio/model/model-obj-normalize.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';

const encode = (text: string) => new TextEncoder().encode(text);
const objFiles = new Map([
  [
    'source.obj',
    encode(
      'mtllib source.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvn 0 0 1\nusemtl Paint\nf 1//1 2//1 3//1',
    ),
  ],
  ['source.mtl', encode('newmtl Paint\nKd .2 .3 .4')],
]);
const obj = normalizeObjSource('source.obj', objFiles, {
  metersPerUnit: 1,
  upAxis: 'Y',
  missingNormals: 'reject',
});
const document = obj.document;
(document.buffers as { uri?: string }[])[0].uri = 'model.bin';
const material = (document.materials as Record<string, unknown>[])[0];
material.pbrMetallicRoughness = { metallicFactor: 0.8, roughnessFactor: 0.3 };
const input = {
  importId: 'import:standard-pbr',
  sourcePath: 'model.gltf',
  inspectorExecutable: '',
  files: new Map([
    ['model.gltf', encode(JSON.stringify(document))],
    ['model.bin', obj.buffers[0]],
  ]),
};
const current = planGltfImport(input);
const legacy = planGltfImport({ ...input, standardPbr: false });
assert(current.document);
assert.deepEqual(current.document.materials[0].pbr, {
  metallic: 0.8,
  roughness: 0.3,
});
assert.equal(legacy.document, null);
assert(legacy.report.blockingLimitations.includes('METALLIC_ROUGHNESS'));
const lossy = planGltfImport({ ...input, materialPolicy: 'base-color-only' });
assert(lossy.document);
assert.equal(lossy.document.materials[0].pbr, undefined);
assert(lossy.report.conversions.includes('BASE_COLOR_ONLY:METALLIC_ROUGHNESS'));
assert.equal(lossy.report.sourceHash, current.report.sourceHash);
assert.equal(current.report.sourceHash, legacy.report.sourceHash);
assert.deepEqual(planGltfImport(input), current);
const objPlan = planGltfImport({
  ...input,
  sourcePath: 'source.obj',
  files: objFiles,
  objSettings: { metersPerUnit: 1, upAxis: 'Y' },
});
assert(objPlan.document);
assert.equal(objPlan.document.materials[0].pbr, undefined);

for (const [metallic, roughness] of [
  [1, 1],
  [0, 0],
  [0, 1],
  [0.7, 0.2],
]) {
  const pbr = { metallicFactor: metallic, roughnessFactor: roughness };
  const parsed = inspectStaticGltfMaterial(
    { materials: [{ pbrMetallicRoughness: pbr }] },
    0,
  );
  assert.equal(parsed.requiresConversion, false);
  assert.deepEqual(parsed.pbr, { metallic, roughness });
}
assert.deepEqual(inspectStaticGltfMaterial({}).pbr, {
  metallic: 1,
  roughness: 1,
});
const texture = { index: 0, texCoord: 0 };
const mapped = {
  materials: [
    {
      pbrMetallicRoughness: {
        baseColorTexture: texture,
        metallicRoughnessTexture: texture,
      },
      normalTexture: { ...texture, scale: 0.7 },
      occlusionTexture: { ...texture, strength: 0.5 },
      emissiveTexture: texture,
      emissiveFactor: [0.2, 0.3, 0.4],
    },
  ],
  textures: [{ source: 0, sampler: 0 }],
  images: [{ uri: 'mapped.png', mimeType: 'image/png' }],
  samplers: [{ wrapS: 33071, wrapT: 33648, minFilter: 9987, magFilter: 9729 }],
};
const parsed = inspectStaticGltfMaterial(mapped, 0, { normalMaps: true });
assert.equal(parsed.requiresConversion, false);
for (const channel of [
  'baseColorTexture',
  'normalTexture',
  'metallicRoughnessTexture',
  'occlusionTexture',
  'emissiveTexture',
] as const) {
  assert.equal(parsed[channel]?.adapterImageIndex, 0);
  assert.deepEqual(parsed[channel]?.sampler, mapped.samplers[0]);
}
assert.equal(parsed.normalTexture?.scale, 0.7);
assert.equal(parsed.occlusionTexture?.strength, 0.5);
for (const bad of [-0.1, 1.1, NaN, Infinity, '1', null])
  for (const field of ['metallicFactor', 'roughnessFactor'])
    assert.throws(() =>
      inspectStaticGltfMaterial(
        { materials: [{ pbrMetallicRoughness: { [field]: bad } }] },
        0,
      ),
    );
for (const badTexture of [{ index: 9 }, { index: 0, texCoord: 1 }])
  assert.throws(() =>
    inspectStaticGltfMaterial(
      {
        ...mapped,
        materials: [
          { pbrMetallicRoughness: { metallicRoughnessTexture: badTexture } },
        ],
      },
      0,
    ),
  );
for (const marker of [{ version: 2 }, { version: 1, extra: true }])
  assert.throws(() =>
    inspectStaticGltfMaterial(
      { materials: [{ extras: { forgepilotPbr: marker } }] },
      0,
    ),
  );
assert.throws(() =>
  inspectStaticGltfMaterial(
    { ...mapped, extensionsRequired: ['KHR_unknown'] },
    0,
  ),
);
const native = {
  asset: { generator: 'forgepilot-glb/3' },
  materials: [
    {
      pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 },
      extras: { materialId: 'material:paint' },
    },
  ],
};
assert.equal(inspectStaticGltfMaterial(native, 0).pbr, undefined);
assert.equal(
  inspectStaticGltfMaterial({ ...native, asset: { generator: 'forgepilot-glb/4' } }, 0).pbr,
  undefined,
);
assert.equal(
  inspectStaticGltfMaterial({ ...native, asset: { generator: 'forgepilot-glb/5' } }, 0).pbr,
  undefined,
);
assert.equal(
  inspectStaticGltfMaterial({ ...native, asset: { generator: 'external' } }, 0)
    .pbr?.metallic,
  0,
);
const toon = {
  version: 1,
  threshold: 0.5,
  softness: 0,
  shadowColor: [0.2, 0.2, 0.2],
};
assert.equal(
  inspectStaticGltfMaterial(
    {
      materials: [{ ...native.materials[0], extras: { forgepilotToon: toon } }],
    },
    0,
  ).pbr,
  undefined,
);
assert.throws(() =>
  inspectStaticGltfMaterial(
    {
      materials: [
        { extras: { forgepilotToon: toon, forgepilotPbr: { version: 1 } } },
      ],
    },
    0,
  ),
);
console.log(
  'PASS standard PBR factors/maps/defaults, source integrity, explicit loss reporting, OBJ/native/Toon compatibility and invalid-input rejection.',
);
