import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';

const evidence = mkdtempSync(resolve('artifacts/p44-preview-shadow-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'shadow',
  name: 'Preview shadow',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
try {
  registry.execute('model.create', {
    path: 'models/shadow.model.json',
    expectedSourceHash: null,
    recipe: {
      schemaVersion: '1.1.0',
      generatorVersion: 'forgepilot-static-2',
      modelId: 'model:shadow',
      name: 'Preview shadow',
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      parameters: [],
      materials: [
        {
          id: 'material:surface',
          name: 'Surface',
          baseColor: [0.7, 0.6, 0.5, 1],
        },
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
    },
  });
} finally {
  registry.dispose();
  manager.closeProject();
}
// The isolated material intentionally matches every slot in the test model.
const materialRegistry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
try {
  materialRegistry.execute('project.file.create', {
    path: 'assets/materials/shadow.material.json',
    content: JSON.stringify({
      schemaVersion: '1.0.0',
      materialId: 'material:surface',
      name: 'Surface',
      baseColor: [0.7, 0.6, 0.5, 1],
    }),
  });
} finally {
  materialRegistry.dispose();
}
const child = spawnSync(
  process.execPath,
  [
    'scripts/check-p43-alpha-ui.ts',
    root,
    '--preview-shadow',
    ...(process.argv.includes('--material') ? ['--material-preview'] : []),
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 150000,
  },
);
assert.equal(
  child.status,
  0,
  child.stdout + child.stderr + String(child.error ?? ''),
);
console.log(child.stdout);
