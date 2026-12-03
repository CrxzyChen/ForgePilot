import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { markAsUntransferable, MessageChannel } from 'node:worker_threads';
import { takeNativePipeChunk } from '../studio/runtime-host/native-pipe-chunk.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

const parent = resolve('artifacts/r10-native-pipe-transfer-v1');
mkdirSync(parent, { recursive: true });
const output = mkdtempSync(join(parent, 'run-'));
const root = join(output, 'project');
createNativeAccessFixture(root);
const executable = resolve('target/release/game-runtime.exe');
const paths = [
  'scripts/check-r10-native-pipe-transfer.ts',
  'scripts/r10/native-access-fixture.ts',
  'docs/testing/R10-NATIVE-PIPE-TRANSFER-v1.json',
  'studio/runtime-host/native-pipe-chunk.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'studio/runtime-host/native-worker-pool.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
  executable,
];
const hashes = () =>
  Object.fromEntries(
    paths.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const before = hashes();
const records: Record<string, unknown>[] = [];
async function channelCase(
  name: string,
  source: Buffer,
  expectDirect: boolean,
) {
  const expected = Buffer.from(source);
  const backing = source.buffer;
  const prepared = takeNativePipeChunk(source);
  const direct = prepared.buffer === backing;
  assert.equal(direct, expectDirect, name);
  assert.equal(prepared.byteOffset, 0, name);
  assert.equal(prepared.buffer.byteLength, expected.length, name);
  const { port1, port2 } = new MessageChannel();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const received = new Promise<Uint8Array>((resolve, reject) => {
      timer = setTimeout(
        () => reject(Error('Transfer delivery timeout')),
        3000,
      );
      port1.once('message', resolve);
      port1.once('messageerror', reject);
    });
    port2.postMessage(prepared, [prepared.buffer]);
    assert.equal(prepared.byteLength, 0);
    if (expectDirect) assert.equal(source.byteLength, 0);
    else assert.deepEqual(source, expected);
    const message = await received;
    assert.deepEqual(Buffer.from(message), expected);
    assert.equal(message.buffer.byteLength, expected.length);
    records.push({ name, direct, bytes: expected.length });
  } finally {
    clearTimeout(timer);
    port1.close();
    port2.close();
  }
}
try {
  const large = Buffer.alloc(65536);
  for (let i = 0; i < large.length; i++) large[i] = i % 251;
  await channelCase('owned pipe-size storage', large, true);
  await channelCase(
    'owned small storage',
    Buffer.allocUnsafeSlow(19).fill(7),
    true,
  );
  await channelCase('pooled storage', Buffer.from('pooled 中文 bytes'), false);
  const marked = Buffer.alloc(31, 9);
  markAsUntransferable(marked.buffer);
  await channelCase('marked storage', marked, false);
  const whole = Buffer.alloc(1024, 0xa5);
  await channelCase('partial view', whole.subarray(17, 41), false);
  assert(whole.every((v) => v === 0xa5));
  await channelCase(
    'shared storage',
    Buffer.from(new SharedArrayBuffer(23)).fill(3),
    false,
  );
  await channelCase(
    'resizable storage',
    Buffer.from(new ArrayBuffer(29, { maxByteLength: 58 })).fill(4),
    false,
  );
  const host = await NativeSessionHost.open(root, executable, {
    observe: true,
  });
  const pid = host.pid;
  let work: typeof host.transportWork;
  try {
    const first = await host.advance(Array.from({ length: 8 }, () => []));
    assert.equal(first.failure, null);
    assert.equal(first.ticks.length, 8);
    const saved = await host.checkpoint();
    const old = (await host.observe([])).session;
    await host.restore(saved);
    assert.notEqual((await host.observe([])).session, old);
    assert.deepEqual(await host.checkpoint(), saved);
    const second = await host.advance(Array.from({ length: 8 }, () => []));
    assert.equal(second.failure, null);
    assert.equal(second.ticks.length, 8);
    const final = (await host.checkpoint()) as {
      tick: number;
      components: Array<
        [unknown, { value: { updates: number; value: number } }]
      >;
    };
    assert.equal(final.tick, 16);
    for (const [, { value }] of final.components)
      assert.equal(value.updates, value.value < 256 ? 16 : 0);
    work = host.transportWork;
    records.push({ actualPipeWork: work });
    assert(
      work.pipeDirectBytes > 0,
      'Ordinary native pipe must exercise direct transfer',
    );
    assert.equal(
      work.pipeCopiedBytes,
      0,
      'Exclusive native pipe chunks need no extra copy',
    );
    assert.equal(work.pipeDirectBytes + work.pipeCopiedBytes, work.pipeBytes);
    host.transportWork.pipeBytes = 0;
    assert.equal(
      host.transportWork.pipeBytes,
      work.pipeBytes,
      'Counter snapshots are independent',
    );
  } finally {
    await host.close();
  }
  assert.deepEqual(host.residency, { worker: 0, native: 0, requests: 0 });
  assert.throws(() => process.kill(pid!, 0));
  await NativeSessionHost.shutdownIdleWorkers();
  assert.deepEqual(hashes(), before);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        records,
        work,
        hashes: before,
        hashesVerified: true,
        node: process.versions,
      },
      null,
      2,
    ),
  );
  console.log('PASS native pipe transfer:', output, JSON.stringify(work));
} catch (error) {
  await NativeSessionHost.shutdownIdleWorkers();
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        qualification: 'NOT_RUN',
        records,
        error: String(error),
        hashes: before,
      },
      null,
      2,
    ),
  );
  console.error(output);
  throw error;
}
