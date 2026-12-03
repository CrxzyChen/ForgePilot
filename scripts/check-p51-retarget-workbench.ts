import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-retarget-workbench-'));
const app = join(evidence, 'app'),
  project = join(evidence, 'project');
mkdirSync(app);
cpSync(fixture.root, project, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const manifest = JSON.parse(
  readFileSync(join(project, 'project.aigame.json'), 'utf8'),
);
const sceneFile = join(project, manifest.entry.scene);
const scene = JSON.parse(readFileSync(sceneFile, 'utf8'));
scene.objects = scene.objects.filter(
  (o: { components: { data: { socketBinding?: unknown } }[] }) =>
    !o.components.some((c) => c.data.socketBinding),
);
const animated = scene.objects
  .flatMap(
    (o: { components: { data: { animation?: unknown; mesh?: string } }[] }) =>
      o.components,
  )
  .find((c: { data: { animation?: unknown } }) => c.data.animation);
animated.data.mesh = fixture.mesh;
delete animated.data.animation;
if (process.argv.includes('--root')) {
  animated.data.animation = structuredClone(fixture.binding);
  const data = animated.data as {
    animation: typeof fixture.binding;
    rootMotion?: unknown;
  };
  delete data.rootMotion;
  Object.assign(data.animation.state, {
    positionTick: 15,
    anchorTick: 0,
    playing: false,
  });
}
writeFileSync(sceneFile, JSON.stringify(scene, null, 2));
for (const name of ['templates', 'assets', 'bin', 'target'])
  symlinkSync(resolve(name), join(app, name), 'junction');
mkdirSync(join(app, 'artifacts'));
writeFileSync(join(app, 'package.json'), readFileSync('package.json'));
const started = Date.now();
const build = spawnSync(process.execPath, ['scripts/build-electron.mjs'], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 60000,
  env: {
    ...process.env,
    AIGAME_STUDIO_BUILD_OUTPUT: join(app, 'dist/electron'),
  },
});
writeFileSync(join(evidence, 'build.log'), build.stdout + build.stderr);
assert.equal(build.status, 0, build.stderr);
console.log('Isolated build seconds:', (Date.now() - started) / 1000);
const runtime = Date.now();
const run = spawnSync(
  electron as unknown as string,
  [join(app, 'dist/electron/main/main.js')],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 90000,
    env: {
      ...process.env,
      AIGAME_STUDIO_USER_DATA: join(evidence, 'user-data'),
      AIGAME_STUDIO_P36_GATE_PROJECT: project,
      AIGAME_STUDIO_P51_RETARGET_ONLY: '1',
      AIGAME_STUDIO_RETARGET_ROOT: process.argv.includes('--root') ? '1' : '0',
      AIGAME_STUDIO_RETARGET_TARGET: fixture.binding.sourcePath,
      AIGAME_STUDIO_RETARGET_SOURCE: fixture.binding.retarget.sourcePath,
      AIGAME_STUDIO_RETARGET_PROFILE: fixture.binding.retarget.profilePath,
      AIGAME_STUDIO_RETARGET_CLIP: fixture.binding.state.clipId,
    },
  },
);
writeFileSync(join(evidence, 'run.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr + '\n' + evidence);
assert(run.stdout.includes('[p51-retarget-editor]'));
console.log(
  process.argv.includes('--root') ? 'PASS retarget root Inspector toggle, cancel, undo, reopen and visible world pose:' : 'PASS mapping Workbench save, cancel, reopen, undo and geometry:',
  evidence,
  'run seconds:',
  (Date.now() - runtime) / 1000,
);
