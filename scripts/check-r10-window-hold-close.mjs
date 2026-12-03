import './check-r10-window-hold-input.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';

const root = resolve(process.argv[2]);
const readRows = (name) => readFileSync(join(root, name), 'utf8').split(/\r?\n/)
  .filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
const trace = readRows('stderr.txt').filter((r) => r.kind === 'native-window-input-trace/1');
const started = trace.find((r) => r.stage === 'hold-started');
const ended = trace.find((r) => r.stage === 'hold-finished');
const close = trace.find((r) => r.stage === 'close-received');
assert(close.atMicros > started.atMicros && close.atMicros < ended.atMicros);
assert(!trace.some((r) => r.stage === 'key-received' && r.details.physicalKey === 'F8'));
const receipts = readRows('stdout.txt').filter((r) => r.kind === 'ai-game-player/native-close-probe');
assert.equal(receipts.length, 1);
const receipt = receipts[0];
assert.equal(receipt.ok, true);
assert.equal(receipt.close.ok, true);
assert.equal(receipt.close.status, 'completed');
assert.equal(receipt.close.inFlight, true);
assert.equal(receipt.close.tick, 119);
for (const key of ['acknowledgedMs', 'workerCompletedMs', 'completedMs']) {
  assert(Number.isFinite(receipt.close[key]) && receipt.close[key] >= 0, key);
}
assert(receipt.close.completedMs >= receipt.close.workerCompletedMs);
assert(receipt.close.completedMs <= 1000, 'Owned window teardown exceeds frozen diagnostic bound');
const result = {status: 'HOLD_WINDOW_CLOSE_CORRECTNESS_PASS', qualification: 'NOT_RUN',
  scope: 'Actual OS close during hold with pending-input conservation and <=1000ms request-to-owned-teardown diagnostic bound; not injection latency or Release qualification.',
  closeOffsetMicros: close.atMicros - started.atMicros,
  receipt: receipt.close,
  inputResultSha256: createHash('sha256').update(readFileSync(join(root, 'hold-result.json'))).digest('hex')};
writeFileSync(join(root, 'close-result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
