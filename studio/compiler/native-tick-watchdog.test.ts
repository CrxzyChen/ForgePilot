import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { prepareNativeSessionDefinition } from './native-project-loader.ts';
import { compileNativePlayerPackage, compileNativeSceneSource } from './native-player-package.ts';

void test('project watchdog reaches ordinary sessions, preview and Player, with bounded source and consistent scene catalogs', t => {
  const root = mkdtempSync(join(tmpdir(), 'studio-tick-watchdog-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(resolve('fixtures/r10/native-project'), root, { recursive: true });
  const json = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value));
  const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));
  const manifestPath = 'scripts/runtime.json';
  const old = read(manifestPath);
  const project = { id: 'test:game', name: 'Watchdog test', version: '1.0.0' };
  for (const dir of ['settings', 'input']) mkdirSync(join(root, dir));
  json('settings/project.json', { tickRate: 60 });
  json('input/actions.json', { actions: [{ id: 'input:move', bindings: ['KeyW'] }] });
  const compile = () => compileNativePlayerPackage(root, project, old.scene, 'test', () => {});
  const session = () => prepareNativeSessionDefinition(root).command;
  assert.equal('tick_watchdog' in session(), false);
  assert.equal('tick_watchdog' in compile().payload.runtime.native.program, false);
  const modern = { ...old, version: 'game-project/10', builtin_components: ['render:camera2d'], prefabs: [],
    rendering: { version: 'native-scene-render/1' },
    renderingFeatures: { version: 'rendering-mobile2d/1', tier: 'mobile2d', fallback: 'reject',
      effects: { automaticExposure: 'off', spatialLighting: 'off' } } };
  const policy = { version: 'tick-watchdog/1', maxTickMs: 5000 };
  json(manifestPath, { ...old, tickWatchdog: policy });
  assert.throws(session, { code: 'NATIVE_TICK_WATCHDOG_VERSION' });
  const scene = read(old.scene);
  scene.objects[0].components.push({ id: 'test:camera', type: 'render:camera2d', enabled: true,
    data: { zoom: 1, primary: true, clearColor: '#123456' } });
  json(old.scene, scene);
  for (const invalid of [null, [], {}, { ...policy, extra: true }, { ...policy, version: 'tick-watchdog/2' },
    ...[0, -1, 5001, 1.5, '1000'].map(maxTickMs => ({ ...policy, maxTickMs }))]) {
    json(manifestPath, { ...modern, tickWatchdog: invalid });
    assert.throws(session, { code: 'NATIVE_TICK_WATCHDOG_INVALID' });
  }
  json(manifestPath, modern);
  assert.equal('tick_watchdog' in session(), false);
  json(manifestPath, { ...modern, tickWatchdog: { ...policy, maxTickMs: 1 } });
  assert.equal(session().tick_watchdog?.maxTickMs, 1);
  json(manifestPath, { ...modern, tickWatchdog: policy });
  assert.deepEqual(session().tick_watchdog, policy);
  assert.deepEqual(compileNativeSceneSource(root, manifestPath, undefined, () => {}).runtime.native.program.tick_watchdog, policy);
  assert.deepEqual(compile().payload.runtime.native.program.tick_watchdog, policy);
  const next = 'scenes/next.game.json';
  json(next, { ...read(old.scene), id: 'test:next' });
  json('scripts/next.json', { ...modern, scene: next });
  json('scripts/scenes.json', { version: 'native-scene-catalog/1', scenes: { 'test:next': { manifest: 'scripts/next.json' } } });
  assert.throws(compile, { code: 'NATIVE_TICK_WATCHDOG_PROJECT_CONFLICT' });
  json('scripts/next.json', { ...modern, scene: next, tickWatchdog: policy });
  assert.deepEqual(compile().payload.runtime.native.scene_catalog?.['test:next']?.native.program.tick_watchdog, policy);
});
