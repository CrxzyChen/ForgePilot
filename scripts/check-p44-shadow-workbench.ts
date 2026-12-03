import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
const root = resolve('.'),
  evidence = mkdtempSync(resolve('artifacts/p44-shadow-workbench-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: join(root, 'templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'shadow',
  name: 'Shadow Workbench',
  preset: 'empty-3d',
  initializeGit: false,
});
manager.closeProject();
const result = spawnSync(
  electron as unknown as string,
  [join(root, 'dist/electron/main/main.js')],
  {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 90000,
    env: {
      ...process.env,
      AIGAME_STUDIO_ROOT: root,
      AIGAME_STUDIO_USER_DATA: join(evidence, 'profile'),
      AIGAME_STUDIO_P36_GATE_PROJECT: project.root,
      AIGAME_STUDIO_P44_SHADOW_ONLY: '1',
    },
  },
);
assert.equal(
  result.status,
  0,
  result.stdout + result.stderr + String(result.error ?? ''),
);
assert.match(result.stdout, /\[p44-shadow-workbench\].*"result":"passed"/);
console.log(result.stdout);
