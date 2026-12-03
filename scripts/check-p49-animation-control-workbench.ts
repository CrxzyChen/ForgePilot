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

const evidence = mkdtempSync(resolve('artifacts/p49-animation-control-full-'));
const appRoot = join(evidence, 'app'),
  project = join(evidence, 'project');
mkdirSync(appRoot);
cpSync(resolve(process.argv[2]), project, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const manifest = JSON.parse(
  readFileSync(join(project, 'project.aigame.json'), 'utf8'),
);
const scenePath = join(project, manifest.entry.scene);
const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
if (
  !scene.objects.some((o: { components: { type: string }[] }) =>
    o.components.some((c) => c.type === 'render:camera3d'),
  )
) {
  scene.objects.push({
    id: 'object:layer-test-camera',
    name: 'Layer test camera',
    enabled: true,
    visible: true,
    locked: false,
    parentId: null,
    order: scene.objects.length,
    components: [
      {
        id: 'component:layer-test-camera-transform',
        type: 'core:transform3d',
        enabled: true,
        data: {
          position: { x: 1, y: 1, z: 5 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
      },
      {
        id: 'component:layer-test-camera',
        type: 'render:camera3d',
        enabled: true,
        data: {
          primary: true,
          fieldOfView: 60,
          near: 0.1,
          far: 1000,
          clearColor: '#081018',
        },
      },
    ],
  });
}
let meshIndex = 0;
for (const object of scene.objects) {
  if (
    object.components.some(
      (c: { data: Record<string, unknown> }) => c.data.rootMotion,
    )
  )
    object.name = 'Animation owner';
  if (
    object.components.some(
      (c: { data: Record<string, unknown> }) => c.data.socketBinding,
    )
  )
    object.name = 'Socket follower';
  const transform = object.components.find(
    (c: { type: string }) => c.type === 'core:transform3d',
  );
  if (
    object.components.some(
      (c: { type: string }) => c.type === 'render:mesh3d',
    ) &&
    transform
  )
    transform.data.position = { x: meshIndex++ * 1.5, y: 0, z: 0 };
  if (
    object.components.some(
      (c: { type: string }) => c.type === 'render:camera3d',
    ) &&
    transform
  ) {
    transform.data.position = { x: 1, y: 1, z: 5 };
    transform.data.rotation = { x: 0, y: 0, z: 0 };
  }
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
      AIGAME_STUDIO_P49_CONTROL_ONLY: '1',
    },
  },
);
writeFileSync(join(evidence, 'run.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr + '\n' + evidence);
assert(run.stdout.includes('[p49-animation-control-workbench]'));
console.log(
  'PASS full animation control Workbench preview and reopen: ' + evidence,
);
