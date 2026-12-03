import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
type Observation = {
  images: Array<{
    sha256: string;
    data?: string;
    lighting: unknown;
    observationId: string;
  }>;
};
const evidence = mkdtempSync(resolve('artifacts/p44-shadow-observation-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'shadow',
  name: 'Shadow observation',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
});
const path = 'models/shadow.model.json';
const recipe = {
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:shadow',
  name: 'Shadow observation',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:surface', name: 'Surface', baseColor: [0.7, 0.6, 0.5, 1] },
  ],
  parts: [
    {
      id: 'part:receiver',
      name: 'Receiver',
      parentId: null,
      materialId: 'material:surface',
      geometry: { kind: 'box', size: [2.5, 2.5, 0.1] },
      transform: {
        translation: [0, 0, -0.2],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
    {
      id: 'part:caster',
      name: 'Caster',
      parentId: null,
      materialId: 'material:surface',
      geometry: { kind: 'box', size: [0.4, 0.8, 0.2] },
      transform: {
        translation: [-0.4, 0, 0.6],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
registry.execute('model.create', { path, expectedSourceHash: null, recipe });
const query = registry.execute('model.query', { path }).data as {
  sourceHash: string;
};
const lighting = {
  direction: [1, 0, -1],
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
};
const previewMode = process.argv.includes('--preview-settings');
let previewSettingsHash: string | undefined;
if (previewMode) {
  mkdirSync(join(root, 'settings'), { recursive: true });
  const content = JSON.stringify({
    schemaVersion: '1.0.0',
    displayTransform: 'srgb',
    view: 'front',
    focus: { center: [0, 0, 0], radius: 2 },
    lighting,
  });
  assert.throws(() =>
    registry.execute('project.file.create', {
      path: 'settings/model-preview.json',
      content: '{}',
    }),
  );
  registry.execute('project.file.create', {
    path: 'settings/model-preview.json',
    content,
  });
  previewSettingsHash = createHash('sha256').update(content).digest('hex');
}
const input = {
  path,
  expectedSourceHash: query.sourceHash,
  ...(previewMode ? { previewSettingsHash } : { views: ['front'], lighting }),
};
const before = readFileSync(join(root, path), 'utf8');
const stages: string[] = [];
const shared = (
  await registry.executeAsync('model.observe', input, {
    onObservationProgress: (message) => stages.push(message),
  })
).data as Observation;
assert.equal(shared.images.length, 1);
assert.deepEqual(shared.images[0].lighting, lighting);
writeFileSync(
  join(evidence, 'shared.png'),
  Buffer.from(shared.images[0].data!, 'base64'),
);
for (const bundled of [false, true]) {
  const result = callImportMcp<Observation>(root, 'model.observe', input, {
    bundled,
  });
  assert.equal(result.images[0].sha256, shared.images[0].sha256);
  assert.equal(result.images[0].observationId, shared.images[0].observationId);
  assert.deepEqual(result.images[0].lighting, lighting);
}
assert.equal(readFileSync(join(root, path), 'utf8'), before);
assert(stages.length > 0);
if (previewMode) {
  const previewPath = join(root, 'settings/model-preview.json');
  const savedPreview = readFileSync(previewPath);
  let mutatedDuringCapture = false;
  try {
    await assert.rejects(
      registry.executeAsync('model.observe', input, {
        onObservationProgress(message) {
          if (message.startsWith('渲染模型视角') && !mutatedDuringCapture) {
            mutatedDuringCapture = true;
            writeFileSync(previewPath, '{}');
          }
        },
      }),
    );
    assert(
      mutatedDuringCapture,
      'Capture-stage configuration change must be exercised',
    );
  } finally {
    writeFileSync(previewPath, savedPreview);
  }
  await assert.rejects(
    registry.executeAsync('model.observe', { ...input, lighting }),
    /without inline/,
  );
  writeFileSync(join(root, 'settings/model-preview.json'), '{}');
  await assert.rejects(
    registry.executeAsync('model.observe', input),
    /changed/,
  );
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      stages,
      lighting,
      imageHash: shared.images[0].sha256,
      sourceUnchanged: true,
      sourceAndBundledMcp: true,
      previewSettingsFile: previewMode,
      previewConflictRejected: previewMode,
      changedDuringCaptureRejected: previewMode,
    },
    null,
    2,
  ),
);
registry.dispose();
manager.closeProject();
console.log(JSON.stringify({ result: 'passed', evidence, providerCalls: 0 }));
