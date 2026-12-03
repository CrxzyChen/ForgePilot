import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/native-activity.schema.json' with { type: 'json' };
import { describeRuntimeSdk, validateRuntimeSdkDescription } from '../../studio/capabilities/game-sdk-description.ts';
import { inspectGameRuntimeSelection } from '../../studio/capabilities/runtime-support.ts';
import type { NativeObjectBehaviors } from '../../studio/contracts/native-scene-composition.ts';
import { validateNativeAuthoringSource } from '../../studio/workspace/native-authoring-source-validation.ts';
import { admitBehaviorEnvironment, compileNativeActivity } from '../../studio/compiler/native-activity.ts';

const dynamic: NativeObjectBehaviors = {
  version: 'native-object-behavior/3',
  templates: [{ id: 'behavior:companion', system: 'game:companion', prefab: 'prefab:companion',
    object: 'source:root', state: 'actor:state', writable: ['actor:state'] }],
};
const activity = {
  version: 'native-activity/2', focus: 'scene:player',
  cells: [{ id: 'cell:west', min: [-100, -10, -10], max: [0, 10, 10] },
    { id: 'cell:east', min: [1, -10, -10], max: [100, 10, 10] }],
  systems: { 'game:market': ['cell:west'] },
};
const systems = [{ id: 'game:companion', writable: [] }, { id: 'game:market', writable: [] }];
const compile = (source: unknown, behavior: NativeObjectBehaviors | undefined, policies = {}) => {
  const selected = compileNativeActivity(source, 'game-project/10', ['scene:player'], systems, behavior);
  admitBehaviorEnvironment(behavior, selected, policies);
  return selected;
};

await test('regional actor selection preserves legacy combinations and requires global Behavior/3 templates', () => {
  const legacy = { ...activity, version: 'native-activity/1' };
  const statics: NativeObjectBehaviors[] = [
    { version: 'native-object-behavior/1', bindings: [{ system: 'game:companion', object: 'scene:player' }] },
    { version: 'native-object-behavior/2', bindings: [{ system: 'game:companion', object: 'scene:player', state: 'actor:state' }] },
  ];
  assert.deepEqual(compile(activity, dynamic), activity);
  assert.deepEqual(compile(legacy, undefined), legacy);
  assert.deepEqual(compile(legacy, statics[0]), legacy);
  for (const behavior of [undefined, ...statics])
    assert.throws(() => compile(activity, behavior), { code: 'NATIVE_ACTIVITY_INVALID' });
  for (const behavior of [statics[1], dynamic])
    assert.throws(() => compile(legacy, behavior), { code: 'NATIVE_BEHAVIOR_COMBINATION_UNSUPPORTED' });
  assert.throws(() => compile({ ...activity, systems: { 'game:companion': ['cell:west'] } }, dynamic),
    { code: 'NATIVE_BEHAVIOR_COMBINATION_UNSUPPORTED' });
  for (const field of ['persistence_regions', 'physics_residency', 'network'])
    assert.throws(() => compile(activity, dynamic, { [field]: {} }), { code: 'NATIVE_BEHAVIOR_COMBINATION_UNSUPPORTED' });
  for (const source of [{ ...activity, focus: 'scene:missing' }, { ...activity, systems: { 'game:missing': ['cell:west'] } },
    { ...activity, systems: { 'game:market': ['cell:missing'] } }, { ...activity, cells: Array(2).fill(activity.cells[0]) }])
    assert.throws(() => compile(source, dynamic), { code: 'NATIVE_ACTIVITY_INVALID' });
});

await test('authored activity schema and compiler retain bounded cells and exact fields', () => {
  const validate = new Ajv2020({ strict: true }).compile(schema);
  const cells = Array.from({ length: 256 }, (_, i) => ({ id: 'cell:' + i, min: [i, 0, 0], max: [i + 1, 1, 1] }));
  const large = { ...activity, cells, systems: { 'game:market': ['cell:255'] } };
  assert(validate(large));
  assert.deepEqual(compile(large, dynamic), large);
  for (const source of [{ ...large, cells: [...cells, { ...cells[0], id: 'cell:256' }] },
    { ...large, version: 'native-activity/3' }, { ...large, policy: 'global' },
    { ...large, systems: { 'game:market': Array(33).fill('cell:0') } },
    { ...large, cells: [{ ...cells[0], max: [100001, 1, 1] }] }]) {
    assert(!validate(source));
    assert.throws(() => compile(source, dynamic), { code: 'NATIVE_ACTIVITY_INVALID' });
  }
});

await test('authoring and installed capability discovery agree on global actors and scoped systems', t => {
  const root = mkdtempSync(join(tmpdir(), 'regional-actors-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'scripts'));
  const manifest = { version: 'game-project/10', builtin_components: [], input_actions: {}, systems,
    rendering: { version: 'native-scene-render/1' }, renderingFeatures: { version: 'rendering-features/1',
      tier: 'base', fallback: 'reject', effects: { spatialLighting: 'off', automaticExposure: 'off' } },
    activity, behaviors: dynamic };
  const source = JSON.stringify(manifest);
  writeFileSync(join(root, 'scripts/runtime.json'), source);
  assert.equal(inspectGameRuntimeSelection(root).problem, undefined);
  validateNativeAuthoringSource(root, 'scripts/runtime.json', source);
  const description = describeRuntimeSdk(root);
  validateRuntimeSdkDescription(description);
  assert.equal(description.operations.find(operation => operation.name === 'ctx.behavior')?.state, 'available');
  for (const change of [{ behaviors: undefined }, { version: 'game-project/9' },
    { activity: { ...activity, version: 'native-activity/1' } },
    { activity: { ...activity, systems: { 'game:companion': ['cell:east'] } } },
    { persistence_regions: {} }, { physics_residency: {} }, { network: {} }]) {
    const candidate = JSON.stringify({ ...manifest, ...change });
    assert(inspectGameRuntimeSelection(root, candidate).problem);
    assert.throws(() => validateNativeAuthoringSource(root, 'scripts/runtime.json', candidate), { code: 'NATIVE_AUTHORING_SELECTION_INVALID' });
  }
});
