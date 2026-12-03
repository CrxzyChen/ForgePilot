import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/native-activity.schema.json' with { type: 'json' };
import { inspectGameRuntimeSelection } from '../../studio/capabilities/runtime-support.ts';
import type { NativeObjectBehaviors } from '../../studio/contracts/native-scene-composition.ts';
import { admitBehaviorEnvironment, compileNativeActivity } from '../../studio/compiler/native-activity.ts';
import { validateNativeAuthoringSource } from '../../studio/workspace/native-authoring-source-validation.ts';

const behaviors: NativeObjectBehaviors = {
  version: 'native-object-behavior/3',
  templates: [{ id: 'behavior:actor', system: 'game:actor', prefab: 'prefab:merchant',
    object: 'source:root', state: 'actor:state', writable: ['actor:state'] }],
};
const systems = [{ id: 'game:manager', object_namespace: 'town' }, { id: 'game:actor' }];
const area = {
  version: 'native-activity/3', focus: 'scene:focus',
  cells: [{ id: 'cell:west', min: [-1, -1, -1], max: [1, 1, 1] }],
  systems: { 'game:manager': ['cell:west'] }, residents: { 'town:merchant': 'cell:west' },
};
const compile = (source: unknown, behavior: NativeObjectBehaviors | undefined = behaviors) =>
  compileNativeActivity(source, 'game-project/10', ['scene:focus', 'town:existing'], systems, behavior);
const validate = new Ajv2020({ strict: true }).compile(schema);

void test('resident selection is explicit, versioned, and keeps regular capacity enforcement separate', () => {
  assert(validate(area));
  assert.deepEqual(compile(area), area);
  const large = { ...area, residents: Object.fromEntries(Array.from({ length: 300 }, (_, i) => ['town:npc-' + i, 'cell:west'])) };
  assert(validate(large));
  assert.deepEqual(compile(large), large);
  for (const candidate of [
    { ...area, version: 'native-activity/2' }, { ...area, version: 'native-activity/1' },
    { ...area, residents: undefined }, { ...area, residents: null }, { ...area, residents: {} },
    { ...area, residents: [] }, { ...area, residents: { bad: 'cell:west' } },
    { ...area, residents: { 'town:merchant': ['cell:west'] } },
  ]) {
    assert(!validate(candidate));
    assert.throws(() => compile(candidate), { code: 'NATIVE_ACTIVITY_INVALID' });
  }
  for (const residents of [{ 'town:merchant': 'cell:missing' }, { 'town:existing': 'cell:west' },
    { 'scene:focus': 'cell:west' }, { 'elsewhere:stranger': 'cell:west' }])
    assert.throws(() => compile({ ...area, residents }), { code: 'NATIVE_ACTIVITY_INVALID' });
  assert.throws(() => compile(area, { version: 'native-object-behavior/1', bindings: [] }), { code: 'NATIVE_ACTIVITY_INVALID' });
  assert.throws(() => compile({ ...area, systems: { 'game:actor': ['cell:west'] } }), { code: 'NATIVE_BEHAVIOR_COMBINATION_UNSUPPORTED' });
  for (const field of ['persistence_regions', 'physics_residency', 'network'])
    assert.throws(() => admitBehaviorEnvironment(behaviors, compile(area), { [field]: {} }), { code: 'NATIVE_BEHAVIOR_COMBINATION_UNSUPPORTED' });
});

void test('source authoring and discovery agree on regional residents before compiling scene contents', () => {
  const manifest = {
    version: 'game-project/10', builtin_components: [], input_actions: {}, systems, behaviors, activity: area,
    rendering: { version: 'native-scene-render/1' },
    renderingFeatures: { version: 'rendering-features/1', tier: 'base', fallback: 'reject',
      effects: { spatialLighting: 'off', automaticExposure: 'off' } },
  };
  const project = tmpdir();
  const source = JSON.stringify(manifest);
  assert.equal(inspectGameRuntimeSelection(project, source).problem, undefined);
  validateNativeAuthoringSource(project, 'scripts/runtime.json', source);
  const invalid = JSON.stringify({ ...manifest, activity: { ...area, residents: { 'town:merchant': 'cell:missing' } } });
  assert(inspectGameRuntimeSelection(project, invalid).problem);
  assert.throws(() => validateNativeAuthoringSource(project, 'scripts/runtime.json', invalid), { code: 'NATIVE_AUTHORING_SELECTION_INVALID' });
});
