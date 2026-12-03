import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { composeProject } from '../project/template-composer.ts';
import { prepareNativePlayerPackage } from './player-build-service.ts';
import { StudioCommandRegistry } from './studio-command-registry.ts';

void test('new input action and binding build together, undo together and respect other scenes', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'input-action-authoring-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  composeProject({
    destination: root,
    templateRoot: resolve('templates'),
    name: 'Actions',
    namespace: 'action-test',
    engineVersion: 'test',
    preset: 'empty-2d',
  });
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: join(root, 'unused'),
  });
  t.after(() => registry.dispose());
  const runtime = 'scripts/runtime.json';
  const binding = 'input/actions.json';
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  const write = (path: string, data: unknown) =>
    writeFileSync(join(root, path), JSON.stringify(data));
  const prior = [read(runtime), read(binding)];
  const manifest = JSON.parse(prior[0]!);
  const build = () =>
    prepareNativePlayerPackage(
      root,
      { id: 'test:actions', name: 'Actions', version: '1' },
      manifest.scene,
      'test',
    ).payload;
  const define = (id: string, key: string) =>
    registry.execute('input.define_action', { id, bindings: [key] });
  define('input:jump', 'KeyJ');
  assert.equal(
    build().runtime.native.program.input_actions['input:jump'],
    'number',
  );
  assert.deepEqual(
    build().inputActions.find((action) => action.id === 'input:jump')?.keys,
    ['KeyJ'],
  );
  registry.execute('history.undo');
  assert.deepEqual([read(runtime), read(binding)], prior);
  registry.execute('history.redo');
  assert.equal(JSON.parse(read(runtime)).input_actions['input:jump'], 'number');
  registry.execute('history.undo');
  assert.throws(() => define('no-namespace', 'KeyJ'), {
    code: 'NATIVE_INPUT_DECLARATION',
  });
  assert.deepEqual([read(runtime), read(binding)], prior);

  const chapterManifest = 'scripts/chapter.json';
  const chapterScene = 'scenes/chapter.game.json';
  write(chapterScene, {
    ...JSON.parse(read(manifest.scene)),
    id: 'test:chapter',
  });
  write(chapterManifest, {
    ...manifest,
    scene: chapterScene,
    input_actions: { 'input:press': 'boolean' },
  });
  write('scripts/scenes.json', {
    version: 'native-scene-catalog/1',
    scenes: { 'test:chapter': { manifest: chapterManifest } },
  });
  const chapterSource = read(chapterManifest);
  define('input:press', 'KeyK');
  assert.equal(read(runtime), prior[0]);
  assert.equal(read(chapterManifest), chapterSource);
  assert.deepEqual(
    build().inputActions.find((action) => action.id === 'input:press')?.keys,
    ['KeyK'],
  );
  const validBinding = read(binding);
  assert.throws(() => define('input:press', 'GamepadLeftX'), {
    code: 'NATIVE_DEVICE_BINDING',
  });
  assert.equal(read(binding), validBinding);
});
