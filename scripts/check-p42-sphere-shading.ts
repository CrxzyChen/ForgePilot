import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../schemas/model-recipe.schema.json' with { type: 'json' };
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';

const evidence = mkdtempSync(resolve('artifacts/p42-sphere-shading-'));
const recipe = {
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:eye',
  name: 'Ellipsoid shading',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:clay', name: 'Clay', baseColor: [0.6, 0.6, 0.6, 1] },
  ],
  parts: [
    {
      id: 'part:eye',
      name: 'Eye',
      parentId: null,
      materialId: 'material:clay',
      geometry: { kind: 'sphere', radius: 1, segments: 16, rings: 10 },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [2, 3, 0.5],
      },
    },
  ],
};
const source = JSON.stringify(recipe),
  validate = new Ajv2020({ strict: false }).compile(schema);
const smooth = applyModelOperations(source, [
  {
    kind: 'part.update',
    partId: 'part:eye',
    patch: { geometry: { ...recipe.parts[0].geometry, shading: 'smooth' } },
  },
]);
const flat = applyModelOperations(source, [
  {
    kind: 'part.update',
    partId: 'part:eye',
    patch: { geometry: { ...recipe.parts[0].geometry, shading: 'flat' } },
  },
]);
assert(validate(JSON.parse(smooth)));
assert(validate(JSON.parse(flat)));
for (const bad of [
  {
    ...JSON.parse(smooth),
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
  },
  JSON.parse(smooth),
]) {
  if (bad.schemaVersion === '1.1.0')
    bad.parts[0].geometry.shading = 'automatic';
  assert(!validate(bad));
  assert.throws(() => parseModelRecipe(JSON.stringify(bad)));
}
const a = buildModelArtifact(source),
  b = buildModelArtifact(smooth),
  c = buildModelArtifact(flat);
assert.deepEqual(
  a.geometry,
  c.geometry,
  'Explicit flat preserves omitted legacy geometry',
);
const mesh = b.geometry.meshes[0];
assert.deepEqual(mesh.positions, a.geometry.meshes[0].positions);
assert.deepEqual(mesh.uvs, a.geometry.meshes[0].uvs);
assert.deepEqual(mesh.indices, a.geometry.meshes[0].indices);
for (let i = 0; i < mesh.positions.length; i += 3) {
  const gradient = [
      mesh.positions[i] / 4,
      mesh.positions[i + 1] / 9,
      mesh.positions[i + 2] / 0.25,
    ],
    len = Math.hypot(...gradient);
  gradient.forEach((v, axis) =>
    assert(
      Math.abs(v / len - mesh.normals[i + axis]) < 1e-12,
      'Ellipsoid inverse-transpose normal',
    ),
  );
}
assert.notDeepEqual(mesh.normals, a.geometry.meshes[0].normals);
// Coincident seam and pole vertices must have matching smooth normals.
const normals = new Map<string, number[]>();
for (let i = 0; i < mesh.positions.length; i += 3) {
  const key = mesh.positions
      .slice(i, i + 3)
      .map((v) => v.toFixed(9))
      .join(','),
    n = mesh.normals.slice(i, i + 3),
    old = normals.get(key);
  if (old) old.forEach((v, axis) => assert(Math.abs(v - n[axis]) < 1e-9));
  else normals.set(key, n);
}
const player = resolve('target/debug/ai-game-player.exe');
for (const [name, text] of [
  ['flat', flat],
  ['smooth', smooth],
]) {
  const artifact = buildModelArtifact(text),
    bytes = exportModelGlb(text, {
      images: new Map(),
      inspectorExecutable: player,
    }).bytes;
  const imported = planGltfImport({
    importId: 'import:eye',
    sourcePath: 'eye.glb',
    files: new Map([['eye.glb', bytes]]),
    inspectorExecutable: player,
    materialPolicy: 'strict',
  });
  assert.equal(imported.report.compatibility, 'supported');
  assert(imported.document);
  const restored = buildImportedGeometry('model:eye', imported.document)
    .geometry.meshes[0];
  assert.equal(
    restored.normals.length,
    artifact.geometry.meshes[0].normals.length,
  );
  restored.normals.forEach((v, i) =>
    assert(Math.abs(v - artifact.geometry.meshes[0].normals[i]) < 2e-7),
  );
  writeFileSync(join(evidence, `${name}.glb`), bytes);
  if (process.argv.includes('--gpu')) {
    const views = modelObservationViews({
      artifact,
      expectedSourceHash: artifact.sourceHash,
      asset: {
        id: 'mesh:eye',
        kind: 'mesh',
        sourceHash: createHash('sha256').update(bytes).digest('hex'),
        projectPath: 'model.glb',
      },
      viewport: [512, 512],
      views: ['front'],
      lighting: {
        direction: [-0.6, -0.4, -1],
        color: [1, 1, 1],
        intensity: 0.8,
        ambientIntensity: 0.15,
      },
    });
    const capture = await captureModelObservation({
      executable: player,
      glb: bytes,
      views,
      verifyCurrent: () => {},
    });
    writeFileSync(
      join(evidence, `${name}.png`),
      Buffer.from(capture.images[0].data, 'base64'),
    );
  }
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      legacyDefaultPreserved: true,
      inverseTranspose: true,
      glbNormalsPreserved: true,
      gpu: process.argv.includes('--gpu'),
      characterEdited: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', evidence }));
