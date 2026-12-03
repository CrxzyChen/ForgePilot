import assert from 'node:assert/strict';
import {
  cpSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';

const evidence = resolve('artifacts/r10-native-player-scenes-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const sources = [
  'docs/testing/R10-NATIVE-PLAYER-SCENES-v1.json',
  'scripts/check-r10-native-player-scenes.ts',
  'studio/compiler/native-scene-catalog.ts',
  'studio/workspace/player-build-service.ts',
  'studio/workspace/studio-game-build-service.ts',
  'crates/player/src/native_player.rs',
  'crates/player/src/native_player_scenes.rs',
  'crates/player/src/native_player_scenes_test.rs',
  'crates/player/src/native_player_save.rs',
  'crates/player/src/native_player_worker.rs',
  'crates/player/src/native_player_persistence_dispatch.rs',
  'crates/player/src/native_persistence_window.rs',
  'crates/player/src/native_persistence_window_test.rs',
  'crates/player/src/main.rs',
];
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const before = Object.fromEntries(sources.map((p) => [p, hash(p)]));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Compiled scene delivery',
  preset: 'empty-2d',
  initializeGit: false,
});
const root = project.root;
cpSync(resolve('fixtures/r10/native-render-2d'), root, { recursive: true });
function write(path: string, value: unknown) {
  writeFileSync(join(root, path), JSON.stringify(value, null, 2));
}
const manifest = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
manifest.persistence = 'native-persistence-mailbox/2';
write('scripts/runtime.json', manifest);
const scene = JSON.parse(readFileSync(join(root, manifest.scene), 'utf8'));
scene.id = 'fixture:second';
scene.name = 'Second';
scene.objects[1].components[0].data.position.x = 100;
write('scenes/second.game.json', scene);
write('scripts/second.json', {
  ...manifest,
  scene: 'scenes/second.game.json',
  modules: [{ id: 'fixture:movement', source: 'scripts/second.ts' }],
  input_actions: { 'input:move': 'number', 'input:new': 'number' },
});
write('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes: {
    'fixture:second': { manifest: 'scripts/second.json' },
    'fixture:entry': { manifest: 'scripts/runtime.json' },
  },
});
write('input/actions.json', {
  schemaVersion: '1.0.0',
  actions: [
    { id: 'input:move', bindings: ['ArrowRight'] },
    { id: 'input:new', bindings: ['KeyN'] },
  ],
});
writeFileSync(
  join(root, 'scripts/movement.ts'),
  "export const movement={onFixedUpdate(ctx){if(ctx.tick===0){ctx.requestScene('fixture:second');ctx.requestSave('cancelled');}}};",
);
writeFileSync(
  join(root, 'scripts/second.ts'),
  "export const movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readField('fixture:actor','instance:transform','/position/x')+(ctx.readInput('input:move')??0));}};",
);
const prepared = prepareNativePlayerPackage(
  root,
  { id: 'fixture:game', name: 'Scene test', version: '1' },
  manifest.scene,
  'test',
);
assert.equal(prepared.payload.runtime.native.version, 'native-player/4');
assert.deepEqual(
  prepared.reachability.scenes,
  [String(manifest.scene), 'scenes/second.game.json'].sort(),
);
assert.deepEqual(prepared.reachability.scripts, [
  'scripts/movement.ts',
  'scripts/second.ts',
]);
assert.equal(prepared.scenes.length, 3);
// Export rejects invalid paths and validates every target, not just the entry.
write('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes: { 'fixture:second': { manifest: '../outside.json' } },
});
assert.throws(() =>
  prepareNativePlayerPackage(
    root,
    { id: 'fixture:game', name: 'Scene test', version: '1' },
    manifest.scene,
    'test',
  ),
);
write('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes: {
    'fixture:second': { manifest: 'scripts/second.json' },
    'fixture:entry': { manifest: 'scripts/runtime.json' },
  },
});

