import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import electronPath from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';

const root = resolve(process.cwd());
const textureParity = process.argv.includes('--texture-parity');
const knowledgeOnly = process.argv.includes('--knowledge-only');
const shapeParity = textureParity || process.argv.includes('--shape-parity');
const resourceViewportOnly =
  shapeParity || process.argv.includes('--resource-viewport-only');
const authoringOnly = process.argv.includes('--authoring-only');
const reimportOnly = process.argv.includes('--reimport-only');
const importOnly = process.argv.includes('--import-only');
const externalFormat = process.argv
  .find((arg) => arg.startsWith('--external-format='))
  ?.slice(18);
assert(!externalFormat || ['glb', 'gltf', 'obj'].includes(externalFormat));
assert.ok(
  [
    knowledgeOnly,
    authoringOnly,
    resourceViewportOnly,
    reimportOnly,
    importOnly,
    externalFormat,
  ].filter(Boolean).length <= 1,
  'Choose one bounded UI journey.',
);
const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-p36-ui-'));
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: join(root, 'templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'model-ui',
  name: 'P36 model UI',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: join(root, 'target/debug/kernelctl.exe'),
});
registry.execute('model.create', {
  path: 'models/preview.model.json',
  expectedSourceHash: null,
  recipe: {
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:preview',
    name: 'Preview',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      { id: 'material:test', name: 'Test', baseColor: [0.8, 0.5, 0.2, 1] },
    ],
    parts: [
      {
        id: 'part:box',
        name: 'Box',
        parentId: null,
        materialId: 'material:test',
        geometry: {
          kind: 'extrusion',
          depth: 0.5,
          outline: [
            [0, 0],
            [2, 0],
            [2, 0.4],
            [0.5, 0.4],
            [0.5, 1],
            [0, 1],
          ],
        },
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  },
});
registry.execute('model.create', {
  path: 'models/performance.model.json',
  expectedSourceHash: null,
  recipe: {
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:performance',
    name: 'Performance reference',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: Array.from({ length: 16 }, (_, index) => ({
      id: `material:${index}`,
      name: `Material ${index}`,
      baseColor: [0.5, 0.6, 0.7, 1],
    })),
    parts: Array.from({ length: 250 }, (_, index) => ({
      id: `part:${index}`,
      name: `Sphere ${index}`,
      parentId: null,
      materialId: `material:${index % 16}`,
      geometry: { kind: 'sphere', radius: 0.1, segments: 20, rings: 11 },
      transform: {
        translation: [(index % 25) * 0.3, Math.floor(index / 25) * 0.3, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    })),
  },
});
registry.dispose();
manager.closeProject();
const result = spawnSync(
  electronPath as unknown as string,
  [join(root, 'dist/electron/main/main.js')],
  {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    // Includes independent import copy/group/delete preview/apply/undo journeys.
    // Per-interaction waits retain their own bounded failure diagnostics.
    timeout: shapeParity ? 240_000 : 300_000,
    env: {
      ...process.env,
      AIGAME_STUDIO_ROOT: root,
      AIGAME_STUDIO_USER_DATA: join(scratch, 'user-data'),
      AIGAME_STUDIO_P36_GATE_PROJECT: project.root,
      AIGAME_STUDIO_P37_VIEWPORT_ONLY: resourceViewportOnly ? '1' : undefined,
      AIGAME_STUDIO_P36_AUTHORING_ONLY: authoringOnly ? '1' : undefined,
      AIGAME_STUDIO_P37_REIMPORT_ONLY: reimportOnly ? '1' : undefined,
      AIGAME_STUDIO_P37_IMPORT_ONLY: importOnly ? '1' : undefined,
      AIGAME_STUDIO_P37_EXTERNAL_FORMAT: externalFormat,
      AIGAME_STUDIO_P38_KNOWLEDGE_ONLY: knowledgeOnly ? '1' : undefined,
      AIGAME_STUDIO_P37_SHAPE_PARITY: shapeParity ? '1' : undefined,
      AIGAME_STUDIO_P37_TEXTURE_PARITY: textureParity ? '1' : undefined,
    },
  },
);
assert.equal(
  result.status,
  0,
  result.stdout + result.stderr + String(result.error ?? ''),
);
assert.match(
  result.stdout,
  knowledgeOnly
    ? /\[p38-knowledge-ui\].*"result":"passed"/u
    : externalFormat
      ? /\[p37-external-ui\].*"result":"passed"/u
      : importOnly
        ? /\[p37-import-only\].*"result":"passed"/u
        : reimportOnly
          ? /\[p37-reimport-only\].*"result":"passed"/u
          : resourceViewportOnly
            ? /\[p37-resource-viewport-only\].*"result":"passed"/u
            : /\[p36-model-ui\].*"result":"passed"/u,
);
console.log(result.stdout);
