import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { copyNativePersistenceDelivery, validNativePersistenceYield } from '../studio/runtime-host/native-persistence-input.ts';
import { type NativePersistenceDelivery } from '../studio/contracts/session-data.ts';

const base = resolve('artifacts/r10-native-persistence-input-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-')),
  root = join(output, 'project');
cpSync(resolve('fixtures/r10/native-render-2d'), root, { recursive: true });
const path = join(root, 'scripts/runtime.json');
writeFileSync(
  path,
  JSON.stringify({
    ...JSON.parse(readFileSync(path, 'utf8')),
    persistence: 'native-persistence-mailbox/1',
  }),
);
writeFileSync(
  join(root, 'scripts/movement.ts'),
  `export const movement={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.setState({id:ctx.requestSave('campaign')});
 else {const state=ctx.getState();const result=ctx.takePersistenceResult(state.id);
 if(ctx.tick===1&&result?.outcome.status!=='saved')throw Error('missing result');
 if(ctx.tick>1&&result!==null)throw Error('duplicate result');
 ctx.setState({id:state.id,result:result??state.result,count:(state.count??0)+1});}
}};`,
);
const paths = [
  'crates/engine-runtime/src/native_session.rs',
  'crates/engine-runtime/src/native_session/persistence_tests.rs',
  'docs/testing/R10-NATIVE-PERSISTENCE-BOUNDARY-v1.json',
  'studio/runtime-host/native-persistence-input.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'scripts/check-r10-native-persistence-input.ts',
  'docs/testing/R10-NATIVE-PERSISTENCE-INPUT-v1.json',
  'target/debug/game-runtime.exe',
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const delivery = (session: string): NativePersistenceDelivery => ({
  session,
  inputs: [{ id: 'save:0', outcome: { status: 'saved', tick: 1 } }],
});
const cases = [
  null,
  {},
  {
    session: 'session:x',
    inputs: Array.from({ length: 17 }, () => delivery('session:x').inputs[0]),
  },
  { ...delivery('session:x'), extra: 1 },
  {
    session: 'session:x',
    inputs: [{ id: 'save:01', outcome: { status: 'saved', tick: 1 } }],
  },
  {
    session: 'session:x',
    inputs: [{ id: 'save:0', outcome: { status: 'saved', tick: -1 } }],
  },
  {
    session: 'session:x',
    inputs: [{ id: 'save:0', outcome: { status: 'failed', code: 'bad code' } }],
  },
  {
    session: 'session:x',
    inputs: [{ id: 'save:0', outcome: { status: 'missing', tick: 1 } }],
  },
  {
    session: 'session:x',
    inputs: [...delivery('session:x').inputs, ...delivery('session:x').inputs],
  },
];
for (const bad of cases)
  assert.throws(
    () => copyNativePersistenceDelivery(bad as NativePersistenceDelivery),
    { code: 'NATIVE_PERSISTENCE_INPUT_INVALID' },
  );
const yieldFixture = {
  version: 'native-persistence-yield/1',
  remaining_frames: 2,
  pending: [
    {
      id: 'save:0',
      system: 'fixture:movement',
      slot: 'campaign',
      operation: 'save',
      outcome: null,
    },
  ],
};
assert(validNativePersistenceYield(yieldFixture, 'yield/1', 3, 1, false));
for (const malformed of [
  { ...yieldFixture, remaining_frames: 3 },
  { ...yieldFixture, pending: [] },
  {
    ...yieldFixture,
    pending: [...yieldFixture.pending, ...yieldFixture.pending],
  },
  { ...yieldFixture, unexpected: 1 },
])
  assert(!validNativePersistenceYield(malformed, 'yield/1', 3, 1, false));
assert(!validNativePersistenceYield(yieldFixture, undefined, 3, 1, false));
assert(!validNativePersistenceYield(yieldFixture, 'yield/1', 3, 1, true));
const sceneYield = {
  version: 'native-persistence-yield/2',
  remaining_frames: 2,
  pending: [
    {
      id: 'save:0',
      system: 'fixture:movement',
      scene: 'fixture:second',
      operation: 'scene',
      outcome: null,
    },
  ],
};
assert(
  validNativePersistenceYield(
    sceneYield,
    'yield/1',
    3,
    1,
    false,
    'native-persistence-yield/2',
  ),
);
assert(!validNativePersistenceYield(sceneYield, 'yield/1', 3, 1, false));
for (const pending of [
  [{ ...sceneYield.pending[0], slot: 'forbidden' }],
  [{ ...sceneYield.pending[0], scene: '../escape' }],
  [{ ...sceneYield.pending[0], operation: 'unknown' }],
])
  assert(
    !validNativePersistenceYield(
      { ...sceneYield, pending },
      'yield/1',
      3,
      1,
      false,
      'native-persistence-yield/2',
    ),
  );
const records = [];
try {
  for (const mode of ['session', 'worker'] as const) {
    const host =
      mode === 'session'
        ? await NativeProjectSession.open(
            root,
            resolve('target/debug/game-runtime.exe'),
            { observe: true },
          )
        : await NativeSessionHost.open(
            root,
            resolve('target/debug/game-runtime.exe'),
            { observe: true },
          );
    const advance = (
      frames: Parameters<NativeSessionHost['advance']>[0],
      input?: NativePersistenceDelivery,
      boundary?: 'yield/1',
    ) =>
      host instanceof NativeProjectSession
        ? host.advance(frames, false, input, boundary)
        : host.advance(frames, input, boundary);
    try {
      const first = await advance([[], [], []], undefined, 'yield/1');
      assert.equal(first.failure, null);
      assert.equal(first.next_tick, 1);
      assert.equal(first.ticks.length, 1);
      assert.deepEqual(first.persistence_yield, yieldFixture);
      const pending = await host.checkpoint();
      const waiting = await advance([[], []], undefined, 'yield/1');
      assert.equal(waiting.next_tick, 1);
      assert.equal(waiting.ticks.length, 0);
      assert.equal(waiting.persistence_yield!.remaining_frames, 2);
      assert.deepEqual(await host.checkpoint(), pending);
      const bad = delivery(first.session);
      bad.inputs[0]!.id = 'save:99';
      await assert.rejects(advance([[]], bad), {
        code: 'SDK_PERSISTENCE_REQUEST_UNKNOWN',
      });
      assert.deepEqual(await host.checkpoint(), pending);
      const input = delivery(first.session);
      const promise = advance([[], []], input);
      input.inputs[0]!.outcome = { status: 'failed', code: 'MUTATED' };
      const result = await promise;
      assert.equal(result.failure, null);
      assert.equal(result.next_tick, 3);
      const ticks = result.ticks as Array<{
        state: { persistence_inputs?: unknown[] };
      }>;
      assert.deepEqual(
        ticks[0]!.state.persistence_inputs,
        delivery(first.session).inputs,
      );
      assert.equal(ticks[1]!.state.persistence_inputs, undefined);
      const completed = await host.checkpoint();
      await assert.rejects(advance([[]], delivery(first.session)), {
        code: 'SDK_PERSISTENCE_REQUEST_UNKNOWN',
      });
      assert.deepEqual(await host.checkpoint(), completed);
      await host.restore(pending);
      await assert.rejects(advance([[]], delivery(first.session)), {
        code: 'NATIVE_PERSISTENCE_SESSION_CONFLICT',
      });
      assert.deepEqual(await host.checkpoint(), pending);
      // Restored identity is authoritative host observation, not an inferred ID.
      const restored = await host.observe([]);
      assert.notEqual(restored.session, first.session);
      const replayed =
        host instanceof NativeProjectSession
          ? await advance([[], []], delivery(restored.session), 'yield/1')
          : await host.advanceSummary(
              [[], []],
              delivery(restored.session),
              'yield/1',
            );
      assert.equal(replayed.failure, null);
      assert.equal(replayed.persistence_yield, undefined);
      assert.deepEqual(await host.checkpoint(), completed);
      await host.close();
      records.push({ mode, result, completed });
    } finally {
      await host.close();
    }
  }
  assert.deepEqual(records[0]!.completed, records[1]!.completed);
  assert(paths.every((p) => hash(p) === hashes[p]));
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        scope: 'Explicit host outcome bridge; no automatic disk dispatch',
        hashes,
        malformedCases: cases.length,
        records,
      },
      null,
      2,
    ),
  );
  console.log('PASS', output);
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
}
