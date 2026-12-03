import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { observeNativeProcess } from './r16-native-precommit-observer.mjs';
import { runEngineGate } from './evidence.ts';

function fixture(options = {}) {
  const calls: unknown[][] = [];
  const child = Object.assign(new EventEmitter(), { pid: 123, stdout: new EventEmitter(),
    stdin: { write(...args: unknown[]) { calls.push([this, ...args]); return false; } } });
  const report = observeNativeProcess(child, options) as {
    requests: Array<{ frame: string; clock: { unixBeforeNs: string; unixAfterNs: string } }>;
    replies: Array<{ frame: string }>; errors: string[]; closed: boolean; overflow: boolean;
  };
  return { child, calls, report };
}
await runEngineGate('R16', 'r16-game-ui-audio/1', 'native-precommit-observer', 'TEST_OBSERVER_TRANSPARENCY_NOT_ENDPOINT', [
  { id: 'original-write-receiver-arguments-callback-and-return', run() {
    const { child, calls, report } = fixture(); const callback = () => {};
    assert.equal(child.stdin.write('{"op":"advance"}\n', 'utf8', callback), false);
    assert.deepEqual(calls, [[child.stdin, '{"op":"advance"}\n', 'utf8', callback]]);
    assert.equal(report.requests[0].frame, '{"op":"advance"}\n');
    assert.equal(BigInt(report.requests[0].clock.unixAfterNs) - BigInt(report.requests[0].clock.unixBeforeNs), BigInt(1000000));
  } },
  { id: 'split-UTF8-FIFO-copy-before-product-buffer-transfer', run() {
    const { child, report } = fixture();
    const expected = '{"ok":true,"result":"帧"}\n{"ok":true,"result":2}\n';
    const bytes = Buffer.from(expected), split = bytes.indexOf(Buffer.from('帧')) + 1;
    child.stdout.on('data', (b: Buffer) => b.fill(0));
    child.stdout.emit('data', Buffer.from(bytes.subarray(0, split)));
    child.stdout.emit('data', Buffer.from(bytes.subarray(split)));
    child.emit('close', 0, null);
    assert.equal(report.replies.map((r: { frame: string }) => r.frame).join(''), expected);
    assert.equal(report.closed, true); assert.deepEqual(report.errors, []);
  } },
  { id: 'capacity-failure-does-not-alter-writes', run() {
    const { child, calls, report } = fixture({ maxRecords: 1 });
    child.stdin.write('{}\n'); child.stdin.write('{}\n');
    assert.equal(calls.length, 2); assert.equal(report.requests.length, 1);
    assert.equal(report.overflow, true); assert.deepEqual(report.errors, ['OBSERVER_CAPACITY']);
  } },
  { id: 'incomplete-or-unsupported-frames-are-explicit', run() {
    const a = fixture(); a.child.stdout.emit('data', Buffer.from('{')); a.child.emit('close', 0, null);
    assert.deepEqual(a.report.errors, ['INCOMPLETE_REPLY_FRAME']);
    const b = fixture(); b.child.stdin.write('bad'); assert.equal(b.calls.length, 1);
    assert.deepEqual(b.report.errors, ['UNEXPECTED_WRITE_FRAME']);
  } },
], [process.argv[1]!, 'scripts/engine/r16-native-precommit-observer.mjs', 'docs/testing/R16-STUDIO-AUDIO-PRECOMMIT-BOUND.json', 'scripts/engine/evidence.ts']);
