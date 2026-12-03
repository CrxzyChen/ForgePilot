import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
  cpSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
import { createHash } from 'node:crypto';
const evidence = mkdtempSync(resolve('artifacts/p49-machine-full-'));
const appRoot = join(evidence, 'app'),
  project = join(evidence, 'project');
mkdirSync(appRoot);
cpSync(resolve(process.argv[2]), project, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
// Keep the fade active through the runtime's initial 60-tick batch so the
// full Workbench observation cannot accidentally cover only the final clip.
const manifest = JSON.parse(
  readFileSync(join(project, 'project.aigame.json'), 'utf8'),
);
const scenePath = join(project, manifest.entry.scene);
const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
for (const object of scene.objects)
  for (const component of object.components) {
    const binding = component.data.animation;
    if (!binding?.machine) continue;
    const path = join(project, binding.machine.path);
    const machine = JSON.parse(readFileSync(path, 'utf8'));
    machine.transitions.forEach((transition: { durationTicks: number }) => {
      transition.durationTicks = 120;
    });
    const text = JSON.stringify(machine);
    writeFileSync(path, text);
    binding.machine.checkpoint.machineHash = createHash('sha256')
      .update(text)
      .digest('hex');
  }
writeFileSync(scenePath, JSON.stringify(scene));
for (const name of ['templates', 'assets', 'bin', 'target'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
mkdirSync(join(appRoot, 'artifacts'));
writeFileSync(join(appRoot, 'package.json'), readFileSync('package.json'));
const build = spawnSync(process.execPath, ['scripts/build-electron.mjs'], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 60000,
  env: {
    ...process.env,
    AIGAME_STUDIO_BUILD_OUTPUT: join(appRoot, 'dist/electron'),
  },
});
writeFileSync(join(evidence, 'build.log'), build.stdout + build.stderr);
assert.equal(build.status, 0, build.stderr);
const run = spawnSync(
  electron as unknown as string,
  [join(appRoot, 'dist/electron/main/main.js')],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: {
      ...process.env,
      AIGAME_STUDIO_USER_DATA: join(evidence, 'user-data'),
      AIGAME_STUDIO_P36_GATE_PROJECT: project,
      AIGAME_STUDIO_P49_MACHINE_ONLY: '1',
    },
  },
);
writeFileSync(join(evidence, 'run.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr + '\n' + evidence);
assert(run.stdout.includes('[p49-machine-workbench]'));
console.log(
  'PASS full machine Workbench binding, run/pause and reopen: ' + evidence,
);
