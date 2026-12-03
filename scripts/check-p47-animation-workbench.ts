import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
const root = mkdtempSync(resolve('artifacts/p47-full-'));
const appRoot = join(root, 'app');
mkdirSync(appRoot);
for (const name of ['templates', 'assets', 'bin', 'target'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
mkdirSync(join(appRoot, 'artifacts'));
writeFileSync(join(appRoot, 'package.json'), readFileSync('package.json'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(root, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: root,
  name: 'Animation Full Workbench',
});
manager.closeProject();
mkdirSync(join(project.root, 'animations'));
const source = JSON.parse(
  readFileSync(
    'tests/fixtures/animation/analytic-chain.animation.json',
    'utf8',
  ),
);
source.skins = [];
writeFileSync(
  join(project.root, 'animations/check.animation.json'),
  JSON.stringify(source, null, 2),
);
const build = spawnSync(process.execPath, ['scripts/build-electron.mjs'], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 60000,
  env: {
    ...process.env,
    AIGAME_STUDIO_BUILD_OUTPUT: join(appRoot, 'dist/electron'),
  },
});
writeFileSync(join(root, 'build.log'), build.stdout + build.stderr);
assert.equal(build.status, 0, build.stderr);
const run = spawnSync(
  electron as unknown as string,
  [join(appRoot, 'dist/electron/main/main.js')],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 45000,
    env: {
      ...process.env,
      AIGAME_STUDIO_USER_DATA: join(root, 'user-data'),
      AIGAME_STUDIO_P36_GATE_PROJECT: project.root,
      AIGAME_STUDIO_P47_ANIMATION_ONLY: '1',
    },
  },
);
writeFileSync(join(root, 'run.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
assert(run.stdout.includes('[p47-workbench]'));
console.log(run.stdout, root);
