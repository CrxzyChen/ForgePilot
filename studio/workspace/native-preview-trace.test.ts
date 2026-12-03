import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { NativePreviewTrace, nativePreviewTrace, NATIVE_TRACE_BYTES } from './native-preview-trace.ts';

await test('ordinary preview has no trace; explicit capture preserves bytes and closes once', async () => {
  assert.equal(nativePreviewTrace(undefined, 'preview:test'), undefined);
  const directory = mkdtempSync(join(tmpdir(), 'preview-trace-'));
  try {
    const trace = nativePreviewTrace({ version: 'native-game-host-observation/1', frames: 1, directory }, 'preview:test')!;
    const bytes = Buffer.from('原生分段\n{"tick":12}\n');
    trace.write(bytes.subarray(0, 4)); trace.write(bytes.subarray(4));
    const done = trace.finish(); assert.equal(trace.finish(), done); await done;
    const path = join(directory, 'preview-test.stderr.log');
    assert.deepEqual(readFileSync(path), bytes);
    const meta = JSON.parse(readFileSync(path + '.meta', 'utf8'));
    assert.equal(meta.status, 'COMPLETE'); assert.equal(meta.droppedBytes, 0);
    assert.equal(meta.capturedBytes, bytes.length); assert.equal(meta.budgetBytes, NATIVE_TRACE_BYTES);
    trace.write(Buffer.from('late')); assert.deepEqual(readFileSync(path), bytes);
    assert.throws(() => nativePreviewTrace({ version: 'native-game-host-observation/1', frames: 1, directory }, 'preview:../escape'));
  } finally { rmSync(directory, { recursive: true }); }
});
await test('capture overflow is bounded and explicit while input keeps draining', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'preview-trace-cap-'));
  try {
    const path = join(directory, 'trace'), trace = new NativePreviewTrace(path, 5);
    trace.write(Buffer.from('abc')); trace.write(Buffer.from('defgh')); trace.write(Buffer.alloc(1000));
    await trace.finish(); assert.equal(readFileSync(path, 'utf8'), 'abcde');
    assert.deepEqual(JSON.parse(readFileSync(path + '.meta', 'utf8')), {
      version: 'native-preview-trace/1', status: 'TRUNCATED', receivedBytes: 1008,
      capturedBytes: 5, droppedBytes: 1003, budgetBytes: 5, error: null,
    });
  } finally { rmSync(directory, { recursive: true }); }
});
await test('invalid budgets, existing output and metadata failures remain explicit', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'preview-trace-fail-'));
  try {
    const path = join(directory, 'trace');
    for (const n of [0, -1, .1, NaN, NATIVE_TRACE_BYTES + 1]) assert.throws(() => new NativePreviewTrace(path, n));
    assert.deepEqual(readdirSync(directory), []);
    writeFileSync(path, 'original'); assert.throws(() => new NativePreviewTrace(path));
    assert.equal(readFileSync(path, 'utf8'), 'original');
    const next = path + '-next', trace = new NativePreviewTrace(next);
    writeFileSync(next + '.meta', 'original metadata');
    trace.write(Buffer.from('data')); await assert.rejects(trace.finish());
    assert.equal(readFileSync(next + '.meta', 'utf8'), 'original metadata');
  } finally { rmSync(directory, { recursive: true }); }
});
