import assert from 'node:assert/strict';
import { inspectStaticGltfMaterial } from '../studio/model/model-gltf-material.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';
const doc = {
  materials: [
    {
      name: 'Paint',
      pbrMetallicRoughness: {
        baseColorFactor: [0.2, 0.3, 0.4, 1],
        metallicFactor: 0,
        roughnessFactor: 1,
        baseColorTexture: { index: 0 },
      },
    },
  ],
  textures: [{ source: 0, sampler: 0 }],
  images: [{ uri: 'paint.png', mimeType: 'image/png' }],
  samplers: [{ wrapS: 33071, wrapT: 33648, minFilter: 9987, magFilter: 9729 }],
};
const result = inspectStaticGltfMaterial(doc, 0);
const normalDoc = {
  ...doc,
  materials: [
    { ...doc.materials[0], normalTexture: { index: 0, scale: 0.75 } },
  ],
};
assert(
  inspectStaticGltfMaterial(normalDoc, 0).limitations.includes(
    'NORMAL_TEXTURE',
  ),
);
const normalEnabled = inspectStaticGltfMaterial(normalDoc, 0, {
  normalMaps: true,
});
assert.equal(normalEnabled.requiresConversion, false);
assert.equal(normalEnabled.normalTexture?.scale, 0.75);
assert.equal(normalEnabled.normalTexture?.sampler.wrapT, 33648);
for (const normalTexture of [
  { index: 0, scale: -1 },
  { index: 0, scale: 4.1 },
  { index: 0, scale: '1' },
  { index: 0, texCoord: 1 },
])
  assert.throws(
    () =>
      inspectStaticGltfMaterial(
        { ...doc, materials: [{ ...doc.materials[0], normalTexture }] },
        0,
        { normalMaps: true },
      ),
    /Normal texture/,
  );
assert.deepEqual(result.baseColor, [0.2, 0.3, 0.4, 1]);
assert.equal(result.requiresConversion, false);
const toonImport = inspectStaticGltfMaterial(
  {
    ...doc,
    materials: [
      {
        ...doc.materials[0],
        extras: {
          forgepilotToon: {
            version: 1,
            threshold: 0.5,
            softness: 0,
            shadowColor: [0.2, 0.2, 0.2],
          },
        },
      },
    ],
  },
  0,
);
assert.equal(toonImport.requiresConversion, false);
assert.deepEqual(toonImport.toon, {
  threshold: 0.5,
  softness: 0,
  shadowColor: [0.2, 0.2, 0.2],
});
assert.throws(() =>
  inspectStaticGltfMaterial(
    {
      ...doc,
      materials: [
        {
          ...doc.materials[0],
          extras: {
            forgepilotToon: {
              version: 2,
              threshold: 0.5,
              softness: 0,
              shadowColor: [0.2, 0.2, 0.2],
            },
          },
        },
      ],
    },
    0,
  ),
);
assert.equal(result.baseColorTexture?.adapterImageIndex, 0);
assert.equal(result.baseColorTexture?.sampler.wrapT, 33648);
// Preserve the original /1 admission assertion alongside current PBR defaults.
const defaults = inspectStaticGltfMaterial({}, undefined, {
  standardPbr: false,
});
assert.deepEqual(inspectStaticGltfMaterial({}).pbr, {
  metallic: 1,
  roughness: 1,
});
const masked = inspectStaticGltfMaterial(
  { ...doc, materials: [{ ...doc.materials[0], alphaMode: 'MASK' }] },
  0,
);
assert.equal(masked.requiresConversion, false);
assert.equal(masked.alphaCutoff, 0.5);
assert.equal(
  inspectStaticGltfMaterial(
    {
      ...doc,
      materials: [{ ...doc.materials[0], alphaMode: 'MASK', alphaCutoff: 2 }],
    },
    0,
  ).requiresConversion,
  true,
);
assert.deepEqual(defaults.baseColor, [1, 1, 1, 1]);
assert(defaults.limitations.includes('METALLIC_ROUGHNESS'));
const changed = {
  ...doc,
  materials: [
    {
      ...doc.materials[0],
      alphaMode: 'BLEND',
      normalTexture: { index: 0 },
      emissiveFactor: [1, 0, 0],
    },
  ],
};
assert.deepEqual(inspectStaticGltfMaterial(changed, 0).limitations, [
  'NORMAL_TEXTURE',
]);
assert.deepEqual(
  inspectStaticGltfMaterial(changed, 0).emissiveFactor,
  [1, 0, 0],
);
const emissionTexture = inspectStaticGltfMaterial(
  {
    ...changed,
    materials: [{ ...changed.materials[0], emissiveTexture: { index: 0 } }],
  },
  0,
);
assert(!emissionTexture.limitations.includes('EMISSIVE'));
assert.equal(emissionTexture.emissiveTexture?.adapterImageIndex, 0);
assert(
  inspectStaticGltfMaterial(
    {
      ...changed,
      materials: [
        { ...changed.materials[0], emissiveTexture: { index: 0, texCoord: 1 } },
      ],
    },
    0,
  ).limitations.includes('EMISSIVE_UV_SET'),
);
const reject = (input: Record<string, unknown>) =>
  assert.throws(
    () => inspectStaticGltfMaterial(input, 0),
    (error: unknown) => error instanceof ModelDocumentError,
  );
for (const material of [
  { alphaMode: 'other' },
  { doubleSided: null },
  { pbrMetallicRoughness: { metallicFactor: NaN } },
  { pbrMetallicRoughness: { baseColorFactor: [1, 2, 1, 1] } },
  { normalTexture: { index: 9 } },
])
  reject({ ...doc, materials: [material] });
for (const image of [
  { uri: 'a', bufferView: 0 },
  { bufferView: 0 },
  { uri: 4 },
  { uri: 'x', mimeType: 'image/webp' },
])
  reject({ ...doc, images: [image], bufferViews: [{}] });
reject({ ...doc, extensionsRequired: ['KHR_unknown'] });
reject({ ...doc, samplers: [{ magFilter: 0 }] });
reject({ ...doc, textures: [{ source: 9 }] });
const embedded = {
  ...doc,
  images: [{ bufferView: 0, mimeType: 'image/jpeg' }],
  bufferViews: [{}],
};
assert.equal(inspectStaticGltfMaterial(embedded, 0).requiresConversion, false);
const uv1 = structuredClone(doc) as Record<string, unknown>;
uv1.materials = [
  {
    pbrMetallicRoughness: {
      metallicFactor: 0,
      baseColorTexture: { index: 0, texCoord: 1 },
    },
  },
];
assert(
  inspectStaticGltfMaterial(uv1, 0).limitations.includes('BASE_COLOR_UV_SET'),
);
console.log(
  'PASS base-color material/texture inspection, defaults, sampler validation, required-extension rejection and explicit fidelity limitations. Image decoding and renderer integration remain pending.',
);
