import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { composeProject } from '../project/template-composer.ts';
import { SceneAuthoringService } from './scene-authoring-service.ts';
import { StudioCommandRegistry } from './studio-command-registry.ts';
import { WorkspaceTransactions } from './transactions/index.ts';
import { prepareNativePlayerPackage } from './player-build-service.ts';

void test('file-tree scene move preserves exact bytes and updates typed runtime sources', () => {
  const f = fixture(),
    r = registry(f.root),
    source = readFileSync(join(f.root, f.scene), 'utf8');
  r.execute('project.file.rename', {
    from: f.scene,
    to: 'scenes/tree-move.game.json',
  });
  assert.equal(
    f.read('scripts/runtime.json').scene,
    'scenes/tree-move.game.json',
  );
  assert.equal(
    f.read('project.aigame.json').entry.scene,
    'scenes/tree-move.game.json',
  );
  assert.equal(
    readFileSync(join(f.root, 'scenes/tree-move.game.json'), 'utf8'),
    source,
  );
  r.execute('history.undo');
  assert.equal(readFileSync(join(f.root, f.scene), 'utf8'), source);
});
void test('file-tree trash and manifest moves cannot bypass runtime source relationships', () => {
  const f = fixture(),
    r = registry(f.root);
  assert.throws(() => r.execute('project.file.trash', { path: f.scene }), {
    code: 'SCENE_RUNTIME_REFERENCED',
  });
  assert.throws(
    () =>
      r.execute('project.file.rename', {
        from: 'scripts/runtime.json',
        to: 'scripts/moved.json',
      }),
    { code: 'SCENE_RUNTIME_SOURCE_REFERENCED' },
  );
  assert.throws(
    () => r.execute('project.file.trash', { path: 'scripts/runtime.json' }),
    { code: 'SCENE_RUNTIME_SOURCE_REFERENCED' },
  );
});

void test('required workspace manifests survive rejected file operations and reopen', () => {
  const f = fixture(),
    r = registry(f.root);
  for (const path of ['input/actions.json', 'assets/asset-manifest.json']) {
    const original = readFileSync(join(f.root, path));
    const spelling = process.platform === 'win32' ? path.toUpperCase() : path;
    assert.throws(
      () =>
        r.execute('project.file.rename', { from: spelling, to: 'moved.json' }),
      { code: 'SCENE_RUNTIME_SOURCE_REFERENCED' },
    );
    assert.throws(
      () => r.execute('project.file.trash', { path: './' + path }),
      { code: 'SCENE_RUNTIME_SOURCE_REFERENCED' },
    );
    assert.deepEqual(readFileSync(join(f.root, path)), original);
  }
  assert.equal(registry(f.root).snapshot().entryScene, f.scene);
  assert.throws(() => r.execute('history.undo'), {
    code: 'WORKSPACE_NOTHING_TO_UNDO',
  });
});

void test('file-tree copying and trashing a WAV preserve bytes across reopened undo and redo', () => {
  const f = fixture(),
    r = registry(f.root);
  const bytes = readFileSync(
    resolve('fixtures/authoring/tank-arena/assets/imported/hit-v1.wav'),
  );
  const from = 'assets/hit.wav',
    to = 'assets/hit-copy.wav';
  writeFileSync(join(f.root, from), bytes);
  r.execute('project.file.duplicate', { from, to });
  assert.deepEqual(readFileSync(join(f.root, to)), bytes);
  r.execute('project.file.trash', { path: from });
  const trash = join(f.root, '.aigame/trash');
  assert.deepEqual(readFileSync(join(trash, readdirSync(trash)[0]!)), bytes);
  assert(!existsSync(join(f.root, from)));
  const reopened = registry(f.root);
  reopened.execute('history.undo');
  assert.deepEqual(readFileSync(join(f.root, from)), bytes);
  reopened.execute('history.undo');
  assert(!existsSync(join(f.root, to)));
  reopened.execute('history.redo');
  assert.deepEqual(readFileSync(join(f.root, to)), bytes);
});

