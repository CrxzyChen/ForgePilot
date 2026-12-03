import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { validateNativeComponentObservation } from '../studio/resource-validation/native-component-observation.ts';
import type { NativeObservationKey, NativeObservationIdentity } from '../studio/resource-validation/native-component-observation.ts';

const base = resolve('artifacts/r10-native-host-observation-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-')),
  root = join(output, 'project');
const generated = createNativeAccessFixture(root);
// Preserve the neutral scale; inject a deterministic rolled-back write at Tick 8.
const script = join(root, 'scripts/work.ts');
writeFileSync(
  script,
  readFileSync(script, 'utf8').replace(
    'onFixedUpdate(ctx) {',
    "onFixedUpdate(ctx) { if(ctx.tick===8){ctx.writeField('fixture:object-0','instance:state-0','/updates',999);throw Error('observation failure');}",
  ),
);
const paths = [
  'studio/resource-validation/native-component-observation.ts',
  'studio/resource-validation/native-component-value.ts',
  'studio/presentation/native-world-projection.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'scripts/check-r10-native-host-observation.ts',
  'docs/testing/R10-NATIVE-HOST-OBSERVATION-v1.json',
  'target/debug/game-runtime.exe',
  ...generated.map((p) => join(root, p)),
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const key = { object: 'fixture:object-0', component: 'instance:state-0' };
const guard = (r: NativeObservationIdentity) => ({
  session: r.session,
  revision: r.revision,
  tick: r.tick,
});
const records = [];
try {
  for (const mode of ['direct', 'worker'] as const) {
    const session =
      mode === 'direct'
        ? await NativeProjectSession.open(
            root,
            resolve('target/debug/game-runtime.exe'),
            { observe: false },
          )
        : await NativeSessionHost.open(
            root,
            resolve('target/debug/game-runtime.exe'),
            { observe: false },
          );
    try {
      const initial = await session.observeNative([key]);
      assert.equal(initial.tick, 0);
      assert.equal(initial.failed, false);
      if (session instanceof NativeProjectSession)
        assert.equal(session.observationWork, null);
      const keys = [{ ...key }],
        expected = guard(initial);
      const queued = session.observeNative(keys, expected);
      keys[0]!.object = 'fixture:missing';
      expected.session = 'session:mutated';
      assert.deepEqual(await queued, initial);
      for (const input of [
        null,
        {},
        [null],
        [{ ...key, extra: true }],
        [{ object: 'invalid', component: key.component }],
        Array(257).fill(key),
      ])
        await assert.rejects(
          session.observeNative(input as NativeObservationKey[]),
          { code: 'NATIVE_OBSERVATION_INPUT' },
        );
      const advancing = session.advance(Array.from({ length: 8 }, () => []));
      const observed = session.observeNative([key]);
      const stale = session.observeNative([key], guard(initial));
      // Attach rejection handling before awaiting the preceding work.
      const staleCheck = assert.rejects(stale, {
        code: 'NATIVE_OBSERVATION_CONFLICT',
      });
      assert.equal((await advancing).failure, null);
      const at8 = await observed;
      assert.equal(at8.tick, 8);
      await staleCheck;
      assert.equal(
        (at8.components[0]!.component!.value as { updates: number }).updates,
        8,
      );
      const saved = await session.checkpoint();
      const failed = await session.advance([[]]);
      assert(failed.failure);
      const afterFailure = await session.observeNative([key]);
      assert.equal(afterFailure.failed, true);
      assert.equal(afterFailure.tick, 8);
      assert.deepEqual(afterFailure.components, at8.components);
      const restoring = session.restore(saved);
      const oldWorld = assert.rejects(
        session.observeNative([key], guard(at8)),
        { code: 'NATIVE_OBSERVATION_CONFLICT' },
      );
      const newWorld = session.observeNative([key]);
      await restoring;
      await oldWorld;
      const restored = await newWorld;
      assert.notEqual(restored.session, at8.session);
      assert.equal(restored.failed, false);
      assert.deepEqual(restored.components, at8.components);
      const invalid = { ...restored, components: [] };
      delete (invalid as { failed?: boolean }).failed;
      assert.throws(
        () =>
          validateNativeComponentObservation(
            invalid,
            [key],
            guard(restored),
            false,
          ),
        { code: 'NATIVE_OBSERVATION_RESPONSE' },
      );
      const pending = session.observeNative([key]);
      const closed = assert.rejects(pending);
      await session.close();
      await closed;
      await assert.rejects(session.observeNative([key]), {
        code: 'NATIVE_LIFECYCLE_CLOSED',
      });
      records.push({ mode, initial, at8, afterFailure, restored });
    } finally {
      await session.close();
    }
  }
  // Poison an actual native reply on the owning client to verify fail-closed cleanup.
  const client = new NativeRuntimeClient({
    executable: resolve('target/debug/game-runtime.exe'),
    projectRoot: root,
  });
  const session = await NativeProjectSession.open(
    root,
    resolve('target/debug/game-runtime.exe'),
    { observe: false, client },
  );
  const request = client.request.bind(client);
  client.request = async function <T>(
    command: unknown,
    ...args: Parameters<typeof request> extends [unknown, ...infer R]
      ? R
      : never
  ): Promise<T> {
    const result = await request<T>(command, ...args);
    if ((command as { op: string }).op === 'observe_components')
      (result as { tick: number }).tick++;
    return result;
  };
  await assert.rejects(session.observeNative([key]), {
    code: 'NATIVE_OBSERVATION_RESPONSE',
  });
  await client.closed;
  await session.close();
  assert.equal(session.transportResidency.childProcesses, 0);
  assert.deepEqual(records[0]!.at8.components, records[1]!.at8.components);
  const { failed: _failed, ...wire } = records[0]!.initial;
  const corruptions: Array<(v: typeof wire) => void> = [
    (v) => {
      v.tick++;
    },
    (v) => {
      v.session = 'session:wrong';
    },
    (v) => {
      v.revision = 'wrong';
    },
    (v) => {
      Object.assign(v, { version: 'unknown' });
    },
    (v) => {
      Object.assign(v, { extra: true });
    },
    (v) => {
      v.components = [];
    },
    (v) => {
      v.components[0]!.key.component = 'instance:wrong';
    },
    (v) => {
      Object.assign(v.components[0]!, { objectExists: 1 });
    },
    (v) => {
      v.components[0]!.objectExists = false;
    },
    (v) => {
      Object.assign(v.components[0]!.component!, { enabled: 1 });
    },
    (v) => {
      v.components[0]!.component!.component_type = 'invalid';
    },
    (v) => {
      v.components[0]!.component!.value = Infinity;
    },
    (v) => {
      v.components[0]!.component!.value = 'x'.repeat(12000);
    },
  ];
  for (const corrupt of corruptions) {
    const bad = structuredClone(wire);
    corrupt(bad);
    assert.throws(
      () => validateNativeComponentObservation(bad, [key], guard(wire), false),
      { code: 'NATIVE_OBSERVATION_RESPONSE' },
    );
  }
  const overBudget = structuredClone(wire);
  overBudget.components = Array.from({ length: 23 }, () => ({
    ...structuredClone(wire.components[0]!),
    component: { component_type: null, value: 'x'.repeat(8000) },
  }));
  assert.throws(
    () =>
      validateNativeComponentObservation(
        overBudget,
        Array(23).fill(key),
        guard(wire),
        false,
      ),
    { code: 'NATIVE_OBSERVATION_RESPONSE' },
  );
  assert(paths.every((p) => hash(p) === hashes[p]));
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        scope:
          'Explicit direct/Worker observeNative; mirror disabled only by existing explicit open option; default unchanged',
        records,
        rejectedMalformedReplies: corruptions.length + 1,
        hashes,
      },
      null,
      2,
    ),
  );
  console.log('PASS native host observation:', output);
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
}
