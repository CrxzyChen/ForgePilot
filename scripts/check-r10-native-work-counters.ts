import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

const evidence = resolve('artifacts/r10-native-work-counters-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const runs = [];
for (let repetition = 0; repetition < 3; repetition++) {
  const session = await NativeProjectSession.open(
    'fixtures/r10/native-project',
    binary,
  );
  try {
    const opened = session.transportWork;
    assert.equal(opened.dispatchedRequests, 1);
    const receipts = [];
    for (let tick = 0; tick < 32; tick++) {
      const before = session.transportWork;
      const receipt = await session.advance([[]]);
      assert.equal(receipt.failure, null);
      assert.equal(receipt.work.module_compilations, 1);
      assert.equal(receipt.work.system_calls, tick + 1);
      assert.equal(receipt.work.module_instantiations, tick + 1);
      const after = session.transportWork;
      assert.equal(after.dispatchedRequests - before.dispatchedRequests, 1);
      // Exact bytes of the permitted advance envelope, independent of scene size.
      const expected = Buffer.byteLength(
        JSON.stringify({
          protocol: 'native-session/6',
          command: {
            op: 'advance',
            request: {
              protocol: 'native-session/6',
              session: receipt.session,
              revision: receipt.revision,
              sequence: receipt.sequence,
              expected_tick: tick,
              ticks: 1,
              inputs: [[]],
            },
          },
        }) + '\n',
      );
      assert.equal(after.dispatchedBytes - before.dispatchedBytes, expected);
      receipts.push({ tick, work: receipt.work, requestBytes: expected });
    }
    const wire = session.transportWork;
    await session.close();
    assert.deepEqual(session.transportWork, wire);
    runs.push({ repetition, opened, wire, receipts });
  } finally {
    await session.close();
  }
}
const sources = [
  binary,
  'scripts/check-r10-native-work-counters.ts',
  'docs/testing/R10-NATIVE-WORK-COUNTERS-v1.json',
  'studio/runtime-host/adapters/native-runtime-client.ts',
  'studio/runtime-host/native-project-session.ts',
  'crates/engine-runtime/src/native_session.rs',
  'crates/engine-runtime/src/native_execution.rs',
  'crates/engine-runtime/src/behavior/calls.rs',
  'crates/engine-runtime/src/native_session/tests.rs',
];
const report = JSON.stringify(
  {
    correctness: 'PASS',
    qualification: 'NOT_RUN',
    output,
    runs,
    limitations:
      'No default-read JSON or memory/lifecycle qualification claim.',
    hashes: Object.fromEntries(
      sources.map((p) => [
        p,
        createHash('sha256').update(readFileSync(p)).digest('hex'),
      ]),
    ),
  },
  null,
  2,
);
writeFileSync(join(output, 'result.json'), report);
writeFileSync(join(evidence, 'result.json'), report);
console.log(
  'PASS native work counters: 3 processes, 96 single ticks, exact advance wire bytes, no recompilation',
  output,
);