void test('moving a gameplay module retains each selected registration, refuses broken imports and supports undo', () => {
  const f = fixture(),
    r = registry(f.root);
  const from = 'scripts/score.ts',
    to = 'scripts/points.ts';
  const original =
    'export const score={onFixedUpdate(ctx){ctx.setState({score:1});}};';
  writeFileSync(join(f.root, from), original);
  const manifestPath = 'scripts/runtime.json';
  const m = f.read(manifestPath);
  m.modules = [{ id: 'module:score', source: from }];
  m.systems = [
    {
      id: 'system:score',
      module: 'module:score',
      export: 'score',
      writable: [],
      object_namespace: null,
    },
  ];
  writeFileSync(join(f.root, manifestPath), JSON.stringify(m));
  r.execute('scene.duplicate', { scene: f.scene, ...copyInput });
  const compile = () =>
    prepareNativePlayerPackage(
      f.root,
      { id: 'test:move', name: 'Score', version: '1' },
      f.scene,
      'test',
    );
  compile();
  r.execute('project.file.rename', { from, to });
  for (const path of [manifestPath, copyInput.runtime.manifest])
    assert.equal(f.read(path).modules[0].source, to);
  assert.equal(readFileSync(join(f.root, to), 'utf8'), original);
  compile();
  const reopened = registry(f.root);
  assert.throws(() => reopened.execute('project.file.trash', { path: to }), {
    code: 'RUNTIME_MODULE_REFERENCED',
  });
  reopened.execute('history.undo');
  assert(!existsSync(join(f.root, to)));
  compile();
  m.modules.push({ id: 'module:read', source: 'scripts/read.ts' });
  writeFileSync(join(f.root, manifestPath), JSON.stringify(m));
  writeFileSync(
    join(f.root, 'scripts/read.ts'),
    "export {score} from './score';",
  );
  assert.throws(() => reopened.execute('project.file.rename', { from, to }), {
    code: 'RUNTIME_MODULE_MOVE_IMPORT',
  });
  assert.equal(readFileSync(join(f.root, from), 'utf8'), original);
  assert.equal(f.read(manifestPath).modules[0].source, from);
  assert(!existsSync(join(f.root, to)));
});

void test('moving a sample gameplay script updates its scene and prefab component bindings in the same transaction', () => {
  const root = mkdtempSync(join(tmpdir(), 'script-binding-move-'));
  cpSync(resolve('fixtures/authoring/tank-arena'), root, { recursive: true });
  const r = registry(root);
  const from = 'scripts/behaviors/player-tank.ts',
    to = 'scripts/behaviors/player-controller.ts';
  const files = [
    'scenes/main.game.json',
    'prefabs/player-tank.prefab.json',
    'scripts/runtime.json',
  ];
  const read = () => files.map((p) => readFileSync(join(root, p), 'utf8'));
  const original = read();
  assert(original.every((source) => source.includes(from)));
  r.execute('project.file.rename', { from, to });
  assert(
    read().every((source) => source.includes(to) && !source.includes(from)),
  );
  registry(root).execute('history.undo');
  assert.deepEqual(read(), original);
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'n14-scene-source-'));
  composeProject({
    destination: root,
    templateRoot: resolve('templates'),
    name: 'Scene source',
    namespace: 'n14-source',
    engineVersion: '0.4.0-preview.1',
    preset: 'empty-2d',
  });
  const read = (path: string) =>
    JSON.parse(readFileSync(join(root, path), 'utf8'));
  const source = read('scripts/runtime.json');
  return {
    root,
    read,
    source,
    scene: source.scene as string,
    service: new SceneAuthoringService(root),
  };
}
void test('scene path rename retains runtime entry, settings and build source identities', () => {
  const f = fixture();
  const result = f.service.mutate('scene.rename', {
    scene: f.scene,
    path: 'scenes/renamed.game.json',
    name: 'Renamed',
  });
  const after = new Map(result.after.map((x) => [x.path, x.content]));
  assert.equal(
    JSON.parse(after.get('scripts/runtime.json')!).scene,
    'scenes/renamed.game.json',
  );
  assert.equal(
    JSON.parse(after.get('project.aigame.json')!).entry.scene,
    'scenes/renamed.game.json',
  );
  assert.equal(
    JSON.parse(after.get('settings/project.json')!).startupScene,
    'scenes/renamed.game.json',
  );
  assert.equal(
    JSON.parse(after.get('build/windows.development.json')!).entry,
    'scenes/renamed.game.json',
  );
  assert.equal(
    f.read('scripts/runtime.json').scene,
    f.scene,
    'materializing a proposal must not write source',
  );
});

const copyInput = {
  path: 'scenes/second.game.json',
  name: 'Second',
  runtime: {
    version: 'native-scene-source/1',
    sceneId: 'game:second',
    manifest: 'scripts/second.json',
  },
};
const registry = (root: string) =>
  new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