// A catalog-only target contributes resources even though the entry has none.
writeFileSync(
  join(root, 'assets/target.obj'),
  'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n',
);
const targetResource = {
  id: 'fixture:mesh',
  kind: 'mesh',
  projectPath: 'assets/target.obj',
  sourceHash: hash(join(root, 'assets/target.obj')),
};
write('assets/target-resources.json', {
  version: 'native-resource-catalog/1',
  resources: [targetResource],
});
const resourceManifest = {
  ...manifest,
  version: 'game-project/7',
  builtin_components: ['core:transform2d', 'render:camera2d', 'render:shape2d'],
  registry: 'capabilities/resource-components.json',
  prefabs: [],
  resource_catalog: 'assets/target-resources.json',
};
write('capabilities/resource-components.json', {
  schemaVersion: '2.0.0-alpha.1',
  components: [],
});
write('scripts/resources.json', resourceManifest);
const resourceScenes = {
  version: 'native-scene-catalog/1',
  scenes: {
    'fixture:second': { manifest: 'scripts/second.json' },
    'fixture:entry': { manifest: 'scripts/runtime.json' },
    'fixture:resources': { manifest: 'scripts/resources.json' },
  },
};
write('scripts/scenes.json', resourceScenes);
const resourcePackage = prepareNativePlayerPackage(
  root,
  { id: 'fixture:game', name: 'Scene test', version: '1' },
  manifest.scene,
  'test',
);
assert.deepEqual(resourcePackage.resources, [targetResource]);
assert.deepEqual(resourcePackage.reachability.assets, ['assets/target.obj']);
write('assets/shared-resources.json', {
  version: 'native-resource-catalog/1',
  resources: [
    {
      sourceHash: targetResource.sourceHash,
      projectPath: targetResource.projectPath,
      kind: targetResource.kind,
      id: targetResource.id,
    },
  ],
});
write('scripts/shared-resources.json', {
  ...resourceManifest,
  resource_catalog: 'assets/shared-resources.json',
});
write('scripts/scenes.json', {
  ...resourceScenes,
  scenes: {
    ...resourceScenes.scenes,
    'fixture:shared_resources': { manifest: 'scripts/shared-resources.json' },
  },
});
assert.deepEqual(
  prepareNativePlayerPackage(
    root,
    { id: 'fixture:game', name: 'Scene test', version: '1' },
    manifest.scene,
    'test',
  ).resources,
  [targetResource],
);
writeFileSync(
  join(root, 'assets/conflict.obj'),
  'v 0 0 0\nv 2 0 0\nv 0 1 0\nf 1 2 3\n',
);
write('assets/conflict-resources.json', {
  version: 'native-resource-catalog/1',
  resources: [
    {
      ...targetResource,
      projectPath: 'assets/conflict.obj',
      sourceHash: hash(join(root, 'assets/conflict.obj')),
    },
  ],
});
write('scripts/conflict.json', {
  ...resourceManifest,
  resource_catalog: 'assets/conflict-resources.json',
});
write('scripts/scenes.json', {
  ...resourceScenes,
  scenes: {
    ...resourceScenes.scenes,
    'fixture:conflict': { manifest: 'scripts/conflict.json' },
  },
});
assert.throws(
  () =>
    prepareNativePlayerPackage(
      root,
      { id: 'fixture:game', name: 'Scene test', version: '1' },
      manifest.scene,
      'test',
    ),
  { code: 'NATIVE_SCENE_RESOURCE_CONFLICT' },
);
write('scripts/scenes.json', resourceScenes);

function run(
  binary: string,
  args: string[],
  name: string,
  cwd = resolve('.'),
  extra: Record<string, string> = {},
) {
  const result = spawnSync(binary, args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...extra },
  });
  writeFileSync(
    join(output, `${name}.txt`),
    `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  );
  assert.equal(
    result.status,
    0,
    `${name}: ${result.error ?? result.stderr ?? result.stdout}`,
  );
  return result.stdout;
}
const compile = run(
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
  'test-build',
);
const compiled = compile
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
run(executable, ['player_scenes', '--nocapture'], 'rust-tests');
run(
  'cargo',
  ['build', '-p', 'ai-game-player', '--bin', 'ai-game-player'],
  'player-build',
);
const service = new StudioGameBuildService({
  projectRoot: root,
  runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
  engineVersion: '0.4.0-preview.1',
});
const built = await service.build('development');
const isolated = join(output, 'isolated');
mkdirSync(isolated);
cpSync(join(built.outputDirectory, 'game'), join(isolated, 'game'), {
  recursive: true,
});
copyFileSync(
  join(built.outputDirectory, built.executable),
  join(isolated, 'Player.exe'),
);
copyFileSync(executable, join(isolated, 'worker-test.exe'));
const packagePath = join(isolated, 'game/player-package.json');
const capsule = JSON.parse(readFileSync(packagePath, 'utf8'));
assert.equal(capsule.runtime.native.version, 'native-player/4');
assert.deepEqual(Object.keys(capsule.runtime.native.scene_catalog).sort(), [
  'fixture:entry',
  'fixture:resources',
  'fixture:second',
]);
assert.equal(
  hash(join(isolated, 'game/assets/target.obj')),
  targetResource.sourceHash,
);
renameSync(root, `${root}-offline`);
try {
  run(
    join(isolated, 'Player.exe'),
    ['--package', packagePath, '--verify'],
    'standalone-admission',
    isolated,
    {
      PATH: process.env.SystemRoot ? `${process.env.SystemRoot}\\System32` : '',
    },
  );
  run(
    join(isolated, 'worker-test.exe'),
    [
      '--exact',
      'native_player::scenes::tests::player_scenes_exported_package_actor',
      '--ignored',
      '--nocapture',
    ],
    'standalone-worker',
    isolated,
    {
      R10_PLAYER_SCENES_PACKAGE: packagePath,
      PATH: process.env.SystemRoot ? `${process.env.SystemRoot}\\System32` : '',
    },
  );
} finally {
  renameSync(`${root}-offline`, root);
}
const actor = JSON.parse(
  readFileSync(join(isolated, 'game/actor-result.json'), 'utf8'),
);
assert.equal(actor.status, 'PASS');
assert.notEqual(actor.pid, process.pid);
assert.equal(
  actor.target.payload.drawables.find(
    (d: { objectId: string }) => d.objectId === 'fixture:actor',
  ).transform2d.position[0],
  104,
);
const after = Object.fromEntries(sources.map((p) => [p, hash(p)]));
assert.deepEqual(after, before);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      version: 'r10-native-player-scenes/1',
      status: 'PASS',
      sourceHashes: after,
      binaryHashes: {
        player: hash(join(isolated, 'Player.exe')),
        workerTest: hash(join(isolated, 'worker-test.exe')),
      },
      packageHash: hash(packagePath),
      actor,
      coverage: [
        'compiled catalog export',
        'worker scene dispatch and save/load',
        'window controller synthetic input',
        'source-unavailable isolated package admission and worker execution',
      ],
      notCovered: [
        'OS input',
        'GPU async resource cancellation',
        'performance qualification',
        'crash recovery',
        'save interchange',
      ],
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: 'PASS', output }));
