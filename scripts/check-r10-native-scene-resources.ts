import assert from 'node:assert/strict';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';

const base = resolve('artifacts/r10-native-scene-resources-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const sources = [
  'scripts/check-r10-native-scene-resources.ts',
  'docs/testing/R10-NATIVE-SCENE-RESOURCES-v1.json',
  'crates/player/src/main.rs',
  'crates/player/src/native_persistence_window.rs',
  'crates/player/src/native_scene_resource_tests.rs',
  'crates/player/src/resources/read.rs',
  'crates/player/src/resources/pool.rs',
  'crates/player/src/native_player_worker.rs',
  'crates/player/src/native_player_scenes.rs',
  'studio/workspace/player-build-service.ts',
];
const before = Object.fromEntries(sources.map((p) => [p, hash(p)]));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
});
const { root } = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Scene resource lifecycle',
  preset: 'empty-2d',
  initializeGit: false,
});
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value, null, 2));
const native = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
const resources = ['shared', 'a-mesh', 'b-mesh'].map((id) => {
  const path = `assets/${id}.obj`;
  writeFileSync(
    join(root, path),
    `v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n# ${id}\n`,
  );
  return {
    id: `fixture:${id}`,
    kind: 'mesh',
    projectPath: path,
    sourceHash: hash(join(root, path)),
  };
});
function scene(name: string, mesh: string) {
  return {
    schemaVersion: '2.0.0-alpha.1',
    id: `fixture:${name}`,
    name,
    space: '3d',
    objects: ['shared', 'unique', 'camera'].map((id, index) => ({
      id: `fixture:${id}`,
      name: id,
      parentId: null,
      enabled: true,
      visible: true,
      locked: false,
      order: index,
      components: [
        {
          id: 'instance:t',
          type: 'core:transform3d',
          enabled: true,
          data: {
            position: {
              x: index === 0 ? -0.7 : index === 1 ? 0.7 : 0,
              y: 0,
              z: index === 2 ? 4 : 0,
            },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
        },
        ...(index === 2
          ? [
              {
                id: 'instance:camera',
                type: 'render:camera3d',
                enabled: true,
                data: {
                  fieldOfView: 60,
                  near: 0.1,
                  far: 100,
                  primary: true,
                  clearColor: '#101820',
                },
              },
            ]
          : [
              {
                id: 'instance:m',
                type: 'render:mesh3d',
                enabled: true,
                data: {
                  primitive: 'cube',
                  mesh: index === 0 ? 'fixture:shared' : `fixture:${mesh}`,
                  material: '',
                },
              },
              {
                id: 'instance:c',
                type: 'render:material',
                enabled: true,
                data: {
                  color:
                    index === 0
                      ? '#44ff66'
                      : name === 'a'
                        ? '#ffaa44'
                        : '#4488ff',
                  roughness: 0.7,
                  texture: '',
                },
              },
            ]),
      ],
    })),
  };
}
const manifest = {
  ...native,
  version: 'game-project/7',
  prefabs: [],
  persistence: 'native-persistence-mailbox/2',
  builtin_components: [
    'core:transform3d',
    'render:camera3d',
    'render:mesh3d',
    'render:material',
  ],
  input_actions: { 'input:scene': 'number' },
  systems: [
    {
      id: 'fixture:system',
      module: 'fixture:module',
      export: 'run',
      writable: [],
      object_namespace: 'fixture',
    },
  ],
};
for (const name of ['a', 'b']) {
  const scenePath = name === 'a' ? native.scene : 'scenes/b.game.json';
  put(scenePath, scene(name, `${name}-mesh`));
  put(`assets/${name}-resources.json`, {
    version: 'native-resource-catalog/1',
    resources: resources.filter(
      (r) => r.id === 'fixture:shared' || r.id === `fixture:${name}-mesh`,
    ),
  });
  const modulePath = `scripts/${name}.ts`;
  writeFileSync(
    join(root, modulePath),
    `export const run={onFixedUpdate(ctx){const value=ctx.readInput('input:scene');if(value===1)ctx.requestScene('fixture:${name === 'a' ? 'b' : 'a'}');else if(value===2)ctx.requestScene('fixture:missing');}};`,
  );
  put(name === 'a' ? 'scripts/runtime.json' : 'scripts/b.json', {
    ...manifest,
    scene: scenePath,
    resource_catalog: `assets/${name}-resources.json`,
    modules: [{ id: 'fixture:module', source: modulePath }],
  });
}
put('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes: {
    'fixture:a': { manifest: 'scripts/runtime.json' },
    'fixture:b': { manifest: 'scripts/b.json' },
  },
});
put('input/actions.json', {
  schemaVersion: '1.0.0',
  actions: [{ id: 'input:scene', bindings: ['KeyN'] }],
});
const prepared = prepareNativePlayerPackage(
  root,
  { id: 'fixture:scene-resources', name: 'Scene resources', version: '1' },
  native.scene,
  'test',
);
const isolated = join(output, 'game');
mkdirSync(join(isolated, 'assets'), { recursive: true });
for (const resource of prepared.resources)
  copyFileSync(
    join(root, resource.projectPath),
    join(isolated, resource.projectPath),
  );
