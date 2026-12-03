import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { SceneDocument, SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import type { NativeOpenCommand } from '../../studio/contracts/compiled-project.ts';
import type { NativeAffine3D } from '../../studio/contracts/session-data.ts';
import { nativeBuiltinComponents } from '../../studio/compiler/native-project-contract.ts';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { NativeWorldProjection } from '../../studio/presentation/native-world-projection.ts';
import { NativeRenderProjection } from '../../studio/presentation/native-render-projection.ts';
import { nativePointLights } from '../../studio/presentation/native-point-lights.ts';
import contract from '../../docs/design/R15-POINT-LIGHT-SOURCE-CONTRACT.json' with { type: 'json' };
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

mkdirSync('artifacts/engine-functional/r15-point-world-check', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-point-world-check/run-'));
const files: string[] = [];
const rendering = { version: 'native-scene-render/1' } as const;
const semantic = (object: string, component: string): `render:${string}` =>
  `render:${createHash('sha256').update(JSON.stringify([object, component])).digest('hex')}`;
const affine: NativeAffine3D = [1, 0, 0, 0, 1, 0, 0, 0, 1, 7, 2, 3];
function fixture() {
  const builtins = nativeBuiltinComponents(['core:transform3d', 'render:mesh3d', 'render:material', 'render:camera3d'], 'game-project/9');
  const descriptor = (type: string) => type === contract.component.type ? contract.component : builtins.find(d => d.type === type)!;
  const component = (type: string) => ({ id: 'instance:' + type.split(':')[1], type, enabled: true,
    data: Object.fromEntries(descriptor(type).fields.map(f => [f.name, structuredClone(f.default)])) });
  const object = (id: string, order: number): SceneObjectDocument => ({ id, name: id, parentId: null, enabled: true, visible: true, locked: false, order,
    components: [component('core:transform3d')] });
  const root = object('fixture:root', 0); root.components[0]!.data.position = { x: 5, y: 0, z: 0 };
  const points = Array.from({ length: 4 }, (_, i) => {
    const point = object('fixture:point' + i, i + 1);
    point.parentId = i === 0 ? root.id : null;
    point.components[0]!.data.position = { x: i === 0 ? 2 : -i, y: 2, z: 3 };
    point.components.push(component('render:point-light')); return point;
  });
  const mesh = object('fixture:mesh', 5); mesh.components.push(component('render:mesh3d'), component('render:material'));
  const camera = object('fixture:camera', 6); camera.components.push(component('render:camera3d'));
  const scene: SceneDocument = { schemaVersion: '2.0.0-alpha.1', id: 'scene:r15-point-world', name: 'Committed point world', space: '3d', objects: [root, ...points, mesh, camera] };
  const components: NativeOpenCommand['components'] = scene.objects.flatMap(o => o.components.map(c => [
    { object: o.id, component: c.id }, { enabled: c.enabled, component_type: c.type, value: c.data },
  ] as NativeOpenCommand['components'][number]));
  const command: NativeOpenCommand = { op: 'open', input_actions: {}, project_revision: 'a'.repeat(64), seed: 1501, spatial: 'bounds3d-snapshot/1',
    registry: { schemaVersion: 'native-registry/4', components: [...builtins, { ...contract.component, label: 'Point light' }], prefabs: {} },
    objects: scene.objects.map(o => o.id), components,
    object_states: Object.fromEntries(scene.objects.map(o => [o.id, { name: o.name, parent: o.parentId, enabled: o.enabled, visible: true, order: o.order }])),
    modules: [{ id: 'fixture:module', source: 'scripts/light.ts', code: `
const sdk=require('@aigame/sdk');
exports.update=sdk.defineSystem({onFixedUpdate(ctx){
 if(ctx.tick===1){ctx.writeField('fixture:root','instance:transform3d','/position/x',6);ctx.writeField('fixture:point0','instance:point-light','/intensity',4);}
 if(ctx.tick===2){try{ctx.writeField('fixture:point0','instance:point-light','/radius',0);}catch(e){if(e.code==='SDK_SCHEMA_INVALID'){ctx.setState({rejected:true});return;}throw e;}throw Error('constraint bypass');}
 if(ctx.tick===3)ctx.writeObjectState('fixture:point0',{...ctx.readObject('fixture:point0').local,visible:false});
 if(ctx.tick===4){ctx.writeObjectState('fixture:point0',{...ctx.readObject('fixture:point0').local,visible:true});ctx.setComponentEnabled('fixture:point0','instance:point-light',false);}
 if(ctx.tick===5)ctx.setComponentEnabled('fixture:point0','instance:point-light',true);
 if(ctx.tick===6)ctx.destroy('fixture:point3');
 if(ctx.tick===7)ctx.writeField('fixture:root','instance:transform3d','/position/x',7);
}});` }], systems: [{ id: 'fixture:system', module: 'fixture:module', export: 'update', writable: components.map(([k]) => k), object_namespace: 'fixture' }] };
  return { scene, command };
}
const snapshot = (render: NativeRenderProjection, tick: number) => {
  assert.equal(render.error, undefined, JSON.stringify(render.error));
  const value = render.snapshot('session:r15-point-world', 1, tick, tick); assert(value); return value;
};
await runEngineGate('R15', 'r15-render-animation/1', 'point-light-world-projection', 'INTERNAL_COMMITTED_WORLD_PARTIAL_NOT_ACCEPTED', [
  { id: 'strict-semantic-source-adapter-affine-detection-and-field-negatives', run() {
    const { scene } = fixture(); const object = scene.objects[1]!;
    const projected = nativePointLights(object, affine, semantic);
    assert.deepEqual(projected[0]!.position, [7, 2, 3]); assert.equal(projected[0]!.ambientIntensity, 0);
    assert.equal(projected[0]!.id, semantic(object.id, 'instance:point-light'));
    assert.notEqual(projected[0]!.position, affine);
    for (const data of [{ color: '#ffffff', intensity: 1 }, { color: '#ffffff', intensity: 1, radius: 0 },
      { color: '#ffffff80', intensity: 1, radius: 10 }, { color: '#ffffff', intensity: 17, radius: 10 },
      { color: '#ffffff', intensity: 1, radius: 10, gpuHandle: 1 }]) {
      const invalid = structuredClone(object); invalid.components[1]!.data = data;
      assert.throws(() => nativePointLights(invalid, affine, semantic));
    }
    assert.throws(() => nativePointLights(object, null, semantic));
    assert.throws(() => nativePointLights(object, [...affine.slice(0, 11), 1e100] as NativeAffine3D, semantic));
    assert.equal(nativePointLights({ ...object, visible: false }, affine, semantic).length, 0);
    return { negatives: 7, gpuOrVmHandles: 'NONE', project9SourceAdmission: 'POINT_SUBSET_VERIFIED_SEPARATELY' };
  } },
  { id: 'actual-sdk-committed-hierarchy-light-writes-incremental-cache-visibility-enable-destroy-recreate', async run() {
    const { scene, command } = fixture();
    const input = join(output, 'internal-program.json'); writeFileSync(input, JSON.stringify({ scene, command }, null, 2)); files.push(input);
    const client = new NativeRuntimeClient({ executable: resolve('target/debug/game-runtime.exe'), projectRoot: process.cwd() });
    const receipts: unknown[] = [];
    try {
      const opened = await client.request<{ session: string; revision: string; object_metadata: unknown; transforms2d: unknown; transforms3d: unknown }>(command);
      receipts.push(opened);
      const world = new NativeWorldProjection({ tick: 0, objects: command.objects, components: command.components });
      world.installObjectState(opened.object_metadata, opened.transforms2d, opened.transforms3d);
      const render = new NativeRenderProjection(scene, world, [], rendering);
      const legacy = new NativeRenderProjection(scene, world);
      assert.equal(legacy.error?.code, 'NATIVE_RENDER_UNSUPPORTED');
      const initial = snapshot(render, 0); assert.equal(initial.payload.lights.length, 4);
      const pointId = semantic('fixture:point0', 'instance:point-light');
      const point = (value: ReturnType<typeof snapshot>) => {
        const result = value.payload.lights.find(p => p.id === pointId);
        assert(result?.kind === 'point'); return result;
      };
      assert.deepEqual(point(initial).position, [7, 2, 3]);
      let previous = initial; let sequence = 0;
      const rows: unknown[] = [];
      for (let tick = 0; tick < 12; tick++) {
        const receipt = await client.request<{ ticks: unknown[]; failure: unknown }>(
          { op: 'advance', request: { protocol: 'native-session/6', session: opened.session, revision: opened.revision,
            sequence: sequence++, expected_tick: tick, ticks: 1, inputs: [[]] } });
        receipts.push(receipt); assert.equal(receipt.failure, null); assert.equal(receipt.ticks.length, 1);
        const changed = world.applyRecords(receipt.ticks, true)!;
        const before = render.convertedObjects; render.update(world, changed);
        const value = snapshot(render, tick + 1);
        assert.equal(value.payload.drawables, initial.payload.drawables, 'Light-only changes rebuilt static display list');
        if ([0, 2, 8, 9, 10, 11].includes(tick)) {
          assert.equal(value.payload.lights, previous.payload.lights); assert.equal(render.convertedObjects, before);
        }
        if (tick === 1) { assert.deepEqual(point(value).position, [8, 2, 3]); assert.equal(point(value).intensity, 4); }
        if (tick === 3 || tick === 4) assert.equal(value.payload.lights.length, 3);
        if (tick === 5) assert.equal(value.payload.lights.length, 4);
        if (tick >= 6) assert.equal(value.payload.lights.length, 3);
        if (tick === 7) assert.deepEqual(point(value).position, [9, 2, 3]);
        rows.push({ tick: tick + 1, lights: value.payload.lights, converted: render.convertedObjects - before }); previous = value;
      }
      const recreated = render.recreate(world); assert.deepEqual(snapshot(recreated, 12).payload, previous.payload);
      const log = join(output, 'actual-sdk-receipts.json'); writeFileSync(log, JSON.stringify({ receipts, rows }, null, 2)); files.push(log);
      return { committedTicks: 12, failedTicks: 0, pointCount: 3, hotLightArrayIdentity: 'REUSED', hotStaticDisplayListIdentity: 'REUSED',
        restoreProjection: 'MATCHED_CURRENT_WORLD', legacyPointProjection: 'REJECTED', publicSourceAndPlayerParity: 'VERIFIED_BY_SEPARATE_DELIVERY_GATE' };
    } finally { await client.dispose(); }
  } },
  { id: 'fifth-enabled-point-rejects-candidate-display-list-without-partial-install-and-recovers', async run() {
    const { scene, command } = fixture();
    const extra = structuredClone(scene.objects[2]!); extra.id = 'fixture:point4'; extra.name = extra.id; extra.order = 6;
    extra.components[1]!.enabled = false; scene.objects.push(extra); command.objects.push(extra.id);
    command.object_states![extra.id] = { name: extra.name, parent: null, enabled: true, visible: true, order: extra.order };
    const extraComponents: NativeOpenCommand['components'] = extra.components.map(c => [
      { object: extra.id, component: c.id }, { enabled: c.enabled, component_type: c.type, value: c.data },
    ]);
    command.components.push(...extraComponents); command.systems[0]!.writable.push(...extraComponents.map(([k]) => k));
    command.modules[0]!.code = "exports.update={onFixedUpdate(ctx){ctx.setComponentEnabled('fixture:point4','instance:point-light',ctx.tick===0);}};";
    const client = new NativeRuntimeClient({ executable: resolve('target/debug/game-runtime.exe'), projectRoot: process.cwd() });
    const receipts: unknown[] = [];
    try {
      const opened = await client.request<{ session: string; revision: string; object_metadata: unknown; transforms2d: unknown; transforms3d: unknown }>(command);
      const world = new NativeWorldProjection({ tick: 0, objects: command.objects, components: command.components });
      world.installObjectState(opened.object_metadata, opened.transforms2d, opened.transforms3d);
      const render = new NativeRenderProjection(scene, world, [], rendering);
      const initial = snapshot(render, 0); const original = JSON.stringify(initial.payload);
      for (let tick = 0; tick < 2; tick++) {
        const receipt = await client.request<{ ticks: unknown[]; failure: unknown }>({ op: 'advance', request: {
          protocol: 'native-session/6', session: opened.session, revision: opened.revision, sequence: tick,
          expected_tick: tick, ticks: 1, inputs: [[]],
        } });
        receipts.push(receipt); assert.equal(receipt.failure, null);
        render.update(world, world.applyRecords(receipt.ticks, true)!);
        if (tick === 0) {
          assert.equal(render.error?.code, 'NATIVE_RENDER_LIGHT_BUDGET');
          assert.equal(render.snapshot('session:r15-point-world', 1, 1, 1), undefined);
          assert.equal(JSON.stringify(initial.payload), original);
        } else {
          const recovered = snapshot(render, 2); assert.deepEqual(recovered.payload, initial.payload);
          assert.equal(recovered.payload.drawables, initial.payload.drawables);
          assert.equal(recovered.payload.lights, initial.payload.lights);
        }
      }
      const path = join(output, 'light-budget-sdk-receipts.json'); writeFileSync(path, JSON.stringify({ command, receipts }, null, 2)); files.push(path);
      return { actualRuntimeCommits: 2, fifthPoint: 'REJECTED_BEFORE_DERIVED_INSTALL', previousFrameNeverRelabeledCurrent: true,
        recoveredStaticDisplayList: 'SAME_IDENTITY', publicHostContinuationAfterDerivedFailure: 'NOT_ESTABLISHED' };
    } finally { await client.dispose(); }
  } },
], [...nativeRuntimeEvidenceSources(), 'scripts/engine/check-r15-point-light-world-projection.ts',
  'studio/presentation/native-point-lights.ts', 'studio/presentation/native-render-projection.ts',
  'studio/resource-validation/native-render-policy.ts', 'docs/design/R15-POINT-LIGHT-SOURCE-CONTRACT.json',
  'docs/design/R15-COMPONENT-VALUE-CONSTRAINTS.json', 'target/debug/game-runtime.exe'], () => files);
