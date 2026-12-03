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
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';

const base = resolve('artifacts/r10-native-exported-save-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const files = [
  'docs/testing/R10-NATIVE-EXPORTED-SAVE-v1.json',
  'scripts/check-r10-native-exported-save.ts',
  'crates/player/src/native_player_scene_save_test.rs',
  'crates/player/src/main.rs',
  'crates/player/src/native_player.rs',
  'crates/player/src/native_player_scenes.rs',
  'crates/player/src/native_player_save.rs',
  'crates/player/src/native_player_worker.rs',
  'crates/player/src/native_player_persistence_dispatch.rs',
  'studio/workspace/player-build-service.ts',
  'studio/workspace/studio-game-build-service.ts',
];
const before = Object.fromEntries(files.map((f) => [f, hash(f)]));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
});
const { root } = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Exported scene save',
  preset: 'empty-2d',
  initializeGit: false,
});
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value, null, 2));
const native = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
const project = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
);
project.capabilities.push('3d');
put('project.aigame.json', project);
const meshPath = 'assets/target.obj';
writeFileSync(
  join(root, meshPath),
  'v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n',
);
const mesh = {
  id: 'fixture:mesh',
  kind: 'mesh',
  projectPath: meshPath,
  sourceHash: hash(join(root, meshPath)),
};
put('assets/native-resources.json', {
  version: 'native-resource-catalog/1',
  resources: [mesh],
});
const objects = ['actor', 'camera'].map((id, index) => ({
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
        position: { x: 0, y: 0, z: index === 1 ? 4 : 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
      },
    },
    ...(index === 1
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
            data: { primitive: 'cube', mesh: 'fixture:mesh', material: '' },
          },
          {
            id: 'instance:c',
            type: 'render:material',
            enabled: true,
            data: { color: '#55bbff', roughness: 0.7, texture: '' },
          },
        ]),
  ],
}));
for (const [id, path] of [
  ['entry', native.scene],
  ['target', 'scenes/target.game.json'],
])
  put(path, {
    schemaVersion: '2.0.0-alpha.1',
    id: `fixture:${id}`,
    name: id,
    space: '3d',
    objects,
  });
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
  resource_catalog: 'assets/native-resources.json',
  input_actions: { 'input:move': 'number' },
};
const system = {
  id: 'fixture:system',
  module: 'fixture:module',
  export: 'run',
  writable: [{ object: 'fixture:actor', component: 'instance:t' }],
  object_namespace: 'fixture',
};
put('scripts/runtime.json', {
  ...manifest,
  modules: [{ id: 'fixture:module', source: 'scripts/entry.ts' }],
  systems: [system],
});
put('scripts/target.json', {
  ...manifest,
  scene: 'scenes/target.game.json',
  modules: [{ id: 'fixture:module', source: 'scripts/target.ts' }],
  systems: [
    system,
    {
      id: 'fixture:receiver',
      module: 'fixture:module',
      export: 'receiver',
      writable: [],
      object_namespace: null,
    },
  ],
});
writeFileSync(
  join(root, 'scripts/entry.ts'),
  "export const run={onFixedUpdate(ctx){if(ctx.tick===0){if(ctx.readInput('input:move')===-1)ctx.requestLoad('restart');else ctx.requestScene('fixture:checkpoint');ctx.requestSave('cancelled');}}};",
);
writeFileSync(
  join(root, 'scripts/target.ts'),
  `export const run={onFixedUpdate(ctx){
const s=ctx.getState()||{count:0};
if(ctx.tick===3){const result=ctx.takePersistenceResult(s.save);if(result?.outcome.status!=='saved'||ctx.takePersistenceResult(s.save)!==null)throw Error('save result must be consumed once');delete s.save;s.resumed=true;}
s.count++;s.random=ctx.randomU32();if(ctx.tick===2)s.save=ctx.requestSave('restart');ctx.setState(s);
ctx.emit('fixture:ping',{tick:ctx.tick});
const n=ctx.readInput('input:move')||0;ctx.writeField('fixture:actor','instance:t','/position/x',ctx.readField('fixture:actor','instance:t','/position/x')+n*0.1);
if(ctx.tick===0)ctx.spawnTyped('fixture:spawned',{});
}};
export const receiver={onEvent(e,ctx){const s=ctx.getState()||{count:0};ctx.setState({count:s.count+1,event:e.payload,random:ctx.randomU32()});}};`,
);
put('scripts/scenes.json', {
  version: 'native-scene-catalog/1',
  scenes: { 'fixture:checkpoint': { manifest: 'scripts/target.json' } },
});
put('input/actions.json', {
  schemaVersion: '1.0.0',
  actions: [{ id: 'input:move', bindings: ['ArrowRight'] }],
});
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
  'test-build',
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
run(
  'cargo',
  ['build', '-p', 'ai-game-player', '--bin', 'ai-game-player'],
  'player-build',
);
const service = new StudioGameBuildService({
  projectRoot: root,
  runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
  engineVersion: 'test',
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
copyFileSync(executable, join(isolated, 'worker-probe.exe'));
const packagePath = join(isolated, 'game/player-package.json');
const capsule = JSON.parse(readFileSync(packagePath, 'utf8'));
assert.equal(capsule.runtime.native.version, 'native-player/4');
assert.equal(
  capsule.runtime.native.scene_catalog['fixture:checkpoint'].native.version,
  'native-player/3',
);
assert.equal(hash(join(isolated, 'game', meshPath)), mesh.sourceHash);
const storage = join(isolated, 'saves');
mkdirSync(storage);
const env = {
  PATH: process.env.SystemRoot ? `${process.env.SystemRoot}\\System32` : '',
  R10_EXPORTED_SAVE_PACKAGE: packagePath,
  R10_EXPORTED_SAVE_STORAGE: storage,
};
renameSync(root, `${root}-offline`);
try {
  const verification = JSON.parse(
    run(
      join(isolated, 'Player.exe'),
      ['--package', packagePath, '--verify'],
      'package-verify',
      isolated,
      env,
    ),
  );
  assert.equal(verification.sceneSpace, '3d');
  for (const actor of ['writer', 'reader'])
    run(
      join(isolated, 'worker-probe.exe'),
      [
        '--exact',
        'native_player_worker::save_tests::scene_restore_tests::exported_scene_save_actor',
        '--ignored',
        '--nocapture',
      ],
      actor,
      isolated,
      { ...env, R10_EXPORTED_SAVE_ACTOR: actor },
    );
} finally {
  renameSync(`${root}-offline`, root);
}
const writer = JSON.parse(
  readFileSync(join(storage, 'writer-result.json'), 'utf8'),
);
const reader = JSON.parse(
  readFileSync(join(storage, 'reader-result.json'), 'utf8'),
);
assert.notEqual(writer.pid, reader.pid);
assert.deepEqual(writer.checkpoint, reader.checkpoint);
assert.deepEqual(writer.save, reader.save);
assert.deepEqual(writer.continuation, reader.continuation);
assert.deepEqual(writer.restored.payload, reader.restored.payload);
assert.notEqual(writer.restored.sessionId, reader.restored.sessionId);
assert.deepEqual(
  readFileSync(join(storage, 'writer.png')),
  readFileSync(join(storage, 'reader.png')),
);
const after = Object.fromEntries(files.map((f) => [f, hash(f)]));
assert.deepEqual(after, before);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      version: 'r10-native-exported-save/1',
      status: 'PASS',
      sources: after,
      packageHash: hash(packagePath),
      binaryHashes: {
        player: hash(join(isolated, 'Player.exe')),
        probe: hash(join(isolated, 'worker-probe.exe')),
      },
      writerPid: writer.pid,
      readerPid: reader.pid,
      saveVersion: writer.save.version,
      restoredTick: 3,
      continuedTick: 6,
      fullCheckpointEqual: true,
      resource: mesh,
      pixelIdentical: true,
      capture: 'isolated/saves/reader.png',
      scope:
        'ordinary project creation/build, independent compiled-package Worker SDK save/load, actual offscreen GPU; probe executable drives production components',
      notCovered: [
        'real window/OS input',
        'Studio save interoperability',
        'power loss',
        'performance qualification',
        'complete AI authoring transaction journey',
      ],
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: 'PASS', output }));
