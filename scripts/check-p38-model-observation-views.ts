import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { modelObservationViews, modelObservationSelection } from '../studio/model/model-observation-views.ts';
import type { ModelRecipe } from '../studio/model/model-types.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { modelObservationReport } from '../studio/model/model-observation-report.ts';
import { modelObservationLighting } from '../studio/model/model-observation-lighting.ts';
import { modelObservationFocus } from '../studio/model/model-observation-focus.ts';

const recipe: ModelRecipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:observation-test',
  name: 'Asymmetric observation fixture',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [{ id: 'material:red', name: 'Red', baseColor: [1, 0, 0, 1] }],
  parts: [
    {
      id: 'part:body',
      name: 'Body',
      parentId: null,
      materialId: 'material:red',
      geometry: { kind: 'box', size: [4, 2, 1] },
      transform: {
        translation: [10, 4, -2],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const source = JSON.stringify(recipe);
const project = mkdtempSync(join(tmpdir(), 'p38-observation-source-'));
mkdirSync(join(project, 'models'));
mkdirSync(join(project, 'assets'));
const modelPath = 'models/test.model.json';
writeFileSync(join(project, modelPath), source);
const manifestPath = join(project, 'assets/asset-manifest.json');
const manifest = JSON.stringify({ schemaVersion: '1.0.0', assets: [] });
writeFileSync(manifestPath, manifest);
const artifact = buildModelArtifact(source);
const glb = exportModelGlb(source);
const service = new ModelResourceService(project);
const prepared = service.prepareObservation(modelPath, artifact.sourceHash);
assert.deepEqual(prepared.output.bytes, glb.bytes);
assert.equal(readFileSync(manifestPath, 'utf8'), manifest);
assert.equal(readFileSync(join(project, modelPath), 'utf8'), source);
service.verifyObservationGuards(prepared.guards);
assert.throws(
  () => service.prepareObservation(modelPath, '0'.repeat(64)),
  /source changed/,
);
writeFileSync(manifestPath, `${manifest}\n`);
assert.throws(
  () => service.verifyObservationGuards(prepared.guards),
  /dependency changed/,
);
writeFileSync(manifestPath, manifest);
writeFileSync(join(project, modelPath), `${source}\n`);
assert.throws(
  () => service.verifyObservationGuards(prepared.guards),
  /dependency changed/,
);
writeFileSync(join(project, modelPath), source);
service.verifyObservationGuards(prepared.guards);
const input = {
  artifact,
  expectedSourceHash: artifact.sourceHash,
  asset: {
    id: 'mesh:observation' as const,
    kind: 'mesh' as const,
    sourceHash: glb.sha256,
    projectPath: 'model.glb',
  },
  viewport: [512, 512] as const,
};
const views = modelObservationViews(input);
const focus = { center: [10, 4, -2] as [number, number, number], radius: 0.2 };
const closeup = modelObservationViews({ ...input, focus })[0];
assert.deepEqual(closeup.focus, focus);
assert.notEqual(closeup.observationId, views[0].observationId);
assert(
  closeup.camera.transform3d.position[2] <
    views[0].camera.transform3d.position[2],
);
assert(closeup.camera.far > Math.hypot(4, 2, 1));
for (const invalid of [
  null,
  {},
  { ...focus, radius: 0 },
  { ...focus, radius: Infinity },
  { ...focus, center: [0, 0] },
  { ...focus, extra: true },
])
  assert.throws(() => modelObservationFocus(invalid));
const lighting = {
  direction: [0.4, -0.6, 0.8] as [number, number, number],
  color: [1, 0.8, 0.6] as [number, number, number],
  intensity: 0.7,
};
const lit = modelObservationViews({ ...input, lighting })[0];
const unfilled = modelObservationViews({
  ...input,
  lighting: { ...lighting, ambientIntensity: 0 },
})[0];
assert.equal(unfilled.snapshot.payload.lights[0].ambientIntensity, 0);
assert.notEqual(unfilled.observationId, lit.observationId);
assert.equal(
  modelObservationViews({
    ...input,
    lighting: { ...lighting, ambientIntensity: 0 },
  })[0].observationId,
  unfilled.observationId,
);
const shadow = {
  version: 1 as const,
  center: [0, 0, 0] as [number, number, number],
  radius: 2,
  resolution: 512 as const,
  bias: 0.002,
};
const shadowView = modelObservationViews({
  ...input,
  lighting: { ...lighting, shadow },
})[0];
assert.deepEqual(shadowView.snapshot.payload.lights[0].shadow, shadow);
assert.notEqual(shadowView.observationId, lit.observationId);
assert.equal(
  modelObservationViews({
    ...input,
    lighting: { ...lighting, shadow: JSON.parse(JSON.stringify(shadow)) },
  })[0].observationId,
  shadowView.observationId,
);
assert.notEqual(
  modelObservationViews({
    ...input,
    lighting: { ...lighting, shadow: { ...shadow, bias: 0.003 } },
  })[0].observationId,
  shadowView.observationId,
);
assert.throws(() =>
  modelObservationLighting({
    ...lighting,
    shadow: { ...shadow, resolution: 8192 },
  }),
);
assert.deepEqual(lit.lighting, lighting);
assert.deepEqual(lit.snapshot.payload.lights[0].direction, lighting.direction);
assert.notEqual(lit.observationId, views[0].observationId);
assert.equal(
  modelObservationViews({ ...input, lighting: structuredClone(lighting) })[0]
    .observationId,
  lit.observationId,
);
for (const bad of [
  null,
  {},
  { ...lighting, direction: [0, 0, 0] },
  { ...lighting, color: [1, 2, 1] },
  { ...lighting, intensity: NaN },
  { ...lighting, intensity: 9 },
  { ...lighting, extra: true },
])
  assert.throws(() => modelObservationLighting(bad));
for (const invalid of [[], ['front', 'front'], ['unknown'], null, 'back'])
  assert.throws(() => modelObservationSelection(invalid), /distinct named/);
const extra = modelObservationViews({
  ...input,
  views: ['back', 'left-perspective'],
});
assert.deepEqual(
  extra.map((view) => view.view),
  ['back', 'left-perspective'],
);
assert.equal(
  modelObservationViews({ ...input, views: ['front'] })[0].observationId,
  views[0].observationId,
);
assert(extra[0].camera.transform3d.position[2] < -2);
assert(extra[1].camera.transform3d.position[0] < 10);
assert.equal(
  new Set([...views, ...extra].map((view) => view.observationId)).size,
  5,
);
const quality = modelObservationReport(artifact);
assert.equal(quality.triangleCount, 12);
assert.deepEqual(quality.parts[0]!.sizeMeters, [4, 2, 1]);
assert.deepEqual(quality.diagnostics, []);
assert(quality.notEvaluated.includes('gameplay-fit'));
const degenerate = structuredClone(artifact);
degenerate.geometry.meshes[0]!.positions.fill(0);
assert.equal(
  modelObservationReport(degenerate).parts[0]!.degenerateTriangles,
  12,
);
assert.equal(
  modelObservationReport(degenerate).diagnostics[0]!.partId,
  'part:body',
);
const invalid = structuredClone(artifact);
invalid.geometry.meshes[0]!.indices[0] = -1;
assert.equal(modelObservationReport(invalid).diagnostics[0]!.severity, 'error');
assert.throws(
  () => modelObservationViews({ ...input, artifact: invalid }),
  /invalid geometry/,
);
assert.deepEqual(
  views.map((view) => view.view),
  ['front', 'side', 'perspective'],
);
assert.deepEqual(views, modelObservationViews(input));
assert.equal(new Set(views.map((view) => view.observationId)).size, 3);
for (const view of views) {
  assert.equal(view.sourceHash, artifact.sourceHash);
  assert.deepEqual(view.quality, quality);
  assert.deepEqual(view.partIds, ['part:body']);
  assert(Math.abs(Math.hypot(...view.camera.transform3d.rotation) - 1) < 1e-10);
}
assert.throws(
  () => modelObservationViews({ ...input, expectedSourceHash: '0'.repeat(64) }),
  /exact requested source/,
);
assert.throws(
  () => modelObservationViews({ ...input, viewport: [4096, 512] }),
  /between 64 and 2048/,
);
assert.throws(
  () =>
    modelObservationViews({
      ...input,
      artifact: {
        ...artifact,
        geometry: { ...artifact.geometry, bounds: null },
      },
    }),
  /No model geometry/,
);
assert.notEqual(
  modelObservationViews({ ...input, viewport: [512, 256] })[0]!.observationId,
  views[0]!.observationId,
);

if (process.argv.includes('--gpu')) {
  const captureInput = {
    executable: resolve('target/debug/ai-game-player.exe'),
    glb: glb.bytes,
    views,
    verifyCurrent: () => service.verifyObservationGuards(prepared.guards),
  };
  const captured = await captureModelObservation(captureInput);
  const controller = new AbortController();
  let started = false;
  await assert.rejects(
    captureModelObservation({
      ...captureInput,
      signal: controller.signal,
      onProgress: () => {
        started = true;
        controller.abort();
      },
    }),
    /cancelled/,
  );
  assert(started, 'Cancellation must happen after a real renderer starts.');
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const heldInput = {
    ...captureInput,
    verifyCurrent: async () => {
      await hold;
      throw new Error('release capacity fixture');
    },
  };
  const held = [
    captureModelObservation(heldInput),
    captureModelObservation(heldInput),
  ];
  const settled = Promise.allSettled(held);
  await assert.rejects(captureModelObservation(captureInput), /already active/);
  release();
  assert((await settled).every((result) => result.status === 'rejected'));
  assert.equal(
    (await captureModelObservation(captureInput)).images.length,
    3,
    'Capacity is released after failure.',
  );
  assert.equal(captured.images.length, 3);
  assert.deepEqual(
    captured.images.map((image) => image.observationId),
    views.map((view) => view.observationId),
  );
  await assert.rejects(
    captureModelObservation({ ...captureInput, signal: AbortSignal.abort() }),
    /cancelled/,
  );
  await assert.rejects(
    captureModelObservation({
      ...captureInput,
      executable: join(project, 'does-not-exist.exe'),
    }),
    /Native observation failed \(cause=spawn-ENOENT, exit=/,
  );
  let checks = 0;
  await assert.rejects(
    captureModelObservation({
      ...captureInput,
      verifyCurrent: () => {
        if (++checks === 3) throw new Error('source changed during capture');
      },
    }),
    /source changed during capture/,
  );
  const scratch = mkdtempSync(join(tmpdir(), 'p38-model-views-'));
  writeFileSync(join(scratch, 'model.glb'), glb.bytes);
  const hashes = [];
  for (const view of views) {
    const snapshotPath = join(scratch, `${view.view}.json`);
    const outputPath = join(scratch, `${view.view}.png`);
    writeFileSync(snapshotPath, JSON.stringify(view.snapshot));
    const result = spawnSync(
      resolve('target/debug/ai-game-player.exe'),
      [
        '--render-snapshot',
        snapshotPath,
        '--asset-root',
        scratch,
        '--output',
        outputPath,
        '--width',
        '512',
        '--height',
        '512',
      ],
      { windowsHide: true, encoding: 'utf8', timeout: 45000 },
    );
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    const bytes = readFileSync(outputPath);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    hashes.push(bytes.toString('base64'));
    const frame = readRgbaCapture(outputPath);
    let redPixels = 0;
    for (let index = 0; index < frame.pixels.length; index += 4) {
      if (
        frame.pixels[index]! > 60 &&
        frame.pixels[index + 1]! < 20 &&
        frame.pixels[index + 2]! < 20
      )
        redPixels++;
    }
    assert(
      redPixels > 500,
      `${view.view} must contain the actual red model, not only a background.`,
    );
  }
  assert.equal(
    new Set(hashes).size,
    3,
    'The asymmetric model must produce different views.',
  );
  writeFileSync(join(scratch, 'bindings.json'), JSON.stringify(views, null, 2));
  console.log(
    JSON.stringify({
      gate: 'P38 model observation views GPU',
      result: 'passed',
      scratch,
    }),
  );
}
console.log('P38 model observation view bindings passed.');
