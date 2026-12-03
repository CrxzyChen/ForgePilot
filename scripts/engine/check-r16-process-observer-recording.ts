import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { runEngineGate } from './evidence.ts';
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';

type Reply = { error: { code: string; message: string; killed?: boolean } | null; stdout: string; stderr: string };
const valid = (rssBytes: number, rootBirth = '123'): Reply => ({ error: null, stdout: JSON.stringify({ status: 'MEASURED', version: 'owned-process-tree/2', rootBirth, rssBytes }), stderr: '' });
const unavailable: Reply = { error: { code: 'ETIMEDOUT', message: 'reader unavailable', killed: true }, stdout: 'partial stdout', stderr: 'raw stderr' };
function harness(replies: Reply[]) {
  const calls: unknown[][] = [], writes: unknown[] = [], delays: number[] = [];
  const execFile = (...args: unknown[]) => {
    const reply = replies[calls.length]; calls.push(args.slice(0, 3)); assert(reply, 'Unexpected reader invocation');
    (args[3] as (error: Reply['error'], stdout: string, stderr: string) => void)(reply.error, reply.stdout, reply.stderr);
  };
  const tree = runInNewContext(ownedProcessObserverSource('observer.py') + '\ntree;', {
    assert, execFile, write: (name: string, value: unknown) => writes.push({ name, value: structuredClone(value) }), performance, process: { pid: 42 },
    setTimeout: (done: () => void, ms: number) => { delays.push(ms); done(); },
  }) as (label: string) => Promise<{ rssBytes: number }>;
  return { calls, writes, delays, tree };
}
await runEngineGate('R16', 'r16-game-ui-audio/1', 'process-observer-recording', 'OFFLINE_OBSERVER_CONTROL_FLOW_NOT_MEMORY_MEASUREMENT', [
  { id: 'first-valid-over-budget-sample-is-never-retried', async run() {
    const h = harness([valid(999 * 1048576)]); assert.equal((await h.tree('high')).rssBytes, 999 * 1048576);
    assert.equal(h.calls.length, 1); assert.deepEqual(h.delays, []); assert.equal(h.writes.length, 1);
    return { invocations: 1, selection: 'first valid regardless of RSS' };
  } },
  { id: 'transient-failure-recorded-before-first-valid-result', async run() {
    const h = harness([unavailable, valid(400)]); assert.equal((await h.tree('retry')).rssBytes, 400);
    assert.equal(h.calls.length, 2); assert.deepEqual(h.delays, [20]);
    const raw = JSON.stringify(h.writes[0]); for (const text of ['partial stdout', 'raw stderr', 'ETIMEDOUT', '"killed":true', 'retry']) assert(raw.includes(text));
    return { invocations: 2, failurePersistedBeforeSuccess: true };
  } },
  { id: 'three-unavailable-attempts-abort-with-all-raw-data', async run() {
    const h = harness([unavailable, unavailable, unavailable]);
    await assert.rejects(h.tree('exhausted'), /OWNED_PROCESS_OBSERVATION_UNAVAILABLE:exhausted/);
    assert.equal(h.calls.length, 3); assert.equal(h.writes.length, 3); assert.deepEqual(h.delays, [20, 20]);
    return { invocations: 3, rawWrites: 3 };
  } },
  { id: 'malformed-success-fails-without-retrying', async run() {
    for (const stdout of ['invalid JSON', JSON.stringify({ status: 'NOT_RUN' }), JSON.stringify({ status: 'MEASURED', version: 'wrong' })]) {
      const h = harness([{ error: null, stdout, stderr: 'kept' }]); await assert.rejects(h.tree('malformed'));
      assert.equal(h.calls.length, 1); assert.equal(h.writes.length, 1); assert.deepEqual(h.delays, []);
    }
    return { malformedResponses: 3 };
  } },
  { id: 'root-birth-is-passed-back-and-changes-abort', async run() {
    const h = harness([valid(100), valid(200, '456')]); await h.tree('first'); await assert.rejects(h.tree('changed'));
    assert.deepEqual(Array.from(h.calls[1]![1] as string[]), ['-X', 'utf8', 'observer.py', '42', '123']);
    assert.equal(h.calls.length, 2); assert.equal(h.writes.length, 2); assert.deepEqual(h.delays, []);
    return { invocations: 2, identityChangeRejected: true };
  } },
], [process.argv[1]!, 'scripts/engine/owned-process-observer-source.ts', 'docs/testing/R16-UI-AUDIO-CYCLE-MEASUREMENT.json'], () => []);