const packagePath = join(isolated, 'player-package.json');
writeFileSync(packagePath, JSON.stringify(prepared.payload));
function run(
  binary: string,
  args: string[],
  name: string,
  env: Record<string, string> = {},
) {
  const result = spawnSync(binary, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  writeFileSync(
    join(output, `${name}.txt`),
    `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  );
  if (result.status !== 0)
    writeFileSync(
      join(output, 'result.json'),
      JSON.stringify(
        {
          status: 'FAIL',
          phase: name,
          exitCode: result.status,
          error: String(result.error ?? result.stderr),
        },
        null,
        2,
      ),
    );
  assert.equal(
    result.status,
    0,
    `${name}: ${result.error ?? result.stderr ?? result.stdout}`,
  );
  return result.stdout;
}
const compiled = run(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    '--bin',
    'ai-game-player',
    '--no-run',
    '--message-format=json',
  ],
  'compile',
)
  .split(/\r?\n/u)
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const executable = compiled.find(
  (r) =>
    r.reason === 'compiler-artifact' &&
    r.target.name === 'ai-game-player' &&
    r.profile.test &&
    r.executable,
)?.executable;
assert.equal(typeof executable, 'string');
run(executable, ['resource_lane', '--nocapture'], 'lane-regression');
run(
  executable,
  ['native_persistence_window', '--nocapture'],
  'window-regression',
);
run(
  executable,
  [
    'native_scene_resource_tests::',
    '--ignored',
    '--nocapture',
    '--test-threads=1',
  ],
  'gpu-scene-tests',
  {
    AIGAME_SCENE_RESOURCE_PACKAGE: packagePath,
    AIGAME_STATIC_RESOURCE_ARTIFACTS: join(output, 'same-key'),
  },
);
for (const test of [
  'static_resource_tests::static_resource_background_read_and_presentation',
  'static_texture_async_tests::static_resource_texture_background_budget_and_cancellation',
]) {
  run(
    executable,
    ['--exact', test, '--ignored', '--nocapture'],
    test.split('::')[1],
    { AIGAME_STATIC_RESOURCE_ARTIFACTS: join(output, 'regression') },
  );
}
const scenes = JSON.parse(
  readFileSync(join(isolated, 'scene-resources-result.json'), 'utf8'),
);
const identical = JSON.parse(
  readFileSync(join(output, 'same-key/identical-key-result.json'), 'utf8'),
);
assert.equal(scenes.status, 'PASS');
assert.equal(scenes.cycles.length, 100);
assert.equal(identical.status, 'PASS');
const after = Object.fromEntries(sources.map((p) => [p, hash(p)]));
assert.deepEqual(after, before);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      version: 'r10-native-scene-resources/1',
      status: 'PASS',
      sources: after,
      binaryHash: hash(executable),
      packageHash: hash(packagePath),
      sceneResult: 'game/scene-resources-result.json',
      identicalKeyResult: 'same-key/identical-key-result.json',
      capture: 'game/final.png',
      notCovered: [
        'OS input',
        'real window surface',
        'device loss',
        'whole process memory qualification',
        'native animated or audio resource lifecycle',
        'performance timing qualification',
      ],
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: 'PASS', output }));
