import assert from 'node:assert/strict';
import test from 'node:test';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseEngineCapabilityRequirements as parse } from './engine-capabilities.ts';
import { prepareNativeSessionDefinition } from './native-project-loader.ts';
import { compileNativePlayerPackage } from './native-player-package.ts';

const request = (id = 'server:text-basic', contract = 1, fallback = 'reject') => ({
  version: 'engine-capability-requirements/1', features: [{ id, contract, fallback }],
});
void test('capability requirements are exact, bounded and never accept support claims', () => {
  for (const v of [null, {}, { ...request(), profile: { available: true } }, request('BAD:id'),
    request('server:text-basic', 0), request('server:text-basic', 1.5), request('server:text-basic', 65536),
    request('server:text-basic', 1, 'automatic'), { ...request(), features: [request().features[0], request().features[0]] }])
    assert.throws(() => parse(v), { code: 'ENGINE_CAPABILITY_REQUIREMENTS_INVALID' });
  assert.throws(() => parse({ ...request(), version: 'engine-capability-requirements/2' }), { code: 'ENGINE_CAPABILITY_REQUIREMENTS_VERSION' });
  assert.throws(() => parse({ ...request(), features: Array(33).fill(request().features[0]) }), { code: 'ENGINE_CAPABILITY_REQUIREMENTS_LIMIT' });
  assert.deepEqual(parse(request()), request());
  assert.deepEqual(parse(request('platform:ime', 1, 'disable')), request('platform:ime', 1, 'disable'));
});
void test('ordinary compiler/package carries requests, invalidates cache and preserves absent behavior', () => {
  const root = mkdtempSync(join(tmpdir(), 'engine-capabilities-'));
  cpSync(resolve('fixtures/r10/native-project'), root, { recursive: true });
  mkdirSync(join(root, 'settings')); mkdirSync(join(root, 'input'));
  writeFileSync(join(root, 'settings/project.json'), JSON.stringify({ tickRate: 60 }));
  writeFileSync(join(root, 'input/actions.json'), JSON.stringify({ actions: [{ id: 'input:move', bindings: ['KeyW'] }] }));
  const manifestPath = join(root, 'scripts/runtime.json');
  const original = readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(original) as Record<string, unknown>;
  const old = prepareNativeSessionDefinition(root);
  assert.equal(old.capabilities, undefined);
  manifest.capabilities = request(); writeFileSync(manifestPath, JSON.stringify(manifest));
  const current = prepareNativeSessionDefinition(root);
  assert.deepEqual(current.capabilities, request());
  assert.notEqual(current.command.project_revision, old.command.project_revision);
  const result = compileNativePlayerPackage(root, { id: 'project:capabilities', name: 'Capabilities', version: '1' }, 'scenes/main.game.json', 'test', () => {});
  assert.deepEqual(result.payload.runtime.native.capabilities, request());
  assert.equal('capabilities' in result.payload.runtime.native.program, false, 'No device profile in the authoritative VM command');
  manifest.capabilities = null; writeFileSync(manifestPath, JSON.stringify(manifest));
  assert.throws(() => prepareNativeSessionDefinition(root), { code: 'ENGINE_CAPABILITY_REQUIREMENTS_INVALID' });
  writeFileSync(manifestPath, original);
  const restored = prepareNativeSessionDefinition(root);
  assert.equal(restored.capabilities, undefined);
  assert.equal(restored.command.project_revision, old.command.project_revision);
});
