import { animationChainGlb } from './fixtures/animation-chain-glb.ts';
import { animationPlayerGlb } from './fixtures/animation-player-glb.ts';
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
const root = mkdtempSync(resolve('artifacts/p48-import-full-'));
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
  name: 'Animation Import Workbench',
  preset: 'empty-3d',
});
manager.closeProject();
const chain = process.argv.includes('--chain');
writeFileSync(
  join(project.root, 'source.glb'),
  chain ? animationChainGlb() : animationPlayerGlb(),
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
    timeout: 90000,
    env: {
      ...process.env,
      AIGAME_STUDIO_USER_DATA: join(root, 'user-data'),
      AIGAME_STUDIO_P36_GATE_PROJECT: project.root,
      AIGAME_STUDIO_P48_IMPORT_ONLY: '1',
      AIGAME_STUDIO_P48_CHAIN: chain ? '1' : '0',
    },
  },
);
writeFileSync(join(root, 'run.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
assert(run.stdout.includes('[p48-import-workbench]'));
console.log(run.stdout, root);
