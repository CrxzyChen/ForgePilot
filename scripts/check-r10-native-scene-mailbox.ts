import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { prepareNativeProject } from '../studio/compiler/native-project-loader.ts';

const base = resolve('artifacts/r10-native-scene-mailbox-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'project');
cpSync(resolve('fixtures/r10/native-project'), root, { recursive: true });
writeFileSync(
  join(root, 'scripts/movement.ts'),
  `export const movement={onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.setState({id:ctx.requestScene('fixture:second')});
 else if(ctx.tick===1){const result=ctx.takePersistenceResult(ctx.getState().id);
 if(result?.outcome.code!=='NATIVE_SCENE_UNKNOWN')throw Error('wrong scene result');ctx.setState(result);}
}};`,
);
// Trusted raw process selection only: project/template admission remains v1 until dispatch exists.
const prepared = {
  ...prepareNativeProject(root),
  persistence: 'native-persistence-mailbox/2',
};
writeFileSync(join(output, 'program.json'), JSON.stringify(prepared, null, 2));
const executable = resolve('target/debug/game-runtime.exe');
const sources = [
  'scripts/check-r10-native-scene-mailbox.ts',
  'crates/engine-runtime/src/native_execution/persistence.rs',
  'crates/engine-runtime/src/native_execution/checkpoint.rs',
  'crates/engine-runtime/src/native_execution/persistence/scene_tests.rs',
  'crates/engine-runtime/src/admission/mod.rs',
  'crates/engine-runtime/src/native_session.rs',
  'docs/testing/R10-NATIVE-SCENE-MAILBOX-v1.json',
  executable,
  join(output, 'program.json'),
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(sources.map((p) => [p, hash(p)]));
const clients: NativeRuntimeClient[] = [];
function client() {
  const value = new NativeRuntimeClient({ projectRoot: root, executable });
  clients.push(value);
  return value;
}
type Identity = { session: string; revision: string; tick: number };
type Receipt = {
  next_tick: number;
  ticks: unknown[];
  failure: unknown;
  persistence_yield?: {
    version: string;
    pending: unknown[];
    remaining_frames: number;
  };
};
const command = (
  identity: Identity,
  sequence: number,
  tick: number,
  count: number,
  inputs: unknown[] = [],
) => ({
  op: 'advance',
  request: {
    protocol: 'native-session/6',
    session: identity.session,
    revision: identity.revision,
    sequence,
    expected_tick: tick,
    ticks: count,
    inputs: Array.from({ length: count }, () => []),
    persistence_boundary: 'yield/1',
    persistence_inputs: inputs,
  },
});
const failures: string[] = [];
async function rejects(action: Promise<unknown>, code: string) {
  await assert.rejects(action, { code });
  failures.push(code);
}
try {
  const first = client(),
    second = client();
  const opened = await first.request<Identity>(prepared);
  const next = await second.request<Identity>(prepared);
  assert.notEqual(first.pid, second.pid);
  const replacement = {
    op: 'replace_scene',
    expected_session: opened.session,
    expected_revision: opened.revision,
    request_id: 'save:0',
    program: prepared,
  };
  await rejects(first.request(replacement), 'SDK_SCENE_REQUEST_UNKNOWN');
  const yielded = await first.request<Receipt>(command(opened, 0, 0, 3));
  assert.equal(yielded.failure, null);
  assert.equal(yielded.next_tick, 1);
  assert.equal(yielded.ticks.length, 1);
  assert.deepEqual(yielded.persistence_yield, {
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
  });
  const checkpoint = await first.request({
    op: 'checkpoint',
    session: opened.session,
    revision: opened.revision,
  });
  await rejects(
    first.request({ ...replacement, expected_session: next.session }),
    'SDK_SESSION_IDENTITY_CONFLICT',
  );
  const badProgram = structuredClone(prepared);
  badProgram.components[0]![1].value.x = 'not-a-number';
  await rejects(
    first.request({ ...replacement, program: badProgram }),
    'SDK_SCHEMA_INVALID',
  );
  const restore = {
    op: 'restore',
    expected_session: next.session,
    expected_revision: next.revision,
    persistence: prepared.persistence,
    input_actions: prepared.input_actions,
    project_revision: prepared.project_revision,
    registry: prepared.registry,
    modules: prepared.modules,
    systems: prepared.systems,
    checkpoint,
  };
  await rejects(
    second.request({ ...restore, persistence: 'native-persistence-mailbox/1' }),
    'SDK_PERSISTENCE_MODEL_CONFLICT',
  );
  const restored = await second.request<Identity>(restore);
  assert.notEqual(restored.session, next.session);
  await rejects(
    second.request(command(next, 0, 1, 1)),
    'SDK_SESSION_IDENTITY_CONFLICT',
  );
  const wrong = [{ id: 'save:0', outcome: { status: 'saved', tick: 1 } }];
  await rejects(
    first.request(command(opened, 1, 1, 1, wrong)),
    'SDK_PERSISTENCE_RECEIPT_INVALID',
  );
  assert.deepEqual(
    await first.request({
      op: 'checkpoint',
      session: opened.session,
      revision: opened.revision,
    }),
    checkpoint,
  );
  const outcomes = [
    {
      id: 'save:0',
      outcome: { status: 'failed', code: 'NATIVE_SCENE_UNKNOWN' },
    },
  ];
  const continued = await first.request<Receipt>(
    command(opened, 1, 1, 2, outcomes),
  );
  const replayed = await second.request<Receipt>(
    command(restored, 0, 1, 2, outcomes),
  );
  assert.equal(continued.failure, null);
  assert.deepEqual(continued.ticks, replayed.ticks);
  const final = await first.request({
    op: 'checkpoint',
    session: opened.session,
    revision: opened.revision,
  });
  assert.deepEqual(
    final,
    await second.request({
      op: 'checkpoint',
      session: restored.session,
      revision: restored.revision,
    }),
  );
  const failed = client();
  const failedIdentity = await failed.request<Identity>({
    ...prepared,
    modules: [
      {
        ...prepared.modules[0],
        code: "exports.movement={onFixedUpdate(ctx){ctx.requestScene('fixture:second');throw Error('rollback');}};",
      },
    ],
  });
  const before = await failed.request({
    op: 'checkpoint',
    session: failedIdentity.session,
    revision: failedIdentity.revision,
  });
  const aborted = await failed.request<Receipt>(
    command(failedIdentity, 0, 0, 3),
  );
  assert(aborted.failure);
  assert.equal(aborted.next_tick, 0);
  assert.equal(aborted.persistence_yield, undefined);
  assert.deepEqual(
    await failed.request({
      op: 'checkpoint',
      session: failedIdentity.session,
      revision: failedIdentity.revision,
    }),
    before,
  );
  const hashesVerified = sources.every((p) => hash(p) === hashes[p]);
  assert(hashesVerified);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        hashes,
        hashesVerified,
        pids: clients.map((c) => c.pid),
        yielded,
        failures,
        checkpoint,
        final,
        aborted,
      },
      null,
      2,
    ),
  );
  console.log('PASS native scene mailbox process boundary', output);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify(
      { status: 'FAIL', error: String(error), hashes, failures },
      null,
      2,
    ),
  );
  throw error;
} finally {
  await Promise.all(clients.map((c) => c.dispose()));
}
