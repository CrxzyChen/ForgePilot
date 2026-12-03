import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
  cpSync,
  readdirSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import electron from 'electron';

const evidence = mkdtempSync(resolve('artifacts/p51-weight-full-'));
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
  process.argv.includes('--elbow') ||
  process.argv.includes('--constraints')
) {
  const sourcePath = readdirSync(join(project, 'animations'))
    .map((name) => 'animations/' + name)
    .find(
      (path) =>
        path.endsWith('.animation.json') &&
        JSON.parse(readFileSync(join(project, path), 'utf8')).animationId ===
          (process.argv.includes('--constraints')
            ? 'animation:r8-arm'
            : 'animation:r8-elbow'),
    )!;
  assert(sourcePath);
  const source = JSON.parse(readFileSync(join(project, sourcePath), 'utf8'));
  const component = scene.objects
    .flatMap(
      (o: { components: { data: { animation?: unknown; mesh?: string } }[] }) =>
        o.components,
    )
    .find((c: { data: { animation?: unknown } }) => c.data.animation);
  component.data.mesh = source.skins[0].meshResourceId;
  component.data.animation = { sourcePath, skinId: source.skins[0].id };
}
if (process.argv.includes('--authored')) {
  type AnimatedComponent = {
    data: { animation?: { sourcePath: string; skinId: string } };
  };
  const component = scene.objects
    .flatMap((o: { components: AnimatedComponent[] }) => o.components)
    .find((c: AnimatedComponent) => c.data.animation);
  const prior = component.data.animation;
  const source = JSON.parse(
    readFileSync(join(project, prior.sourcePath), 'utf8'),
  );
  const sourcePath = 'animations/timeline-authored.animation.json';
  if (process.argv.includes('--blended-weights')) {
    const skin = source.skins[0];
    const first = skin.vertices[0].influences[0].boneId;
    const second = skin.bindings.find(
      (b: { boneId: string }) => b.boneId !== first,
    ).boneId;
    for (const vertex of skin.vertices)
      if (
        vertex.influences.length === 1 &&
        vertex.influences[0].boneId === first
      )
        vertex.influences = [
          { boneId: first, weight: 0.5 },
          { boneId: second, weight: 0.5 },
        ];
  }
  if (process.argv.includes('--moving-root')) {
    const root = source.skeletons[0].bones.find(
      (b: { parentId: string | null }) => b.parentId === null,
    );
    const clip = source.clips[0];
    clip.tracks.push({
      id: 'track:root-observation',
      target: { kind: 'bone', id: root.id },
      path: 'translation',
      interpolation: 'LINEAR',
      keys: [
        {
          id: 'key:root-observation-start',
          tick: 0,
          value: root.pose.translation,
        },
        {
          id: 'key:root-observation-end',
          tick: clip.durationTicks,
          value: root.pose.translation.map(
            (v: number, i: number) => v + (i === 0 ? 1 : i === 2 ? 0.5 : 0),
          ),
        },
      ],
    });
  }
  writeFileSync(join(project, sourcePath), JSON.stringify(source));
  component.data.animation = {
    schemaVersion: '1.3.0',
    descriptorPath: null,
    sourcePath,
    skinId: prior.skinId,
    state: {
      schemaVersion: '1.0.0',
      instanceId: 'animation-instance:timeline-authored',
      animationId: source.animationId,
      clipId: source.clips[0].id,
      simulationTicksPerSecond: source.ticksPerSecond,
      anchorTick: 0,
      positionTick: 0,
      speed: { numerator: 1, denominator: 1 },
      playing: false,
      loop: false,
    },
  };
}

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

for (const object of scene.objects) {
  const transform = object.components.find(
    (c: { type: string }) => c.type === 'core:transform3d',
  );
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
if (process.argv.includes('--constraints')) {
  scene.objects = scene.objects.filter(
    (o: { components: { data: { socketBinding?: unknown } }[] }) =>
      !o.components.some((c) => c.data.socketBinding),
  );
  writeFileSync(scenePath, JSON.stringify(scene));
}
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
      AIGAME_STUDIO_P51_CONSTRAINT_ONLY: process.argv.includes('--constraints')
        ? '1'
        : '0',
      AIGAME_STUDIO_P51_WEIGHT_ONLY: process.argv.includes('--elbow')
        ? '0'
        : '1',
      AIGAME_STUDIO_P51_ELBOW_ONLY: process.argv.includes('--elbow')
        ? '1'
        : '0',
    },
  },
);
writeFileSync(join(evidence, 'run.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr + '\n' + evidence);
assert(
  run.stdout.includes(
    process.argv.includes('--constraints')
      ? '[p51-constraint-editor]'
      : process.argv.includes('--elbow')
        ? '[p51-elbow-editor]'
        : '[p51-weight-editor]',
  ),
);
console.log(
  (process.argv.includes('--constraints')
    ? 'PASS IK constraints Workbench preview, cancel, save, reopen, undo and narrow layout: '
    : process.argv.includes('--elbow')
      ? 'PASS continuous elbow Studio deformation, weights and reopen: '
      : 'PASS weight brush Workbench pointer, saved reopen and undo: ') +
    evidence,
);
