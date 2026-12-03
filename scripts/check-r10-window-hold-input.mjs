import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2]);
const read = (name) => JSON.parse(readFileSync(join(root, name), 'utf8'));
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
for (const name of ['source-hashes.json', 'case-hashes.json']) {
  for (const [path, expected] of Object.entries(read(name))) assert.equal(hash(path), expected, path);
}
assert.equal(read('exit.json').code, 0);
const rows = readFileSync(join(root, 'stderr.txt'), 'utf8').split(/\r?\n/)
  .filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
const trace = rows.filter((r) => r.kind === 'native-window-input-trace/1').sort((a, b) => a.sequence - b.sequence);
assert(trace.length > 0 && trace.length <= 16384);
trace.forEach((r, i) => {
  assert.equal(r.sequence, i);
  assert.notEqual(r.stage, 'trace-truncated');
  assert(Number.isSafeInteger(r.atMicros) && r.atMicros >= 0);
  if (i) assert(r.atMicros >= trace[i - 1].atMicros);
});
const one = (stage) => {
  const selected = trace.filter((r) => r.stage === stage);
  assert.equal(selected.length, 1, stage);
  return selected[0];
};
assert.equal(trace[0].stage, 'configured');
assert.equal(trace[0].details.hold, true);
assert.equal(trace[0].details.paused, true);
const start = one('hold-started');
const end = one('hold-finished');
assert.equal(start.tick, 120);
assert.equal(end.tick, 120);
assert.equal(end.details.cancelled, true);
const keys = trace.filter((r) => r.stage === 'key-received' && r.details.physicalKey === 'KeyD');
assert.deepEqual(keys.map((r) => r.details.pressed), [true, false]);
const inputs = trace.filter((r) => r.stage === 'input-decision');
assert.deepEqual(inputs.map((r) => [r.details.action, r.details.value, r.details.accepted, r.details.receipt.sequence]),
  [['input:move', 1, true, 1], ['input:move', 0, true, 2]]);
for (const r of [...keys, ...inputs]) assert(r.atMicros > start.atMicros && r.atMicros < end.atMicros, 'input must overlap hold');
keys.forEach((r, i) => assert(r.atMicros <= inputs[i].atMicros));
const cancelled = one('cancel-completed');
assert.equal(cancelled.details.cancel.status, 'completed');
assert.equal(cancelled.details.cancel.inFlight, true);
assert.equal(cancelled.tick, 119);
const debug = rows.filter((r) => r.kind === 'native-debug-observation/1' && r.reason === 'cancel-completed');
assert.equal(debug.length, 1);
const final = debug[0];
assert.equal(final.pendingInputs, 2);
assert.equal(final.tick, 119);
for (const [key, value] of Object.entries({accepted: 2, submitted: 0, applied: 0, cancelled: 0, rejected: 0, truncatedEvents: 0})) {
  assert.equal(final.inputAudit[key], value, key);
}
assert.deepEqual(final.inputAudit.events.filter((r) => r.stage === 'accepted').map((r) => [r.sequence, r.value]), [[1, 1], [2, 0]]);
assert.deepEqual(final.presentation.payload.drawables.find((r) => r.objectId === 'fixture:object-0').transform2d.position, [0, 0]);
assert.equal(one('close-received').tick, 119);
const closed = one('window-loop-ended');
assert.equal(trace.at(-1), closed);
assert.equal(closed.details.failure, null);
assert.equal(closed.details.close.ok, true);
assert.equal(closed.details.close.status, 'completed');
const result = {status: 'HOLD_WINDOW_CORRECTNESS_PASS', qualification: 'NOT_RUN',
  scope: 'Actual Windows-key receipt during worker hold, pending-input conservation, in-flight cancellation and normal close only; not frozen 10/20/30/40ms sequence or latency qualification.',
  rows: trace.length, finalTick: final.tick, pendingInputs: final.pendingInputs,
  inputOffsetsMicros: inputs.map((r) => r.atMicros - start.atMicros),
  holdElapsedMs: end.details.elapsedMs, sourceHashesVerified: true,
  evidenceHashes: Object.fromEntries(['source-hashes.json', 'case-hashes.json', 'stderr.txt', 'stdout.txt', 'exit.json'].map((name) => [name, hash(join(root, name))]))};
writeFileSync(join(root, 'hold-result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
