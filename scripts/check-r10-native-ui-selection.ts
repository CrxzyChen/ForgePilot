import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { prepareNativeProject } from '../studio/compiler/native-project-loader.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';

const base = resolve('artifacts/r10-native-ui-selection-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'project');
createNativeAccessFixture(root);
// Deliberately a compiled-program fixture, not project UI catalog admission.
const source = prepareNativeProject(root);
const key = { object: 'fixture:object-0', component: 'instance:ui' };
const registry = source.registry as {
  components: unknown[];
  schemaVersion: string;
  uiBindings?: unknown;
};
registry.schemaVersion = 'native-registry/3';
registry.uiBindings = [
  {
    id: 'ui:main',
    staticTextBytes: 65520,
    bindings: [{ node: 'label', key, maxTextBytes: 16 }],
  },
];
registry.components.push(
  JSON.parse(readFileSync('schemas/native-ui-state-component.json', 'utf8')),
);
const state = (text: string) => ({
  schemaVersion: 'native-ui-state/1',
  text,
  visible: true,
  enabled: true,
});
source.components.push([
  key,
  { component_type: 'ui:state', enabled: true, value: state('initial') },
]);
source.systems[0]!.writable.push(key);
source.modules[0]!.code = `exports.update = { onFixedUpdate(ctx) {
  if(ctx.tick===0)ctx.writeField('fixture:object-0','instance:ui','/text','committed');
  if(ctx.tick===129){
    ctx.writeField('fixture:object-0','instance:ui','/visible',false);
    ctx.writeField('fixture:object-0','instance:ui','/text','01234567890123456');
  }
}};`;
writeFileSync(join(output, 'compiled-program.json'), JSON.stringify(source));
const binary = resolve('target/debug/game-runtime.exe');
const paths = [
  ...nativeRuntimeEvidenceSources(),
  binary,
  'scripts/check-r10-native-ui-selection.ts',
  'docs/testing/R10-NATIVE-UI-SELECTION-v1.json',
  'docs/testing/R10-NATIVE-UI-STATE-BUDGET-v1.json',
  'schemas/native-ui-state-component.json',
  join(output, 'compiled-program.json'),
];
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const hashes = Object.fromEntries(paths.map((path) => [path, hash(path)]));
writeFileSync(join(output, 'inputs.json'), JSON.stringify(hashes, null, 2));
const modes = [
  'presentation-components/1',
  'presentation-components/2',
  'presentation-components/3',
  'presentation-components/4',
] as const;
type Identity = {
  session: string;
  revision: string;
  component_observation: string;
  object_metadata: unknown;
  transforms2d: unknown;
};
type Checkpoint = { tick: number; objects: unknown; components: unknown };
const cases = [];
let expected: unknown;
for (const mode of modes) {
  const client = new NativeRuntimeClient({
    executable: binary,
    projectRoot: root,
  });
  try {
    const id = await client.request<Identity>({
      ...source,
      component_observation: mode,
    });
    assert.equal(id.component_observation, mode);
    const checkpoint = () =>
      client.request<Checkpoint>({
        op: 'checkpoint',
        session: id.session,
        revision: id.revision,
      });
    const initial = await checkpoint();
    const projection = NativeWorldProjection.fromTransferredCheckpoint(
      structuredClone(initial),
      mode,
    );
    projection.installObjectState(id.object_metadata, id.transforms2d);
    assert.equal(
      projection.observe([key]).components[0]!.component !== null,
      mode === modes[3],
    );
    let sequence = 0;
    const advance = (tick: number, count: number) =>
      client.request<{
        next_tick: number;
        failure: unknown;
        ticks: { world: { components: unknown[] } }[];
      }>({
        op: 'advance',
        request: {
          protocol: 'native-session/6',
          session: id.session,
          revision: id.revision,
          sequence: sequence++,
          expected_tick: tick,
          ticks: count,
          inputs: Array.from({ length: count }, () => []),
        },
      });
    const first = await advance(0, 1);
    assert.equal(first.failure, null);
    assert.equal(
      first.ticks[0]!.world.components.length,
      Number(mode === modes[3]),
    );
    projection.applyRecords(first.ticks);
    if (mode === modes[3])
      assert.deepEqual(
        projection.observe([key]).components[0]!.component!.value,
        state('committed'),
      );
    for (let tick = 1; tick < 129; tick += 8) {
      const receipt = await advance(tick, 8);
      assert.equal(receipt.failure, null);
      for (const frame of receipt.ticks)
        assert.equal(frame.world.components.length, 0);
      projection.applyRecords(receipt.ticks);
    }
    const saved = await checkpoint();
    if (expected === undefined) expected = saved;
    else assert.deepEqual(saved, expected);
    const failed = await advance(129, 1);
    assert(failed.failure);
    assert.equal(failed.next_tick, 129);
    assert.equal(failed.ticks.length, 0);
    assert.deepEqual(await checkpoint(), saved);
    const fresh = new NativeRuntimeClient({
      executable: binary,
      projectRoot: root,
    });
    try {
      const restore = {
        op: 'restore',
        object_state_model: true,
        input_actions: source.input_actions,
        project_revision: source.project_revision,
        registry: source.registry,
        checkpoint: saved,
        modules: source.modules,
        systems: source.systems,
        component_observation: mode,
      };
      const forged = structuredClone(saved);
      const rows = forged.components as Array<
        [typeof key, { value: ReturnType<typeof state> }]
      >;
      const ui = rows.find(
        ([candidate]) =>
          candidate.object === key.object &&
          candidate.component === key.component,
      )!;
      ui[1].value.text = '01234567890123456';
      await assert.rejects(fresh.request({ ...restore, checkpoint: forged }));
      const resumed = await fresh.request<Identity>(restore);
      assert.notEqual(resumed.session, id.session);
      assert.equal(resumed.component_observation, mode);
      assert.deepEqual(
        await fresh.request({
          op: 'checkpoint',
          session: resumed.session,
          revision: resumed.revision,
        }),
        saved,
      );
    } finally {
      await fresh.dispose();
    }
    const restored = NativeWorldProjection.fromTransferredCheckpoint(
      structuredClone(saved),
      mode,
    );
    assert.deepEqual(restored.observe([key]), projection.observe([key]));
    cases.push({
      mode,
      idleTicks: 128,
      idleRecords: 0,
      rollback: true,
      checkpointProjection: true,
      freshProcessRestore: true,
      overBudgetTickRollback: true,
      overBudgetRestoreRejected: true,
    });
  } finally {
    await client.dispose();
  }
}
for (const [path, before] of Object.entries(hashes))
  assert.equal(hash(path), before, path);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      result: 'PASS',
      cases,
      guestUiAdmission: false,
      performanceQualification: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ output, cases }));
