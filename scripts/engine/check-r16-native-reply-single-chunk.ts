import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'esbuild';
import { NativeRuntimeClient, type NativeClientOptions } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const contract = 'docs/testing/R16-NATIVE-REPLY-SINGLE-CHUNK.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
const baseline = process.argv.includes('--baseline');
assert.equal(hashFile(spec.snapshot), spec.sha256);
if (baseline) assert.equal(hashFile(spec.source), spec.sha256);
const out = mkdtempSync(resolve('artifacts/engine-functional/r16-native-reply-single-chunk/check-'));
const dependencies = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true });
const artifacts: string[] = [];
class Transport extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  stdin = Object.assign(new EventEmitter(), { write: (_frame: string) => true });
  kill() { queueMicrotask(() => this.emit('close', 0, null)); return true; }
}
function fixture(protocol: NativeClientOptions['protocol'] = 'native-session/6') {
  const transport = new Transport();
  return { transport, client: new NativeRuntimeClient({ executable: 'unused', projectRoot: '.', transport, protocol }) };
}
const wire = '{"ok":true,"result":{"negative":-0,"text":"中文😀","list":[-0,null],"__proto__":{"safe":true}}}\n';
await runEngineGate('R16', spec.identity, 'native-reply-single-chunk' + (baseline ? '-baseline' : ''), 'TRANSPORT_COPY_WORK_NOT_RSS', [
  { id: 'single-chunk-removes-buffer-copy-without-retaining-transport-storage', async run() {
    const { transport, client } = fixture();
    const bytes = Buffer.from(JSON.stringify({ ok: true, result: { text: '中文😀'.repeat(1000) } }) + '\n');
    const expected = JSON.parse(bytes.toString('utf8')).result;
    // oxlint-disable-next-line typescript/unbound-method -- Buffer.concat is a static function without a receiver.
    const original = Buffer.concat;
    let calls = 0, copiedBytes = 0;
    Buffer.concat = function (list, totalLength) {
      calls++; copiedBytes += totalLength ?? list.reduce((sum, part) => sum + part.length, 0);
      return original(list, totalLength);
    };
    try {
      for (let i = 0; i < 100; i++) {
        const input = Buffer.from(bytes), pending = client.request({}, true);
        transport.stdout.emit('data', input);
        input.fill(0);
        const value = await pending;
        assert.deepEqual(value, expected);
        assert.equal(client.takeReplyFrame(value), bytes.toString('utf8'));
        assert.equal(client.takeReplyFrame(value), undefined);
      }
    } finally { Buffer.concat = original; await client.dispose(); }
    const path = join(out, 'single-chunk-work.json');
    const detail = { calls, copiedBytes, replies: 100, frameBytes: bytes.length, work: client.work, residency: client.residency };
    writeFileSync(path, JSON.stringify(detail, null, 2)); artifacts.push(path);
    assert.equal(calls, 0, 'Complete replies still copy the response Buffer');
    assert.equal(copiedBytes, 0);
    return detail;
  } },
  { id: 'every-byte-split-preserves-utf8-capture-and-multipart-work', async run() {
    const { transport, client } = fixture();
    const bytes = Buffer.from(wire), expected = JSON.parse(wire);
    // oxlint-disable-next-line typescript/unbound-method -- Buffer.concat is a static function without a receiver.
    const original = Buffer.concat;
    let calls = 0, copiedBytes = 0;
    Buffer.concat = function (list, totalLength) {
      calls++; copiedBytes += totalLength ?? list.reduce((sum, part) => sum + part.length, 0);
      return original(list, totalLength);
    };
    try {
      for (let split = 1; split < bytes.length; split++) {
        const input = Buffer.from(bytes), pending = client.request({}, true);
        transport.stdout.emit('data', input.subarray(0, split));
        assert.equal(client.residency.responseBufferBytes, split);
        transport.stdout.emit('data', input.subarray(split));
        input.fill(0);
        const value = await pending;
        assert.deepEqual(value, expected.result);
        assert.equal(client.takeReplyFrame(value), wire);
        assert.equal(client.residency.responseBufferBytes, 0);
      }
    } finally { Buffer.concat = original; await client.dispose(); }
    assert.equal(calls, bytes.length - 1);
    assert.equal(copiedBytes, bytes.length * (bytes.length - 1));
    return { splitPositions: bytes.length - 1, calls, copiedBytes };
  } },
  { id: 'single-and-fragmented-invalid-utf8-and-all-protocol-envelopes', async run() {
    const malformed = Buffer.concat([Buffer.from('{"ok":true,"result":{"text":"'), Buffer.from([0xc0, 0xaf, 0xed, 0xa0, 0x80, 0xf0, 0x9f]), Buffer.from('"}}\n')]);
    let comparisons = 0;
    for (const protocol of ['native-session/6', 'native-ui-session/1', 'native-ui-session/2'] as const) {
      const { transport, client } = fixture(protocol);
      const bytes = protocol === 'native-session/6' ? malformed : Buffer.from(malformed.toString('utf8').replace('"result"', '"value"'));
      const expected = JSON.parse(bytes.toString('utf8'));
      try {
        for (const split of [0, ...Array.from({ length: bytes.length - 1 }, (_, i) => i + 1)]) {
          const input = Buffer.from(bytes), pending = client.request({});
          if (split) transport.stdout.emit('data', input.subarray(0, split));
          transport.stdout.emit('data', input.subarray(split)); input.fill(0);
          assert.deepEqual(await pending, protocol === 'native-session/6' ? expected.result : expected.value);
          comparisons++;
        }
      } finally { await client.dispose(); }
    }
    return { comparisons, protocols: 3 };
  } },
  { id: 'frame-and-decoder-results-remain-independent-and-errors-terminal', async run() {
    const { transport, client } = fixture();
    try {
      const input = Buffer.from(wire), frame = client.requestFrame({});
      transport.stdout.emit('data', input); input.fill(0);
      assert.equal(await frame, wire);
      const decoded = client.requestDecoded({}, (value) => value);
      const copy = Buffer.from(wire); transport.stdout.emit('data', copy); copy.fill(0);
      assert.deepEqual(await decoded, JSON.parse(wire).result);
      const next = client.request({}), rejection = assert.rejects(next, { code: 'NATIVE_CLIENT_RESPONSE' });
      transport.stdout.emit('data', Buffer.from('bad-json\n'));
      await rejection;
      await assert.rejects(client.request({}), { code: 'NATIVE_CLIENT_RESPONSE' });
    } finally { await client.dispose(); }
    return { frameOnly: true, decoder: true, bufferReuse: true, malformedTerminal: true };
  } },
], [contract, spec.snapshot, ...Object.keys(dependencies.metafile!.inputs), process.execPath], () => artifacts);
