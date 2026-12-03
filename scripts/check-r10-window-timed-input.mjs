import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2]);
const read = (name) => JSON.parse(readFileSync(join(root, name), 'utf8'));
const hash = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const ns = (value) => {
  assert.equal(typeof value, 'string');
  assert(/^\d+$/u.test(value));
  return BigInt(value);
};
const ms = (value) => Number(value) / 1e6;
const bracket = (row) => {
  const before = ns(row.unixBeforeNs),
    after = ns(row.unixAfterNs);
  assert(
    after >= before && after - before <= 1_000_000n,
    'Clock bracket invalid or over 1ms',
  );
  return { before, after, midpoint: before + (after - before) / 2n };
};
const callInterval = (row) => {
  const before = bracket(row.beforeClock).before;
  const after = bracket(row.afterClock).after;
  assert(after >= before, 'Injection call clock moved backwards');
  return { before, after };
};
let result;
try {
  const mode = read('timed-case.json').mode;
  assert(['cancel', 'close'].includes(mode));
  assert.equal(read('exit.json').code, 0);
  assert.equal(read('injector-exit.json').code, 0);
  const sources = {
    ...read('source-hashes.json'),
    ...read('timed-case-hashes.json'),
  };
  for (const [path, expected] of Object.entries(sources))
    assert.equal(hash(path), expected, path);
  const all = readFileSync(join(root, 'stderr.txt'), 'utf8')
    .split(/\r?\n/u)
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line));
  const trace = all
    .filter((row) => row.kind === 'native-window-input-trace/1')
    .sort((a, b) => a.sequence - b.sequence);
  assert(trace.length > 0 && trace.length < 16384);
  const offsets = trace.map((row, i) => {
    assert.equal(row.sequence, i);
    assert.notEqual(row.stage, 'trace-truncated');
    assert(Number.isSafeInteger(row.atMicros) && row.atMicros >= 0);
    if (i) assert(row.atMicros >= trace[i - 1].atMicros);
    assert.equal(row.clockBridge.version, 'host-utc-bracket/1');
    return bracket(row.clockBridge).midpoint - BigInt(row.atMicros) * 1000n;
  });
  const sorted = [...offsets].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  assert(
    sorted.at(-1) - sorted[0] <= 1_000_000n,
    'UTC/Player monotonic clock discontinuity',
  );
  const select = (stage) => trace.filter((row) => row.stage === stage);
  const one = (stage) => {
    const rows = select(stage);
    assert.equal(rows.length, 1, stage);
    return rows[0];
  };
  assert.equal(trace[0].stage, 'configured');
  assert.equal(trace[0].details.hold, true);
  const hold = one('hold-started'),
    end = one('hold-finished');
  assert.equal(hold.tick, 120);
  assert.equal(end.tick, 120);
  assert.equal(end.details.cancelled, true);
  const holdClock = bracket(hold.clockBridge);
  const external = readFileSync(join(root, 'injection.jsonl'), 'utf8')
    .trim()
    .split(/\r?\n/u)
    .map((line) => JSON.parse(line));
  assert(
    external.every((row) =>
      ['windows-send-input/1', 'clock-anchor/1', 'modifier-release/1'].includes(
        row.kind,
      ),
    ),
    'Observer/watchdog failure',
  );
  const injections = external.filter(
    (row) => row.kind === 'windows-send-input/1',
  );
  const anchors = external.filter((row) => row.kind === 'clock-anchor/1');
  assert.equal(anchors.length, 1);
  const anchor = anchors[0],
    anchorClock = bracket(anchor),
    frequency = ns(anchor.frequency);
  assert(frequency > 0n);
  assert.equal(ns(anchor.holdUnixNs), holdClock.midpoint);
  const process = read('process.json');
  const externalResiduals = [];
  for (const row of injections) {
    assert.equal(row.sent, 1);
    assert.equal(row.error, 0);
    assert.equal(row.pid, process.pid);
    const clock = callInterval(row),
      before = ns(row.qpcBefore),
      after = ns(row.qpcAfter);
    assert(after >= before);
    assert.equal(clock.before, ns(row.unixBeforeNs));
    assert.equal(clock.after, ns(row.unixAfterNs));
    for (const [utc, qpc] of [
      [bracket(row.beforeClock).midpoint, before],
      [bracket(row.afterClock).midpoint, after],
    ]) {
      externalResiduals.push(
        ms(utc - anchorClock.midpoint) -
          (Number(qpc - ns(anchor.qpc)) * 1000) / Number(frequency),
      );
    }
  }
  assert(
    Math.max(...externalResiduals) - Math.min(...externalResiduals) <= 1,
    'UTC/injector QPC discontinuity',
  );
  const operations = ['press', 'release', 'pause', mode];
  const scheduled = operations.map((operation) => {
    const rows = injections.filter((r) => r.operation === operation);
    assert.equal(rows.length, 1, operation);
    return rows[0];
  });
  const schedule = scheduled.map((row, i) => {
    const clock = bracket(row.beforeClock);
    const actualMs = ms(clock.midpoint - holdClock.midpoint),
      expectedMs = (i + 1) * 10;
    const deviationMs = actualMs - expectedMs;
    assert(
      Math.abs(deviationMs) <= 1,
      `${row.operation} schedule deviation ${deviationMs}ms`,
    );
    const qpcLatenessMs =
      (Number(ns(row.qpcBefore) - ns(row.deadlineQpc)) * 1000) /
      Number(frequency);
    assert(
      qpcLatenessMs >= 0 && qpcLatenessMs <= 1,
      'Injection missed its QPC deadline',
    );
    return {
      operation: row.operation,
      expectedMs,
      actualMs,
      deviationMs,
      qpcLatenessMs,
    };
  });
  const keys = select('key-received').filter(
    (r) => r.details.physicalKey === 'KeyD',
  );
  assert.deepEqual(
    keys.map((r) => r.details.pressed),
    [true, false],
  );
  const decisions = select('input-decision');
  assert.deepEqual(
    decisions.map((r) => [
      r.details.value,
      r.details.accepted,
      r.details.receipt.sequence,
    ]),
    [
      [1, true, 1],
      [0, true, 2],
    ],
  );
  const inputLatency = decisions.map((row, i) => {
    assert(row.atMicros > hold.atMicros && row.atMicros < end.atMicros);
    assert(
      keys[i].atMicros >= hold.atMicros && keys[i].atMicros <= row.atMicros,
    );
    const injected = callInterval(scheduled[i]),
      received = bracket(keys[i].clockBridge),
      accepted = bracket(row.clockBridge);
    assert(received.after >= injected.before, 'Reception precedes injection');
    const receivedUpperMs = ms(received.after - injected.before),
      acceptedUpperMs = ms(accepted.after - injected.before);
    assert(receivedUpperMs <= 100 && acceptedUpperMs <= 100);
    return { sequence: i + 1, receivedUpperMs, acceptedUpperMs };
  });
  const pauses = select('control').filter(
    (r) =>
      r.details.control.operation === 'toggle_pause' &&
      r.details.paused === true,
  );
  assert.equal(pauses.length, 1);
  const pause = pauses[0];
  assert(
    pause.atMicros >= decisions[1].atMicros && pause.atMicros < end.atMicros,
  );
  assert.equal(pause.details.control.accepted, true);
  const pauseUpperMs = ms(
    bracket(pause.clockBridge).after - callInterval(scheduled[2]).before,
  );
  assert(pauseUpperMs <= 100 && pauseUpperMs >= 0);
  let controlUpperMs;
  if (mode === 'cancel') {
    const request = one('cancel-request');
    controlUpperMs = ms(
      bracket(request.clockBridge).after - callInterval(scheduled[3]).before,
    );
    assert(controlUpperMs >= 0 && controlUpperMs <= 100);
    const completed = one('cancel-completed');
    assert.equal(completed.tick, 119);
    assert.equal(completed.details.cancel.status, 'completed');
  }
  const closed = one('window-loop-ended');
  const ownedClose = one('owned-close-completed');
  assert.equal(trace.at(-1), ownedClose);
  assert.equal(closed.tick, 119);
  assert.equal(closed.details.failure, null);
  assert.equal(closed.details.close.ok, true);
  assert.equal(closed.details.close.status, 'completed');
  if (mode === 'close') {
    assert.equal(select('cancel-request').length, 0);
    controlUpperMs = ms(
      bracket(ownedClose.clockBridge).after - callInterval(scheduled[3]).before,
    );
    assert(controlUpperMs >= 0 && controlUpperMs <= 1000);
  }
  const final = all
    .filter(
      (r) =>
        r.kind === 'native-debug-observation/1' && r.reason === 'window-closed',
    )
    .at(-1);
  assert(final, 'Missing final input audit');
  assert.equal(final.tick, 119);
  assert.equal(final.pendingInputs, 2);
  for (const [key, value] of Object.entries({
    accepted: 2,
    submitted: 0,
    applied: 0,
    cancelled: 0,
    rejected: 0,
    truncatedEvents: 0,
  }))
    assert.equal(final.inputAudit[key], value, key);
  assert.deepEqual(
    final.presentation.payload.drawables.find(
      (r) => r.objectId === 'fixture:object-0',
    ).transform2d.position,
    [0, 0],
  );
  result = {
    status: 'TIMED_OS_INPUT_PASS',
    qualification: 'NOT_RUN',
    visibility: 'NOT_MEASURED',
    mode,
    rows: trace.length,
    sourceInputs: Object.keys(sources).length,
    clockResidualRangeMs: ms(sorted.at(-1) - sorted[0]),
    externalResidualRangeMs:
      Math.max(...externalResiduals) - Math.min(...externalResiduals),
    schedule,
    inputLatency,
    pauseUpperMs,
    controlUpperMs,
    finalTick: 119,
    pendingInputs: 2,
  };
} catch (error) {
  result = {
    status: 'FAIL',
    qualification: 'NOT_RUN',
    error: error.stack ?? String(error),
  };
  process.exitCode = 1;
}
const evidenceNames = [
  'stderr.txt',
  'stdout.txt',
  'injection.jsonl',
  'exit.json',
  'process.json',
  'injector-exit.json',
  'source-hashes.json',
  'timed-case-hashes.json',
  'timed-case.json',
];
result.missingEvidence = evidenceNames.filter(
  (name) => !existsSync(join(root, name)),
);
result.evidenceHashes = Object.fromEntries(
  evidenceNames
    .filter((name) => existsSync(join(root, name)))
    .map((name) => [name, hash(join(root, name))]),
);
result.verifierSha256 = hash('scripts/check-r10-window-timed-input.mjs');
writeFileSync(
  join(root, 'timed-result.json'),
  JSON.stringify(result, null, 2) + '\n',
);
console.log(JSON.stringify(result, null, 2));
