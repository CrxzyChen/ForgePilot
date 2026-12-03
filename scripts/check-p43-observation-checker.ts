import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { checkerObservationGlb, modelObservationDiagnostic } from '../studio/model/model-observation-diagnostic.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const recipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:checker',
  name: 'Checker diagnostic fixture',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [{ id: 'material:red', name: 'Red', baseColor: [1, 0, 0, 1] }],
  parts: [
    {
      id: 'part:box',
      name: 'Box',
      parentId: null,
      materialId: 'material:red',
      geometry: { kind: 'box', size: [2, 1, 1] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const source = JSON.stringify(recipe);
const original = exportModelGlb(source).bytes;
const before = Buffer.from(original);
const diagnostic = checkerObservationGlb(original);
const missingUv = Buffer.from(original);
const uvKey = missingUv.indexOf(Buffer.from('"TEXCOORD_0"'));
assert(uvKey > 0);
Buffer.from('"TEXCOORD_1"').copy(missingUv, uvKey);
assert.throws(() => checkerObservationGlb(missingUv), /no UV0/);
assert.throws(() => checkerObservationGlb(Buffer.alloc(12)), /GLB/);
const decoded = readGlbContainer(diagnostic),
  baseline = readGlbContainer(original);
assert.deepEqual(original, before);
assert.deepEqual(
  decoded.binary!.subarray(0, baseline.binary!.length),
  baseline.binary,
);
assert.deepEqual(decoded.document.accessors, baseline.document.accessors);
assert.deepEqual(decoded.document.nodes, baseline.document.nodes);
assert.notDeepEqual(diagnostic, original);
assert.deepEqual(checkerObservationGlb(original), diagnostic);
assert.equal(modelObservationDiagnostic(undefined), undefined);
assert.equal(modelObservationDiagnostic('uv-checker'), 'uv-checker');
for (const value of [null, true, {}, 'wireframe', ''])
  assert.throws(() => modelObservationDiagnostic(value));

const evidence = mkdtempSync(resolve('artifacts/p43-observation-checker-'));
if (process.argv.includes('--gpu')) {
  mkdirSync(join(evidence, 'projects'));
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(evidence, 'settings'),
    engineVersion: '0.4.0-preview.1',
  });
  const { root } = manager.createProject({
    parentDirectory: join(evidence, 'projects'),
    directoryName: 'checker',
    name: 'Checker diagnostic fixture',
    preset: 'empty-3d',
    initializeGit: false,
  });
  const path = 'models/checker.model.json';
  mkdirSync(join(root, 'models'), { recursive: true });
  writeFileSync(join(root, path), source);
  const manifestPath = join(root, 'assets/asset-manifest.json'),
    manifestBefore = readFileSync(manifestPath);
  type Observation = {
    diagnostic: string | null;
    images: Array<{ view: string; data: string; sourceHash: string }>;
  };
  let reference: string[] | undefined;
  for (const bundled of [false, true]) {
    const args = {
      path,
      expectedSourceHash: modelSourceHash(source),
      views: ['front', 'perspective'],
    };
    const plain = callImportMcp<Observation>(root, 'model.observe', args, {
      bundled,
      includeObservationImages: true,
    });
    const check = callImportMcp<Observation>(
      root,
      'model.observe',
      { ...args, diagnostic: 'uv-checker' },
      { bundled, includeObservationImages: true },
    );
    assert.equal(check.diagnostic, 'uv-checker');
    assert.equal(check.images.length, 2);
    assert.notDeepEqual(
      check.images.map((v) => v.data),
      plain.images.map((v) => v.data),
    );
    if (reference)
      assert.deepEqual(
        check.images.map((v) => v.data),
        reference,
      );
    reference = check.images.map((v) => v.data);
    for (const image of check.images)
      writeFileSync(
        join(evidence, `${bundled ? 'bundled' : 'source'}-${image.view}.png`),
        Buffer.from(image.data, 'base64'),
      );
    callImportMcp(
      root,
      'model.observe',
      { ...args, diagnostic: 'invalid' },
      { bundled, expectError: true },
    );
    assert.equal(readFileSync(join(root, path), 'utf8'), source);
    assert.deepEqual(readFileSync(manifestPath), manifestBefore);
  }
}
console.log(
  JSON.stringify({
    result: 'passed',
    evidence,
    pureBufferPreservation: true,
    gpuMcp: process.argv.includes('--gpu'),
  }),
);
