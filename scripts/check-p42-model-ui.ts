import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import electron from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { controlBustFixture } from './fixtures/control-bust.ts';
import { controlPropFixture } from './fixtures/control-prop.ts';
import { defaultSweep } from '../studio/model/model-sweep.ts';

const root = resolve(process.cwd());
const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-p42-client-'));
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: join(root, 'templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'mesh',
  name: 'P42 control mesh',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: join(root, 'target/debug/kernelctl.exe'),
});
registry.execute('model.create', {
  path: 'models/control.model.json',
  expectedSourceHash: null,
  recipe: {
    schemaVersion: '1.1.0',
    generatorVersion: 'forgepilot-static-2',
    modelId: 'model:control',
    name: 'Control mesh',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      { id: 'material:clay', name: 'Clay', baseColor: [0.7, 0.6, 0.5, 1] },
    ],
    parts: [
      {
        id: 'part:surface',
        name: 'Surface',
        parentId: null,
        materialId: 'material:clay',
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
        geometry: {
          kind: 'controlMesh',
          subdivision: process.argv.includes('--subdivision') ? 2 : 0,
          shading: 'smooth',
          mesh: {
            schemaVersion: '1.0.0',
            vertices: [
              { id: 'vertex:a', position: [0, 0, 0] },
              { id: 'vertex:b', position: [1, 0, 0] },
              { id: 'vertex:c', position: [0, 1, 0] },
            ],
            edges: [
              { id: 'edge:ab', vertices: ['vertex:a', 'vertex:b'] },
              { id: 'edge:bc', vertices: ['vertex:b', 'vertex:c'] },
              { id: 'edge:ca', vertices: ['vertex:c', 'vertex:a'] },
            ],
            faces: [
              {
                id: 'face:surface',
                vertices: ['vertex:a', 'vertex:b', 'vertex:c'],
                edges: ['edge:ab', 'edge:bc', 'edge:ca'],
              },
            ],
          },
        },
      },
    ],
  },
});
registry.execute('model.create', {
  path: 'models/legacy-control.model.json',
  expectedSourceHash: null,
  recipe: {
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:legacy-control',
    name: 'Legacy control',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      { id: 'material:clay', name: 'Clay', baseColor: [0.7, 0.6, 0.5, 1] },
    ],
    parts: [],
  },
});
if (process.argv.includes('--uv')) {
  const path = 'models/control.model.json';
  const source = readFileSync(join(project.root, path), 'utf8');
  const geometry = JSON.parse(source).parts[0].geometry;
  geometry.mesh.vertices.push(
    { id: 'vertex:d', position: [1, 1, 0] },
    { id: 'vertex:e', position: [2, 0, 0] },
    { id: 'vertex:f', position: [3, 0, 0] },
    { id: 'vertex:g', position: [2, 1, 0] },
  );
  geometry.mesh.edges.push(
    { id: 'edge:bd', vertices: ['vertex:b', 'vertex:d'] },
    { id: 'edge:dc', vertices: ['vertex:d', 'vertex:c'] },
    { id: 'edge:ef', vertices: ['vertex:e', 'vertex:f'] },
    { id: 'edge:fg', vertices: ['vertex:f', 'vertex:g'] },
    { id: 'edge:ge', vertices: ['vertex:g', 'vertex:e'] },
  );
  geometry.mesh.faces.push(
    {
      id: 'face:neighbor',
      vertices: ['vertex:b', 'vertex:d', 'vertex:c'],
      edges: ['edge:bd', 'edge:dc', 'edge:bc'],
    },
    {
      id: 'face:separate',
      vertices: ['vertex:e', 'vertex:f', 'vertex:g'],
      edges: ['edge:ef', 'edge:fg', 'edge:ge'],
    },
  );
  registry.execute('model.edit', {
    path,
    expectedSourceHash: createHash('sha256').update(source).digest('hex'),
    operations: [
      { kind: 'part.update', partId: 'part:surface', patch: { geometry } },
    ],
  });
}
if (process.argv.includes('--bust'))
  registry.execute('model.create', {
    path: 'models/bust.model.json',
    expectedSourceHash: null,
    recipe: controlBustFixture(),
  });
if (process.argv.includes('--prop'))
  registry.execute('model.create', {
    path: 'models/vessel.model.json',
    expectedSourceHash: null,
    recipe: controlPropFixture(),
  });
if (process.argv.includes('--sweep')) {
  const recipe = controlPropFixture();
  recipe.parts[0].geometry = defaultSweep();
  registry.execute('model.create', {
    path: 'models/sweep.model.json',
    expectedSourceHash: null,
    recipe,
  });
}
registry.dispose();
manager.closeProject();
if (process.argv.includes('--material')) {
  const path = join(project.root, 'models/control.model.json'),
    recipe = JSON.parse(readFileSync(path, 'utf8'));
  recipe.materials[0].sourceMaterialId = 'material:shared';
  writeFileSync(path, JSON.stringify(recipe));
  const source = JSON.stringify({
    schemaVersion: '1.0.0',
    materialId: 'material:shared',
    name: 'Shared',
    baseColor: [0.1, 0.2, 0.9, 1],
  });
  mkdirSync(join(project.root, 'assets/materials'), { recursive: true });
  writeFileSync(
    join(project.root, 'assets/materials/shared.material.json'),
    source,
  );
  const manifestPath = join(project.root, 'assets/asset-manifest.json'),
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.assets.push({
    id: 'material:shared',
    kind: 'material',
    status: 'ready',
    mime: 'application/json',
    path: 'assets/materials/shared.material.json',
    bytes: Buffer.byteLength(source),
    sha256: createHash('sha256').update(source).digest('hex'),
  });
  writeFileSync(manifestPath, JSON.stringify(manifest));
}
const result = spawnSync(
  electron as unknown as string,
  [join(root, 'dist/electron/main/main.js')],
  {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120_000,
    env: {
      ...process.env,
      AIGAME_STUDIO_ROOT: root,
      AIGAME_STUDIO_USER_DATA: join(scratch, 'profile'),
      AIGAME_STUDIO_P36_GATE_PROJECT: project.root,
      AIGAME_STUDIO_P42_CONTROL_ONLY: '1',
      AIGAME_STUDIO_P43_UV_ONLY: process.argv.includes('--uv') ? '1' : '',
      AIGAME_STUDIO_P43_MATERIAL_ONLY: process.argv.includes('--material')
        ? '1'
        : '',
      AIGAME_STUDIO_P42_BUST_ONLY: process.argv.includes('--bust') ? '1' : '',
      AIGAME_STUDIO_P42_PROP_ONLY: process.argv.includes('--prop') ? '1' : '',
      AIGAME_STUDIO_P42_SWEEP_ONLY: process.argv.includes('--sweep') ? '1' : '',
      AIGAME_STUDIO_P42_LOFT_ONLY: process.argv.includes('--loft') ? '1' : '',
    },
  },
);
assert.equal(
  result.status,
  0,
  result.stdout + result.stderr + String(result.error ?? ''),
);
assert.match(result.stdout, /\[p42-client\].*"result":"passed"/u);
console.log(result.stdout);
