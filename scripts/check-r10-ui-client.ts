import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createNativeUiClient } from '../studio/runtime-host/adapters/native-ui-client.ts';
import { prepareNativeRequest } from '../studio/compiler/native-prepared-request.ts';

const base = resolve('artifacts/r10-ui-client-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const executable = resolve('target/debug/ui-runtime.exe');
const files = [
  'scripts/check-r10-ui-client.ts',
  'docs/testing/R10-UI-CLIENT-v1.json',
  'studio/runtime-host/adapters/native-ui-client.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
  'studio/compiler/native-prepared-request.ts',
  'studio/runtime-host/adapters/native-reply-scan.ts',
  'studio/runtime-host/native-json-number.ts',
  'studio/contracts/project.ts',
  executable,
];
const hashes = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const before = hashes();
const cases: string[] = [];
const trials: unknown[] = [];
const document = {
  version: 'native-ui-document/1',
  nodes: [
    {
      id: 'menu:start',
      parent: null,
      kind: 'button',
      anchors_min: [0, 0],
      anchors_max: [1, 1],
      offsets: [20, 20, -20, -20],
      visible: true,
      enabled: true,
      clip_children: true,
      text: '开始',
    },
  ],
};
const command = (op: string, revision = 0, extra = {}) => ({
  op,
  session: 'ui-session:test',
  revision,
  ...extra,
});
const emptyResidency = {
  childProcesses: 0,
  activeRequests: 0,
  queuedRequests: 0,
  queuedBytes: 0,
  responseBufferBytes: 0,
  timeoutHandles: 0,
};
let failure: string | undefined;
try {
  for (let i = 0; i < 3; i++) {
    const client = createNativeUiClient({
      executable,
      projectRoot: process.cwd(),
    });
    try {
      assert.deepEqual(
        await client.request({
          op: 'open',
          session: 'ui-session:test',
          document,
          viewport: [1280, 720],
        }),
        { session: 'ui-session:test', revision: 0 },
      );
      const results = await Promise.all([
        client.request(
          command('input', 0, {
            event: { type: 'pointer_down', point: [30, 30] },
          }),
        ),
        client.request(
          command('input', 0, {
            event: { type: 'pointer_up', point: [30, 30] },
          }),
        ),
      ]);
      assert.deepEqual(results, [
        {
          revision: 0,
          routed: { consumed: true, activated: null },
          focus: 'menu:start',
        },
        {
          revision: 0,
          routed: { consumed: true, activated: 'menu:start' },
          focus: 'menu:start',
        },
      ]);
      const rejected = client.request(command('snapshot', 99));
      const next = client.request<{ nodes: Array<{ text: string }> }>(
        command('snapshot'),
      );
      await assert.rejects(rejected, { code: 'NATIVE_UI_REVISION' });
      assert.equal((await next).nodes[0]?.text, '开始');
      await assert.rejects(
        client.requestPrepared(prepareNativeRequest({ op: 'close' })),
        { code: 'NATIVE_CLIENT_PROTOCOL' },
      );
      await assert.rejects(
        client.request({ padding: 'x'.repeat(4 * 1024 * 1024) }),
        { code: 'NATIVE_CLIENT_QUEUE_LIMIT' },
      );
      assert.deepEqual(await client.request(command('close')), {
        closed: true,
      });
      trials.push({ pid: client.pid, work: client.work });
    } finally {
      await client.dispose();
    }
    assert.deepEqual(client.residency, emptyResidency);
  }
  cases.push(
    'three-real-process-input-order-and-recovery',
    'prepared-protocol-isolation',
    'local-request-byte-budget',
    'real-dispose-residency',
  );
  const limited = createNativeUiClient({
    executable,
    projectRoot: process.cwd(),
    maxQueuedRequests: 1,
  });
  try {
    const first = limited.request({
      op: 'open',
      session: 'ui-session:test',
      document,
      viewport: [1280, 720],
    });
    await assert.rejects(limited.request(command('snapshot')), {
      code: 'NATIVE_CLIENT_QUEUE_LIMIT',
    });
    await first;
    const active = limited.request(command('snapshot'));
    const disposed = limited.dispose();
    await assert.rejects(active, { code: 'NATIVE_CLIENT_DISPOSED' });
    await disposed;
    assert.deepEqual(limited.residency, emptyResidency);
  } finally {
    await limited.dispose();
  }
  cases.push('queue-bound-and-inflight-disposal');

  // Deliberately silent transport isolates the timeout path from CPU timing.
  class SilentTransport extends EventEmitter {
    stdout = new EventEmitter();
    stderr = new EventEmitter();
    stdin = Object.assign(new EventEmitter(), {
      write: (_frame: string) => true,
    });
    kill() {
      setImmediate(() => this.emit('close', null, 'SIGTERM'));
      return true;
    }
  }
  const silent = createNativeUiClient({
    executable,
    projectRoot: process.cwd(),
    transport: new SilentTransport(),
    timeoutMs: 20,
  });
  const pending = [
    silent.request({ op: 'snapshot' }),
    silent.request({ op: 'snapshot' }),
  ];
  await Promise.all(
    pending.map((p) => assert.rejects(p, { code: 'NATIVE_CLIENT_TIMEOUT' })),
  );
  await silent.closed;
  assert.deepEqual(silent.residency, emptyResidency);
  cases.push('injected-timeout-rejects-all-pending-and-clears-residency');
  assert.deepEqual(hashes(), before);
} catch (error) {
  failure = error instanceof Error ? error.stack : String(error);
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: failure ? 'FAIL' : 'PASS',
      cases,
      trials,
      error: failure,
      before,
      after: hashes(),
      hostIntegration: 'NOT_IMPLEMENTED',
      qualification: 'NOT_RUN',
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ status: failure ? 'FAIL' : 'PASS', out, error: failure }),
);
if (failure) process.exitCode = 1;
