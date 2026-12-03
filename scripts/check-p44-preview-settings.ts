import assert from 'node:assert/strict';
import { modelPreviewSettingsHash } from '../studio/model/model-preview-settings.ts';
import { modelPreviewSettings, parseModelPreviewSettings, modelPreviewCamera, modelPreviewObservation, MODEL_PREVIEW_VIEWS } from '../studio/model/model-preview-settings.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { controlPropFixture } from './fixtures/control-prop.ts';
const input = {
  schemaVersion: '1.0.0',
  displayTransform: 'srgb',
  view: 'front',
  focus: { center: [0.1, 0.2, -0.3], radius: 0.8 },
  lighting: {
    direction: [-0.4, -1, -0.6],
    color: [1, 1, 1],
    intensity: 1,
    ambientIntensity: 0,
    shadow: {
      version: 1,
      center: [0, 0, 0],
      radius: 2,
      resolution: 512,
      bias: 0.002,
    },
  },
};
const settings = parseModelPreviewSettings(JSON.stringify(input));
assert.equal(modelPreviewSettingsHash(undefined), undefined);
assert.equal(modelPreviewSettingsHash('a'.repeat(64)), 'a'.repeat(64));
assert.throws(() => modelPreviewSettingsHash('bad'));
for (const overrides of [{ views: [] }, { lighting: {} }, { focus: {} }])
  assert.throws(() => modelPreviewSettingsHash('a'.repeat(64), overrides));
assert.deepEqual(settings, input);
const copy = modelPreviewSettings(input);
copy.focus.center[0] = 99;
copy.lighting.direction[0] = 99;
copy.lighting.shadow!.center[0] = 99;
assert.deepEqual(
  settings,
  input,
  'Caller mutation must not affect parsed settings',
);
for (const bad of [
  null,
  [],
  {},
  { ...input, extra: true },
  { ...input, schemaVersion: '2' },
  { ...input, displayTransform: 'aces' },
  { ...input, view: 'unknown' },
  { ...input, focus: undefined },
  { ...input, lighting: undefined },
  { ...input, lighting: { ...input.lighting, direction: [0, 0, 0] } },
  { ...input, focus: { ...input.focus, radius: 0 } },
])
  assert.throws(() => modelPreviewSettings(bad));
assert.throws(() => parseModelPreviewSettings('{'));
assert.throws(() => parseModelPreviewSettings(' '.repeat(32769)));
assert.throws(() => modelPreviewCamera(settings, 0, 512));
assert.throws(() => modelPreviewCamera(settings, NaN, 512));
const source = JSON.stringify(controlPropFixture()),
  artifact = buildModelArtifact(source),
  glb = exportModelGlb(source);
let comparisons = 0;
for (const view of MODEL_PREVIEW_VIEWS)
  for (const viewport of [
    [512, 512],
    [384, 768],
    [1024, 512],
  ] as const) {
    const value = { ...settings, view },
      camera = modelPreviewCamera(value, viewport[0], viewport[1]);
    const observations = modelObservationViews({
      artifact,
      expectedSourceHash: artifact.sourceHash,
      asset: {
        id: 'mesh:preview',
        kind: 'mesh',
        sourceHash: glb.sha256,
        projectPath: 'model.glb',
      },
      viewport,
      ...modelPreviewObservation(value),
    });
    const position = [
      camera.target[0] +
        camera.distance * Math.sin(camera.yaw) * Math.cos(camera.pitch),
      camera.target[1] + camera.distance * Math.sin(camera.pitch),
      camera.target[2] +
        camera.distance * Math.cos(camera.yaw) * Math.cos(camera.pitch),
    ];
    observations[0].camera.transform3d.position.forEach((v, i) =>
      assert(Math.abs(v - position[i]) < 1e-10),
    );
    assert.deepEqual(observations[0].lighting, settings.lighting);
    assert.equal(
      observations[0].snapshot.payload.lights[0].ambientIntensity,
      0,
    );
    comparisons++;
  }
console.log(
  JSON.stringify({
    result: 'passed',
    cameraComparisons: comparisons,
    deepCopy: true,
    invalidRejected: true,
    nativeUi: false,
    fileIntegration: false,
  }),
);
