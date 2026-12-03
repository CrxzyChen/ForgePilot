import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

// A short configuration check, never a performance run or automatic method approval.
assert.equal(
  process.argv.length,
  4,
  'Expected code-review directory and completed lifecycle directory',
);
const reviewDirectory = resolve(process.argv[2]);
const lifecycleDirectory = resolve(process.argv[3]);
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const review = read(join(reviewDirectory, 'review.json'));
assert.equal(review.status, 'CODE_REVIEWED_SELECTION_PENDING');
const lifecycle = read(join(lifecycleDirectory, 'result.json'));
assert.equal(
  lifecycle.lifecycleMemory,
  'PASS',
  'Finish lifecycle verification before selection smoke',
);
assert.equal(lifecycle.notRunTrials, 0);
assert.equal(lifecycle.hashesVerified, true);
assert.deepEqual(lifecycle.changed, []);
for (const [p, h] of Object.entries(lifecycle.hashes))
  assert.equal(hash(p), h, p);
const reviewedHashes = read(join(reviewDirectory, 'candidate-hashes.json'));
for (const [p, h] of Object.entries(reviewedHashes))
  assert.equal(hash(p), h, p);
const base = resolve('artifacts/r10-native-cpu-selection-v3');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const project = join(output, 'project');
const generated = createNativeAccessFixture(project).map((p) =>
  join(project, p),
);
const binary = resolve('target/release/game-runtime.exe');
const paths = [
  ...new Set([
    ...Object.keys(reviewedHashes),
    ...generated,
    binary,
    'scripts/check-r10-native-cpu-selection.mjs',
    join(reviewDirectory, 'review.json'),
    join(reviewDirectory, 'candidate-hashes.json'),
    join(lifecycleDirectory, 'result.json'),
  ]),
];
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const access = (ticks) => ({
  version: 'native-sdk-access-counters/1',
  read_field: 2048 * ticks,
  write_field: 256 * ticks,
  read_batch: 0,
  write_batch: 0,
  read_view: 0,
  view_read: 0,
  overflowed: false,
});
const spatial = {
  version: 'native-sdk-spatial-counters/1',
  query_spatial_snapshot: 0,
  overflowed: false,
};
function inspect(receipt, firstTick, ticks) {
  assert.equal(receipt.failure, null);
  assert.equal(receipt.component_observation, 'presentation-components/4');
  assert.equal(receipt.start_tick, firstTick);
  assert.equal(receipt.next_tick, firstTick + ticks);
  assert.equal(receipt.ticks.length, ticks);
  assert.deepEqual(receipt.sdk_access_work, access(ticks));
  assert.deepEqual(receipt.sdk_spatial_work, spatial);
  assert.equal(receipt.timing.records.length, ticks);
  receipt.timing.records.forEach((r, i) => {
    assert.equal(r.tick, firstTick + i);
    assert.equal(r.committed, true);
    assert(Number.isFinite(r.elapsed_ms) && r.elapsed_ms > 0);
  });
  return {
    session: receipt.session,
    revision: receipt.revision,
    sequence: receipt.sequence,
    startTick: receipt.start_tick,
    nextTick: receipt.next_tick,
    sdkAccess: receipt.sdk_access_work,
    sdkSpatial: receipt.sdk_spatial_work,
    timing: receipt.timing,
  };
}
const rows = [];
let reference, error;
try {
  for (let repetition = 0; repetition < 3; repetition++) {
    const session = await NativeSessionHost.open(project, binary, {
      observe: true,
      observeTiming: true,
      observeSdkAccess: true,
      observeSdkSpatial: true,
      componentObservation: 'presentation-components/4',
    });
    const pid = session.pid;
    try {
      const initial = inspect(
        await session.advance(Array.from({ length: 8 }, () => [])),
        0,
        8,
      );
      const checkpoint = await session.checkpoint();
      assert.equal(checkpoint.tick, 8);
      assert.equal(checkpoint.components.length, 512);
      for (const [key, component] of checkpoint.components) {
        const i = Number(key.object.split('-').at(-1));
        assert(Number.isInteger(i) && i >= 0 && i < 512);
        assert.equal(component.value.updates, i < 256 ? 8 : 0);
      }
      if (reference) assert.deepEqual(checkpoint, reference);
      else reference = checkpoint;
      const checkpointPath = join(output, `checkpoint-${repetition}.json`);
      writeFileSync(checkpointPath, JSON.stringify(checkpoint));
      await session.restore(checkpoint);
      assert.deepEqual(await session.checkpoint(), checkpoint);
      const resumed = inspect(await session.advance([[]]), 8, 1);
      assert.notEqual(resumed.session, initial.session);
      rows.push({
        repetition,
        pid,
        initial,
        resumed,
        checkpointPath,
        checkpointSha256: hash(checkpointPath),
      });
    } finally {
      await session.close();
    }
    assert.throws(
      () => process.kill(pid, 0),
      'Native child must exit after close',
    );
  }
  assert.equal(new Set(rows.map((r) => r.pid)).size, 3);
  for (const [p, h] of Object.entries(hashes)) assert.equal(hash(p), h, p);
} catch (cause) {
  error = cause.stack ?? String(cause);
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
}
const status = error ? 'FAIL' : 'SELECTION_PASS';
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status,
      error,
      qualification: 'NOT_RUN',
      rows,
      hashes,
      reviewDirectory,
      lifecycleDirectory,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output, error, rows: rows.length }));
if (error) process.exitCode = 1;