void test('ordinary registry copy, undo, redo and reopened rename keep one source graph', () => {
  const f = fixture(),
    r = registry(f.root);
  r.execute('scene.duplicate', { scene: f.scene, ...copyInput });
  assert.equal(f.read('scripts/second.json').scene, copyInput.path);
  r.execute('history.undo');
  assert(!existsSync(join(f.root, copyInput.path)));
  assert(!existsSync(join(f.root, 'scripts/scenes.json')));
  r.execute('history.redo');
  assert.equal(f.read('scripts/second.json').scene, copyInput.path);
  const reopened = registry(f.root);
  reopened.execute('scene.rename', {
    scene: copyInput.path,
    path: 'scenes/moved.game.json',
    name: 'Moved',
  });
  assert.equal(f.read('scripts/second.json').scene, 'scenes/moved.game.json');
  assert.equal(f.read('scripts/runtime.json').scene, f.scene);
  assert.equal(
    f.read('scripts/scenes.json').scenes['game:second'].manifest,
    'scripts/second.json',
  );
  reopened.execute('history.undo');
  assert.equal(f.read('scripts/second.json').scene, copyInput.path);
  assert.throws(
    () => reopened.execute('scene.trash', { scene: copyInput.path }),
    { code: 'SCENE_RUNTIME_REFERENCED' },
  );
  assert.throws(
    () => reopened.execute('scene.set_startup', { scene: copyInput.path }),
    { code: 'SCENE_RUNTIME_STARTUP_REQUIRES_SOURCE_EDIT' },
  );
});
void test('stale runtime source rejects the entire prepared copy without partial files', () => {
  const f = fixture(),
    m = f.service.mutate('scene.duplicate', { scene: f.scene, ...copyInput });
  writeFileSync(
    join(f.root, 'scripts/runtime.json'),
    JSON.stringify({ ...f.source, description: 'external' }),
  );
  const tx = new WorkspaceTransactions(f.root, () => {});
  assert.throws(() => tx.commit(m.label, m.before, m.after), {
    code: 'WORKSPACE_BASE_CHANGED',
  });
  for (const p of [
    copyInput.path,
    'scripts/second.json',
    'scripts/scenes.json',
  ])
    assert(!existsSync(join(f.root, p)));
});
void test('invalid explicit version, identity, path, collisions and ambiguous bindings cannot silently fall back', () => {
  const f = fixture();
  for (const runtime of [
    null,
    {},
    { ...copyInput.runtime, version: 'native-scene-source/2' },
    { ...copyInput.runtime, sceneId: 'bad' },
    { ...copyInput.runtime, manifest: '../outside.json' },
    { ...copyInput.runtime, manifest: 'scripts/runtime.json' },
    { ...copyInput.runtime, extra: true },
  ])
    assert.throws(() =>
      f.service.mutate('scene.duplicate', {
        scene: f.scene,
        ...copyInput,
        runtime,
      }),
    );
  assert(!existsSync(join(f.root, copyInput.path)));
  registry(f.root).execute('scene.duplicate', { scene: f.scene, ...copyInput });
  assert.throws(
    () =>
      f.service.mutate('scene.duplicate', {
        scene: f.scene,
        ...copyInput,
        path: 'scenes/third.game.json',
        runtime: { ...copyInput.runtime, manifest: 'scripts/third.json' },
      }),
    { code: 'SCENE_RUNTIME_ID_EXISTS' },
  );
  writeFileSync(join(f.root, 'scripts/second.json'), JSON.stringify(f.source));
  assert.throws(
    () =>
      f.service.mutate('scene.duplicate', {
        scene: f.scene,
        ...copyInput,
        path: 'scenes/third.game.json',
        runtime: {
          ...copyInput.runtime,
          sceneId: 'game:third',
          manifest: 'scripts/third.json',
        },
      }),
    { code: 'SCENE_RUNTIME_SOURCE_AMBIGUOUS' },
  );
});
void test('ordinary unselected copy and startup retain original contracts; bounded sources reject oversize', () => {
  const f = fixture(),
    r = registry(f.root);
  r.execute('scene.duplicate', {
    scene: f.scene,
    path: copyInput.path,
    name: 'Legacy',
  });
  assert(!existsSync(join(f.root, 'scripts/scenes.json')));
  r.execute('scene.set_startup', { scene: copyInput.path });
  assert.equal(f.read('scripts/runtime.json').scene, copyInput.path);
  writeFileSync(
    join(f.root, 'scripts/runtime.json'),
    ' '.repeat(1024 * 1024) + JSON.stringify(f.source),
  );
  assert.throws(
    () =>
      f.service.mutate('scene.duplicate', {
        scene: f.scene,
        ...copyInput,
        path: 'scenes/third.game.json',
      }),
    { code: 'SCENE_RUNTIME_SOURCE_LIMIT' },
  );
});
void test('explicit runtime scene duplicate creates one transaction with independent manifest and catalog', () => {
  const f = fixture();
  const result = f.service.mutate('scene.duplicate', {
    scene: f.scene,
    path: 'scenes/second.game.json',
    name: 'Second',
    runtime: {
      version: 'native-scene-source/1',
      sceneId: 'game:second',
      manifest: 'scripts/second.json',
    },
  });
  const after = new Map(result.after.map((x) => [x.path, x.content]));
  assert.equal(
    JSON.parse(after.get('scenes/second.game.json')!).id,
    'game:second',
  );
  const second = JSON.parse(after.get('scripts/second.json')!);
  assert.equal(second.scene, 'scenes/second.game.json');
  assert.deepEqual(
    { ...second, scene: f.scene },
    f.source,
    'copy preserves all declared gameplay contracts',
  );
  const catalog = JSON.parse(after.get('scripts/scenes.json')!);
  assert.equal(catalog.scenes['game:second'].manifest, 'scripts/second.json');
  assert.equal(
    catalog.scenes[f.read(f.scene).id].manifest,
    'scripts/runtime.json',
  );
  assert.equal(existsSync(join(f.root, 'scripts/second.json')), false);
});
