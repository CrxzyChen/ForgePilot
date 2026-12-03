import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { modelPng } from './fixtures/model-png.ts';
import { readStaticGltfImages } from '../studio/model/model-gltf-image.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { readStaticGltfDocument } from '../studio/model/model-gltf-document.ts';
import { resolveGltfSource } from '../studio/model/model-gltf-source.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { applyImportOverrides } from '../studio/model/model-import-overrides.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';
import { readStaticGltfAccessor } from '../studio/model/model-gltf-accessor.ts';
import { readStaticGltfPrimitive } from '../studio/model/model-gltf-primitive.ts';
import { readStaticGltfHierarchy } from '../studio/model/model-gltf-hierarchy.ts';
import { inspectStaticGltfMaterial } from '../studio/model/model-gltf-material.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import type { ModelRecipe } from '../studio/model/model-types.ts';

const recipe: ModelRecipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:desk',
  name: '桌子',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:wood', name: 'Wood', baseColor: [0.3, 0.2, 0.1, 1] },
  ],
  parts: [
    {
      id: 'part:top',
      name: '桌面',
      parentId: null,
      materialId: 'material:wood',
      geometry: { kind: 'box', size: [2, 0.1, 1] },
      transform: {
        translation: [0, 1, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      array: { instanceIds: ['part:top-copy'], step: [3, 0, 0] },
    },
  ],
};
const source = JSON.stringify(recipe);
const result = exportModelGlb(source);
assert.deepEqual(exportModelGlb(source).bytes, result.bytes);
assert.equal(
  result.sha256,
  createHash('sha256').update(result.bytes).digest('hex'),
);
assert.equal(
  result.sourceHash,
  createHash('sha256').update(source).digest('hex'),
);
const bytes = result.bytes;
assert.equal(bytes.readUInt32LE(0), 0x46546c67);
assert.equal(bytes.readUInt32LE(4), 2);
assert.equal(bytes.readUInt32LE(8), bytes.length);
assert.equal(bytes.readUInt32LE(16), 0x4e4f534a);
const jsonLength = bytes.readUInt32LE(12);
assert.equal(jsonLength % 4, 0);
const doc = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
const binaryHeader = 20 + jsonLength;
const decoded = readGlbContainer(bytes);
const decodedHierarchy = readStaticGltfHierarchy(decoded.document);
const decodedMaterial = inspectStaticGltfMaterial(decoded.document, 0);
assert.deepEqual(decodedMaterial.baseColor, recipe.materials[0].baseColor);
assert.equal(decodedMaterial.requiresConversion, false);
assert.equal(decodedHierarchy.nodes.length, 2);
assert.deepEqual(
  decodedHierarchy.nodes.map((node) => node.adapterMeshIndex),
  [0, 1],
);
assert.deepEqual(decoded.document, doc);
assert.deepEqual(decoded.binary, bytes.subarray(binaryHeader + 8));
assert.equal(bytes.readUInt32LE(binaryHeader + 4), 0x004e4942);
assert.equal(bytes.readUInt32LE(binaryHeader), doc.buffers[0].byteLength);
assert.equal(binaryHeader + 8 + doc.buffers[0].byteLength, bytes.length);
assert.equal(doc.buffers[0].uri, undefined);
assert.equal(doc.nodes.length, 2);
assert.equal(doc.nodes[1].extras.partId, 'part:top-copy');
assert.equal(doc.nodes[1].extras.sourcePartId, 'part:top');
assert.equal(doc.nodes[0].name, '桌面');
assert.equal(doc.nodes[0].matrix, undefined);
assert.deepEqual(
  doc.materials[0].pbrMetallicRoughness.baseColorFactor,
  recipe.materials[0].baseColor,
);
const geometry = buildModelArtifact(source).geometry;
const readAccessor = (index: number, width: number, integer = false) => {
  const a = doc.accessors[index],
    view = doc.bufferViews[a.bufferView];
  assert.equal(view.byteOffset % 4, 0);
  assert.equal(view.byteLength, a.count * width * 4);
  assert(view.byteOffset + view.byteLength <= doc.buffers[0].byteLength);
  assert.equal(a.componentType, integer ? 5125 : 5126);
  return Array.from({ length: a.count * width }, (_, i) =>
    integer
      ? bytes.readUInt32LE(binaryHeader + 8 + view.byteOffset + i * 4)
      : bytes.readFloatLE(binaryHeader + 8 + view.byteOffset + i * 4),
  );
};
for (const [index, mesh] of geometry.meshes.entries()) {
  const p = doc.meshes[index].primitives[0];
  const decodedMesh = readStaticGltfPrimitive(
    decoded.document,
    [decoded.binary!],
    p,
  );
  assert.deepEqual(decodedMesh.positions, mesh.positions.map(Math.fround));
  assert.deepEqual(decodedMesh.normals, mesh.normals.map(Math.fround));
  assert.deepEqual(decodedMesh.uvs, mesh.uvs.map(Math.fround));
  assert.deepEqual(decodedMesh.indices, mesh.indices);
  assert.equal(p.mode, 4);
  assert.deepEqual(
    readAccessor(p.attributes.POSITION, 3),
    mesh.positions.map(Math.fround),
  );
  assert.deepEqual(
    readAccessor(p.attributes.NORMAL, 3),
    mesh.normals.map(Math.fround),
  );
  assert.deepEqual(
    readAccessor(p.attributes.TEXCOORD_0, 2),
    mesh.uvs.map(Math.fround),
  );
  assert.deepEqual(readAccessor(p.indices, 1, true), mesh.indices);
  for (const [accessor, usage, expected] of [
    [p.attributes.POSITION, 'position', mesh.positions.map(Math.fround)],
    [p.attributes.NORMAL, 'normal', mesh.normals.map(Math.fround)],
    [p.attributes.TEXCOORD_0, 'uv0', mesh.uvs.map(Math.fround)],
    [p.indices, 'indices', mesh.indices],
  ] as const) {
    assert.deepEqual(
      readStaticGltfAccessor(
        decoded.document,
        [decoded.binary!],
        accessor,
        usage,
      ).values,
      expected,
    );
  }
  const a = doc.accessors[p.attributes.POSITION];
  assert.deepEqual(a.min, mesh.bounds.min.map(Math.fround));
  assert.deepEqual(a.max, mesh.bounds.max.map(Math.fround));
}
assert.throws(
  () => exportModelGlb(JSON.stringify({ ...recipe, parts: [] })),
  /empty model/,
);
const transparent = structuredClone(recipe);
transparent.materials[0].baseColor[3] = 0.5;
assert.throws(
  () => exportModelGlb(JSON.stringify(transparent)),
  /opaque materials/,
);
assert.equal(JSON.stringify(recipe), source);
const validator = createRequire(import.meta.url)('gltf-validator') as {
  version(): string;
  validateBytes(
    bytes: Uint8Array,
    options: { writeTimestamp: boolean; maxIssues: number },
  ): Promise<{
    issues: { numErrors: number; numWarnings: number; messages: unknown[] };
  }>;
};
assert.equal(validator.version(), '2.0.0-dev.3.10');
for (const shape of [
  recipe.parts[0].geometry,
  { kind: 'plane', size: [1, 2] },
  { kind: 'sphere', radius: 0.5, segments: 20, rings: 11 },
  { kind: 'cylinder', radius: 0.5, height: 1, segments: 20 },
  {
    kind: 'extrusion',
    outline: [
      [0, 0],
      [2, 0],
      [2, 1],
      [1, 1],
      [1, 2],
      [0, 2],
    ],
    depth: 0.2,
  },
] as ModelRecipe['parts'][number]['geometry'][]) {
  const candidate = structuredClone(recipe);
  candidate.parts[0].geometry = shape;
  const output = exportModelGlb(JSON.stringify(candidate));
  const report = await validator.validateBytes(output.bytes, {
    writeTimestamp: false,
    maxIssues: 100,
  });
  assert.equal(
    report.issues.numErrors,
    0,
    `${shape.kind}: ${JSON.stringify(report.issues)}`,
  );
  assert.equal(
    report.issues.numWarnings,
    0,
    `${shape.kind}: ${JSON.stringify(report.issues)}`,
  );
}
const corrupted = Buffer.from(bytes);
const indexView =
  doc.bufferViews[
    doc.accessors[doc.meshes[0].primitives[0].indices].bufferView
  ];
corrupted.writeUInt32LE(0xfffffffe, binaryHeader + 8 + indexView.byteOffset);
const badReport = await validator.validateBytes(corrupted, {
  writeTimestamp: false,
  maxIssues: 100,
});
assert(
  badReport.issues.numErrors > 0,
  'Independent validator must detect out-of-range mesh indices',
);
const texturedSource = applyModelOperations(source, [
  {
    kind: 'material.set',
    material: {
      ...recipe.materials[0],
      baseColorTexture: { resourceId: 'texture:wood' },
    },
  },
]);
assert.equal(
  parseModelRecipe(texturedSource).materials[0].baseColorTexture?.resourceId,
  'texture:wood',
);
assert.throws(() => exportModelGlb(texturedSource), /Missing resolved texture/);
for (const binding of [
  null,
  { resourceId: '../wood.png' },
  { resourceId: 'texture:wood', path: 'wood.png' },
])
  assert.throws(() =>
    applyModelOperations(source, [
      {
        kind: 'material.set',
        material: { ...recipe.materials[0], baseColorTexture: binding },
      },
    ]),
  );
const pixels = modelPng(3, 255);
const textureInputs = {
  images: new Map([
    ['texture:wood', { bytes: pixels, mimeType: 'image/png' as const }],
  ]),
  inspectorExecutable: resolve(
    'target/debug',
    process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player',
  ),
};
const textured = exportModelGlb(texturedSource, textureInputs);
assert.deepEqual(
  exportModelGlb(texturedSource, textureInputs).bytes,
  textured.bytes,
);
const textureReport = await validator.validateBytes(textured.bytes, {
  writeTimestamp: false,
  maxIssues: 100,
});
assert.equal(
  textureReport.issues.numErrors,
  0,
  JSON.stringify(textureReport.issues),
);
assert.equal(
  textureReport.issues.numWarnings,
  0,
  JSON.stringify(textureReport.issues),
);
const textureContainer = readGlbContainer(textured.bytes);
const resolvedSource = resolveGltfSource(
  'textured.glb',
  new Map([['textured.glb', textured.bytes]]),
);
const whole = readStaticGltfDocument(
  resolvedSource.document,
  resolvedSource.buffers,
  resolvedSource.dependencies,
  textureInputs.inspectorExecutable,
);
const rebuilt = buildModelArtifact(texturedSource);
assert.equal(whole.triangleCount, rebuilt.triangleCount);
assert.equal(whole.parts.length, rebuilt.geometry.meshes.length);
assert.equal(whole.requiresConversion, false);
assert.deepEqual(
  whole.hierarchy.nodes.map((node) => node.name),
  ['桌面', '桌面'],
);
for (const [index, part] of whole.parts.entries()) {
  const expected = rebuilt.geometry.meshes[index];
  assert.deepEqual(
    part.geometry.positions,
    expected.positions.map(Math.fround),
  );
  assert.deepEqual(part.geometry.normals, expected.normals.map(Math.fround));
  assert.deepEqual(part.geometry.uvs, expected.uvs.map(Math.fround));
  assert.deepEqual(part.geometry.indices, expected.indices);
}
assert.deepEqual(whole.images[0].bytes, pixels);
const importInput = {
  importId: 'import:table',
  sourcePath: 'table.glb',
  files: new Map([['table.glb', textured.bytes]]),
  inspectorExecutable: textureInputs.inspectorExecutable,
};
const plannedImport = planGltfImport(importInput);
assert.equal(plannedImport.identity.status, 'ready');
assert(plannedImport.document);
const importedDraw = buildImportedGeometry(
  'model:imported-table',
  plannedImport.document,
);
assert.equal(importedDraw.geometry.triangleCount, rebuilt.triangleCount);
assert.equal(
  importedDraw.textures[0].imageHash,
  createHash('sha256').update(pixels).digest('hex'),
);
for (const [index, mesh] of importedDraw.geometry.meshes.entries()) {
  assert.deepEqual(
    mesh.positions,
    rebuilt.geometry.meshes[index].positions.map(Math.fround),
  );
  assert.deepEqual(
    mesh.uvs,
    rebuilt.geometry.meshes[index].uvs.map(Math.fround),
  );
}
assert.equal(plannedImport.document.meshes.length, 2);
assert(
  plannedImport.document.meshes.every(
    (mesh) =>
      mesh.partId.startsWith('part:import-') &&
      mesh.materialId.startsWith('material:import-'),
  ),
);
assert.equal(
  plannedImport.document.materials[0].baseColorTexture!.imageHash,
  createHash('sha256').update(pixels).digest('hex'),
);
assert(!JSON.stringify(plannedImport.document).includes('adapterNodeIndex'));
const reopenedImport = planGltfImport({
  ...importInput,
  previous: JSON.parse(JSON.stringify(plannedImport.identity.mapping)),
});
assert.deepEqual(reopenedImport.document, plannedImport.document);
assert.deepEqual(reopenedImport.identity.added, []);
const multiDocument = JSON.parse(JSON.stringify(resolvedSource.document));
multiDocument.buffers[0].uri = 'mesh.bin';
multiDocument.meshes[0].primitives.push(
  structuredClone(multiDocument.meshes[0].primitives[0]),
);
const multi = planGltfImport({
  ...importInput,
  sourcePath: 'multi.gltf',
  files: new Map([
    ['multi.gltf', Buffer.from(JSON.stringify(multiDocument))],
    ['mesh.bin', Buffer.from(resolvedSource.buffers[0])],
  ]),
});
assert(multi.document);
assert.equal(multi.document.meshes.length, 3);
assert(
  multi.document.meshes.every((mesh) =>
    multi.document!.nodes.some((node) => node.id === mesh.nodeId),
  ),
);
const separate = multi.document.meshes[0];
assert(separate.parentId);
const transformed = applyImportOverrides(multi.document, [
  {
    kind: 'node.transform',
    id: separate.partId,
    translation: [9, 0, 0],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  },
]);
assert.equal(
  transformed.nodes.find((node) => node.id === separate.partId)!
    .localMatrix[12],
  9,
);
assert.equal(
  transformed.nodes.find(
    (node) => node.id === multi.document!.meshes[1].partId,
  )!.localMatrix[12],
  0,
);
const textureMaterial = inspectStaticGltfMaterial(textureContainer.document, 0);
assert.equal(textureMaterial.baseColorTexture?.adapterImageIndex, 0);
assert.equal(textureMaterial.requiresConversion, false);
const [roundTripImage] = readStaticGltfImages(
  textureContainer.document,
  [textureContainer.binary!],
  new Map(),
  textureInputs.inspectorExecutable,
);
assert.deepEqual(roundTripImage.bytes, pixels);
assert.equal(
  roundTripImage.sha256,
  createHash('sha256').update(pixels).digest('hex'),
);
assert.equal(roundTripImage.width, 3);
assert.notEqual(
  exportModelGlb(texturedSource, {
    ...textureInputs,
    images: new Map([
      ['texture:wood', { bytes: modelPng(4, 255), mimeType: 'image/png' }],
    ]),
  }).sha256,
  textured.sha256,
);
console.log(
  'PASS GLB geometry and resource-ID texture bindings, native-decoded embedded PNG, deterministic bytes, independent validator and image re-read; missing textures fail explicitly. Textured project publication/preview/import workflow remains pending.',
);
