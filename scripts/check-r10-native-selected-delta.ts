import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { prepareNativeProject } from '../studio/compiler/native-project-loader.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

const mode = 'presentation-components/1';
const base = resolve('artifacts/r10-native-selected-delta-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-')),
  root = join(output, 'project');
const generated = createNativeAccessFixture(root);
const read = (path: string) =>
  JSON.parse(readFileSync(join(root, path), 'utf8'));
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value));
const scene = read('scenes/main.game.json');
scene.objects[0].components.push({
  id: 'instance:transform',
  type: 'core:transform2d',
  enabled: true,
  data: { position: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
});
put('scenes/main.game.json', scene);
const manifest = read('scripts/runtime.json');
manifest.builtin_components = ['core:transform2d'];
manifest.systems[0].writable.push({
  object: 'fixture:object-0',
  component: 'instance:transform',
});
put('scripts/runtime.json', manifest);
const scriptPath = join(root, 'scripts/work.ts');
writeFileSync(
  scriptPath,
  readFileSync(scriptPath, 'utf8')
    .replace(
      'for (let i=0;',
      "ctx.writeField('fixture:object-0','instance:transform','/position/x',ctx.tick+1);\n  for (let i=0;",
    )
    .replace(
      '}};',
      "if(ctx.tick===8)throw Error('failure after writes');\n}};",
    ),
);
const source = prepareNativeProject(root);
const binary = resolve('target/debug/game-runtime.exe');
type Identity = {
  session: string;
  revision: string;
  tick: number;
  component_observation?: string;
};
type Checkpoint = {
  tick: number;
  components: Array<
    [{ object: string; component: string }, { value: unknown }]
  >;
};
type Receipt = {
  next_tick: number;
  component_observation?: string;
  failure: null | { code: string };
  ticks: Array<{
    world: {
      components: unknown[][];
      transforms2d: unknown;
      object_metadata: unknown;
    };
    state: unknown;
  }>;
};
const makeClient = () =>
  new NativeRuntimeClient({ executable: binary, projectRoot: root });
const records = [];
for (let repetition = 0; repetition < 3; repetition++) {
  const full = makeClient(),
    selected = makeClient();
  try {
    const a = await full.request<Identity>(source);
    const b = await selected.request<Identity>({
      ...source,
      component_observation: mode,
    });
    assert.equal(a.component_observation, undefined);
    assert.equal(b.component_observation, mode);
    assert.equal(a.revision, b.revision);
    const checkpoint = (client: NativeRuntimeClient, id: Identity) =>
      client.request<Checkpoint>({
        op: 'checkpoint',
        session: id.session,
        revision: id.revision,
      });
    const advance = (
      client: NativeRuntimeClient,
      id: Identity,
      sequence: number,
      tick: number,
      count: number,
    ) =>
      client.request<Receipt>({
        op: 'advance',
        request: {
          protocol: 'native-session/6',
          session: id.session,
          revision: id.revision,
          sequence,
          expected_tick: tick,
          ticks: count,
          inputs: Array.from({ length: count }, () => []),
        },
      });
    const a0 = full.work.receivedBytes,
      b0 = selected.work.receivedBytes;
    const ar = await advance(full, a, 0, 0, 4),
      br = await advance(selected, b, 0, 0, 4);
    const fullBytes = full.work.receivedBytes - a0,
      selectedBytes = selected.work.receivedBytes - b0;
    assert.equal(br.component_observation, mode);
    assert.equal(ar.component_observation, undefined);
    assert.equal(ar.failure, null);
    assert.equal(br.failure, null);
    assert.equal(br.next_tick, 4);
    for (let i = 0; i < 4; i++) {
      assert.equal(ar.ticks[i]!.world.components.length, 257);
      assert.equal(br.ticks[i]!.world.components.length, 1);
      assert.deepEqual(
        br.ticks[i]!.world.components,
        ar.ticks[i]!.world.components.filter(
          (row) => row[2] === 'core:transform2d',
        ),
      );
      assert.deepEqual(
        br.ticks[i]!.world.transforms2d,
        ar.ticks[i]!.world.transforms2d,
      );
      assert.deepEqual(
        br.ticks[i]!.world.object_metadata,
        ar.ticks[i]!.world.object_metadata,
      );
      assert.deepEqual(br.ticks[i]!.state, ar.ticks[i]!.state);
    }
    assert(selectedBytes < fullBytes);
    assert.deepEqual(await advance(selected, b, 0, 0, 4), br);
    const saved = await checkpoint(selected, b);
    assert.deepEqual(saved, await checkpoint(full, a));
    const query = await selected.request<{
      components: Array<{ component: { value: { updates: number } } }>;
    }>({
      op: 'observe_components',
      request: {
        version: 'native-component-observation/1',
        session: b.session,
        revision: b.revision,
        expected_tick: 4,
        components: [
          { object: 'fixture:object-0', component: 'instance:state-0' },
        ],
      },
    });
    assert.equal(query.components[0]!.component.value.updates, 4);
    await advance(full, a, 1, 4, 4);
    await advance(selected, b, 1, 4, 4);
    const at8 = await checkpoint(selected, b);
    assert.deepEqual(at8, await checkpoint(full, a));
    const failure = await advance(selected, b, 2, 8, 1);
    assert(failure.failure);
    assert.equal(failure.next_tick, 8);
    assert.equal(failure.ticks.length, 0);
    assert.deepEqual(at8, await checkpoint(selected, b));
    const restore = {
      op: 'restore',
      object_state_model: true,
      input_actions: source.input_actions,
      project_revision: source.project_revision,
      registry: source.registry,
      checkpoint: saved,
      modules: source.modules,
      systems: source.systems,
    };
    await assert.rejects(
      selected.request({
        ...restore,
        expected_session: b.session,
        expected_revision: b.revision,
        component_observation: 'presentation-components/5',
      }),
    );
    assert.deepEqual(at8, await checkpoint(selected, b));
    // A new process can restore the same complete checkpoint under either policy.
    const fresh = makeClient();
    try {
      const c = await fresh.request<Identity>({
        ...restore,
        ...(repetition % 2 ? {} : { component_observation: mode }),
      });
      assert.notEqual(c.session, b.session);
      await advance(fresh, c, 0, 4, 4);
      assert.deepEqual(await checkpoint(fresh, c), at8);
    } finally {
      await fresh.dispose();
    }
    records.push({
      repetition,
      fullBytes,
      selectedBytes,
      fullRows: 1028,
      selectedRows: 4,
      checkpointEquality: true,
      failedTickAtomic: true,
      newProcessRestore: true,
    });
  } finally {
    await Promise.all([full.dispose(), selected.dispose()]);
  }
}

// The existing full-mirror consumer must reject an unsolicited partial receipt.
const client = makeClient();
const requestPrepared = client.requestPrepared.bind(client);
client.requestPrepared = async (...args: Parameters<typeof requestPrepared>) =>
  ({
    ...((await requestPrepared(...args)) as object),
    component_observation: mode,
  }) as never;
await assert.rejects(
  NativeProjectSession.open(root, binary, { observe: true, client }),
  { code: 'NATIVE_LIFECYCLE_RESPONSE' },
);
await client.closed;
const advanceClient = makeClient();
const completeSession = await NativeProjectSession.open(root, binary, {
  observe: true,
  client: advanceClient,
});
try {
  const originalRequest = advanceClient.request.bind(advanceClient);
  advanceClient.request = async (
    ...args: Parameters<typeof originalRequest>
  ) => {
    const value = await originalRequest(...args);
    return (
      (args[0] as { op?: string }).op === 'advance'
        ? { ...(value as object), component_observation: mode }
        : value
    ) as never;
  };
  await assert.rejects(completeSession.advance([[]]), {
    code: 'NATIVE_LIFECYCLE_RESPONSE',
  });
  await advanceClient.closed;
  assert.equal(completeSession.tick, 0);
} finally {
  await completeSession.close();
}
const sources = [
  'docs/testing/R10-NATIVE-SELECTED-DELTA-v1.json',
  'scripts/check-r10-native-selected-delta.ts',
  'scripts/r10/native-access-fixture.ts',
  'crates/engine-world/src/native_components.rs',
  'crates/engine-world/src/native_components/delta_selection.rs',
  'crates/engine-runtime/src/native_execution.rs',
  'crates/engine-runtime/src/native_session.rs',
  'crates/engine-runtime/src/bin/game-runtime.rs',
  'studio/runtime-host/native-project-session.ts',
  binary,
  ...generated.map((path) => join(root, path)),
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      records,
      legacyConsumerRejectsPartial: true,
      hashes: Object.fromEntries(
        sources.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS native selected delta:', output);
