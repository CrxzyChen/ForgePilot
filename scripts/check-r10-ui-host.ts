import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter, getEventListeners } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { NativeUiHost } from '../studio/runtime-host/native-ui-host.ts';
const base = resolve('artifacts/r10-ui-host-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const executable = resolve('target/debug/ui-runtime.exe');
const files = [
  'scripts/check-r10-ui-host.ts',
  'docs/testing/R10-UI-HOST-v1.json',
  'docs/testing/R10-UI-HOST-CANCELLATION-v1.json',
  'docs/testing/R10-UI-RESIZE-PROJECTION-v1.json',
  'docs/testing/R10-UI-ATOMIC-STATE-BATCH-v1.json',
  'crates/ui/src/session/patch.rs',
  'crates/ui-host/src/bin/ui-runtime.rs',
  'studio/runtime-host/native-ui-host.ts',
  'studio/compiler/native-ui-source.ts',
  'studio/compiler/project-path.ts',
  'studio/contracts/native-ui-protocol.ts',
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
const trials: unknown[] = [];
const cases: string[] = [];
class PendingOpenTransport extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  frames: string[] = [];
  kills = 0;
  stdin = Object.assign(new EventEmitter(), {
    write: (frame: string) => {
      this.frames.push(frame);
      return true;
    },
  });
  kill() {
    this.kills++;
    return true;
  }
  acknowledge() {
    const request = JSON.parse(this.frames[0]!);
    this.stdout.emit(
      'data',
      Buffer.from(
        JSON.stringify({
          ok: true,
          value: {
            session: request.command.session,
            revision: 0,
          },
        }) + '\n',
      ),
    );
  }
}
let failure: string | undefined;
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
try {
  const batchHost = await NativeUiHost.open(
    { executable, projectRoot: process.cwd() },
    {
      ...document,
      nodes: [
        ...document.nodes,
        { ...document.nodes[0], id: 'menu:title', kind: 'label', text: '' },
      ],
    },
    [1280, 720],
  );
  try {
    const beforeBatch = await batchHost.snapshot();
    const revision = batchHost.work.revision;
    const patches = [
      { node: 'menu:start', fields: { text: '新按钮' } },
      { node: 'menu:title', fields: { text: '新标题' } },
    ];
    const pending = batchHost.patchBatchProjection(patches);
    patches[0].fields.text = 'late mutation';
    const batch = await pending;
    assert.equal(batch.revision, revision + 1);
    assert.equal(batch.visited, 2);
    assert.equal(batch.nodes.length, 2);
    assert.deepEqual(
      batch.nodes.map((n) => (n as { text: string }).text),
      ['新按钮', '新标题'],
    );
    const stable = await batchHost.snapshot();
    await assert.rejects(
      batchHost.patchBatchProjection([
        { node: 'menu:start', fields: { text: 'bad partial' } },
        { node: 'missing', fields: { text: 'invalid' } },
      ]),
    );
    assert.deepEqual(await batchHost.snapshot(), stable);
    await assert.rejects(
      batchHost.patchBatchProjection([
        { node: 'menu:start', fields: {} },
        { node: 'menu:start', fields: {} },
      ]),
    );
    await assert.rejects(
      batchHost.patchBatchProjection(
        Array.from({ length: 257 }, () => ({ node: 'menu:start', fields: {} })),
      ),
    );
    const noop = await batchHost.patchBatchProjection([
      { node: 'menu:start', fields: { text: '新按钮' } },
      { node: 'menu:title', fields: { text: '新标题' } },
    ]);
    assert.equal(noop.revision, revision + 1);
    assert.equal(noop.visited, 0);
    assert.equal(noop.nodes.length, 0);
    trials.push({ batch, initial: beforeBatch, stable, work: batchHost.work });
    cases.push(
      'real-pipe-atomic-batch-one-revision-local-projection-and-rejection',
    );
  } finally {
    await batchHost.dispose();
  }
  const canceled = new AbortController();
  canceled.abort();
  const untouched = new PendingOpenTransport();
  await assert.rejects(
    NativeUiHost.open(
      {
        executable,
        projectRoot: process.cwd(),
        transport: untouched,
        signal: canceled.signal,
      },
      document,
      [1280, 720],
    ),
    { code: 'NATIVE_UI_HOST_ABORTED' },
  );
  assert.equal(untouched.frames.length, 0);
  assert.equal(untouched.kills, 0);
  cases.push('pre-aborted-no-transport');
  for (const acknowledgeFirst of [false, true]) {
    const controller = new AbortController();
    const transport = new PendingOpenTransport();
    let settled = false;
    const opening = NativeUiHost.open(
      {
        executable,
        projectRoot: process.cwd(),
        transport,
        signal: controller.signal,
      },
      document,
      [1280, 720],
    );
    const rejected = assert
      .rejects(opening, { code: 'NATIVE_UI_HOST_ABORTED' })
      .then(() => {
        settled = true;
      });
    assert.equal(transport.frames.length, 1);
    if (acknowledgeFirst) transport.acknowledge();
    controller.abort();
    if (!acknowledgeFirst) transport.acknowledge();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(settled, false, 'open must wait for actual transport closure');
    assert.equal(transport.kills, 1);
    transport.emit('close', null, 'SIGTERM');
    await rejected;
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  }
  cases.push('pending-open-and-resolved-reply-cancellation');
  const failedController = new AbortController();
  const failedTransport = new PendingOpenTransport();
  const failedOpen = NativeUiHost.open(
    {
      executable,
      projectRoot: process.cwd(),
      transport: failedTransport,
      signal: failedController.signal,
    },
    document,
    [1280, 720],
  );
  const failedCheck = assert.rejects(failedOpen, {
    code: 'NATIVE_CLIENT_EXIT',
  });
  failedTransport.emit('close', 1, null);
  await failedCheck;
  assert.equal(getEventListeners(failedController.signal, 'abort').length, 0);
  cases.push('failed-open-listener-cleanup');
  for (let i = 0; i < 3; i++) {
    const controller = new AbortController();
    const host = await NativeUiHost.open(
      { executable, projectRoot: process.cwd(), signal: controller.signal },
      document,
      [1280, 720],
    );
    try {
      const point: [number, number] = [30, 30];
      const operations = [
        host.patch('menu:start', { text: '继续' }),
        host.input({ type: 'pointer_down', point }),
        host.input({ type: 'pointer_up', point: [30, 30] }),
        host.observe(['menu:start']),
        host.resize([1920, 1080]),
        host.snapshot(),
      ];
      point[0] = -999;
      point[1] = -999;
      const results = await Promise.all(operations);
      assert.deepEqual(results[0], {
        revision: 1,
        changed: ['menu:start'],
        visited: 1,
      });
      assert.deepEqual(results[1], {
        routed: { consumed: true, activated: null },
        focus: 'menu:start',
      });
      assert.deepEqual(results[2], {
        routed: { consumed: true, activated: 'menu:start' },
        focus: 'menu:start',
      });
      assert.equal((results[3] as { revision: number }).revision, 1);
      const last = results[5] as {
        revision: number;
        nodes: Array<{ text: string; bounds: { width: number } }>;
      };
      assert.equal(last.revision, 2);
      assert.equal(last.nodes[0]?.text, '继续');
      assert.equal(last.nodes[0]?.bounds.width, 1880);
      const bad = host.patch('missing', { visible: false });
      const valid = host.patch('menu:start', { text: '完成' });
      await assert.rejects(bad, { code: 'NATIVE_UI_PATCH' });
      assert.equal((await valid).revision, 3);
      assert.equal(
        (await host.patch('menu:start', { text: '完成' })).revision,
        3,
      );
      const projected = host.resizeSnapshot([640, 360]);
      const outside = host.input({ type: 'pointer_down', point: [900, 500] });
      const frame = await projected;
      assert.equal(frame.changed, true);
      assert.equal(frame.revision, 4);
      if (!frame.changed) throw Error('Expected changed layout');
      assert.equal(
        (frame.nodes[0] as { bounds: { width: number } }).bounds.width,
        600,
      );
      assert.equal((await outside).routed.consumed, false);
      await host.input({ type: 'pointer_up', point: [900, 500] });
      const requests = host.work.dispatchedRequests;
      assert.deepEqual(await host.resizeSnapshot([640, 360]), {
        changed: false,
        revision: 4,
      });
      assert.equal(host.work.dispatchedRequests - requests, 1);
      trials.push({ pid: host.pid, work: host.work, results });
      const pending = [
        host.snapshot(),
        host.observe(['menu:start']),
        host.resize([1280, 720]),
      ];
      controller.abort();
      const disposed = host.dispose();
      const settled = await Promise.allSettled(pending);
      assert(settled.every((s) => s.status === 'rejected'));
      await disposed;
      assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
      assert.deepEqual(host.residency, {
        childProcesses: 0,
        activeRequests: 0,
        queuedRequests: 0,
        queuedBytes: 0,
        responseBufferBytes: 0,
        timeoutHandles: 0,
        hostPending: 0,
      });
      await assert.rejects(host.snapshot(), { code: 'NATIVE_UI_HOST_CLOSED' });
    } finally {
      await host.dispose();
    }
  }
  cases.push(
    'three-real-process-ordered-revisions',
    'captured-input-ownership',
    'native-rejection-keeps-later-work',
    'pending-dispose-and-zero-residency',
    'ready-abort-real-process-three-trials',
    'atomic-resize-projection-and-noop-no-snapshot',
  );
  const limitedController = new AbortController();
  const limited = await NativeUiHost.open(
    {
      executable,
      projectRoot: process.cwd(),
      capacity: 1,
      signal: limitedController.signal,
    },
    document,
    [1280, 720],
  );
  try {
    const accepted = limited.patch('menu:start', { text: 'bounded' });
    await assert.rejects(limited.snapshot(), {
      code: 'NATIVE_UI_HOST_QUEUE_LIMIT',
    });
    await accepted;
    assert.equal(limited.work.revision, 1);
    await assert.rejects(limited.observe(Array(257).fill('menu:start')), {
      code: 'NATIVE_UI_HOST_SELECTION',
    });
    assert.equal(limited.residency.hostPending, 0);
  } finally {
    await limited.dispose();
  }
  assert.equal(getEventListeners(limitedController.signal, 'abort').length, 0);
  cases.push('bounded-host-admission');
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
      workbenchIntegration: false,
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
