import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Audit completed v7-v10 evidence without starting a runtime or changing raw reports.
const directory = resolve(process.argv[2] ?? '');
assert(
  process.argv[2],
  'Usage: node scripts/verify-r10-native-lifecycle.mjs <run-directory> [new-summary.json]',
);
const hash = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length / 2) - 1];
const mib = 1024 * 1024;
const resultPath = join(directory, 'result.json');
const report = read(resultPath);
const hashes = read(join(directory, 'source-hashes.json'));
assert.equal(
  report.lifecycleMemory,
  'PASS',
  'Measurement must have completed successfully',
);
assert.equal(report.qualification, 'NOT_RUN');
assert.equal(report.notRunTrials, 0);
assert.equal(report.hashesVerified, true);
assert.deepEqual(report.changed, []);
assert.deepEqual(report.hashes, hashes);
for (const input of [
  'scripts/check-r10-native-idle-memory.ts',
  'scripts/r10/read-process-memory.ps1',
  'scripts/r10/native-access-fixture.ts',
  'docs/testing/R10-REFERENCE-PROFILE-v1.json',
])
  assert.equal(
    hashes[resolve(input)],
    hash(input),
    `Required evidence input: ${input}`,
  );
const revision = report.fixtureRevision ?? 'native-lifecycle/7';
assert(
  [
    'native-lifecycle/7',
    'native-lifecycle/8',
    'native-lifecycle/9',
    'native-lifecycle/10',
  ].includes(revision),
);
const contractPath = resolve(
  `docs/testing/R10-NATIVE-LIFECYCLE-v${revision.split('/')[1]}.json`,
);
assert.equal(
  hashes[contractPath],
  hash(contractPath),
  'Frozen lifecycle contract must be bound',
);
assert.equal(
  hashes[resolve('target/release/game-runtime.exe')],
  hash('target/release/game-runtime.exe'),
);
for (const [path, expected] of Object.entries(hashes))
  assert.equal(hash(path), expected, `Changed input: ${path}`);
const contract = read(contractPath);
if (revision === 'native-lifecycle/10') {
  for (const path of [
    'target/debug/studio-compute-guard.exe',
    'crates/compute-guard/Cargo.toml',
    'crates/compute-guard/src/main.rs',
  ])
    assert.equal(hashes[resolve(path)], hash(path), `Guard input: ${path}`);
}
assert.equal(contract.fixtureRevision, revision);
assert.equal(report.runs.length, contract.fixture.repetitions);
const trials = report.runs.map((run, trial) => {
  assert.deepEqual(
    run,
    read(join(directory, `trial-${trial}.json`)),
    'Embedded and raw trial disagree',
  );
  assert.equal(run.status, 'PASS');
  assert(Number.isSafeInteger(run.pid) && run.pid > 0);
  assert.equal(run.cycles.length, contract.fixture.cycles);
  let previousTimestamp = -Infinity;
  let peak = 0;
  for (const sample of run.samples) {
    assert(
      Number.isFinite(sample.timestamp) &&
        sample.timestamp >= previousTimestamp,
    );
    previousTimestamp = sample.timestamp;
    assert.equal(
      new Set(sample.processes.map((p) => p.processId)).size,
      sample.processes.length,
    );
    let total = 0;
    for (const process of sample.processes) {
      if (process.exited === true) continue;
      assert(
        Number.isSafeInteger(process.privateBytes) && process.privateBytes > 0,
      );
      total += process.privateBytes;
    }
    peak = Math.max(peak, total);
  }
  assert(
    peak <= contract.budgets.privatePeakMiB * mib,
    'Combined sampled private peak exceeded',
  );
  for (const [index, cycle] of run.cycles.entries()) {
    assert.equal(cycle.cycle, index);
    if (revision !== 'native-lifecycle/7')
      assert.deepEqual(cycle.sdkAccess, {
        version: 'native-sdk-access-counters/1',
        read_field: 16384,
        write_field: 2048,
        read_batch: 0,
        write_batch: 0,
        read_view: 0,
        view_read: 0,
        overflowed: false,
      });
    if (
      revision === 'native-lifecycle/9' ||
      revision === 'native-lifecycle/10'
    ) {
      const expected = {
        version: 'native-sdk-spatial-counters/1',
        query_spatial_snapshot: 0,
        overflowed: false,
      };
      assert.deepEqual(cycle.sdkSpatial, { before: expected, after: expected });
    }
    assert.deepEqual(cycle.residency, { worker: 0, native: 0, requests: 0 });
    assert.deepEqual(cycle.pool, { idle: 1, retiring: 0 });
    for (const phase of ['resident', 'settled']) {
      const rows = run.samples.filter(
        (s) => s.phase === phase && s.cycle === index,
      );
      assert.equal(
        rows.length,
        1,
        `Missing or duplicate ${phase} sample for cycle ${index}`,
      );
      const processes = rows[0].processes;
      assert.equal(processes.length, 2);
      assert.equal(processes[0].processId, run.pid);
      assert.notEqual(processes[0].exited, true);
      assert.equal(processes[1].processId, cycle.pid);
      assert.equal(processes[1].exited === true, phase === 'settled');
    }
  }
  const windows = {};
  const medians = {};
  for (const phase of ['baseline', 'final']) {
    const rows = run.samples.filter((s) => s.phase === phase);
    assert(
      rows.length >= 100,
      `${phase} sample count below runner requirement`,
    );
    const values = rows.map((s) => {
      assert.equal(s.cycle, -1);
      assert.equal(s.processes.length, 1);
      assert.equal(s.processes[0].processId, run.pid);
      assert.notEqual(s.processes[0].exited, true);
      return s.processes[0].privateBytes;
    });
    medians[phase] = median(values);
    windows[phase] = {
      samples: rows.length,
      spanMs: rows.at(-1).timestamp - rows[0].timestamp,
    };
  }
  assert.equal(run.before, medians.baseline);
  assert.equal(run.after, medians.final);
  assert.equal(run.growth, medians.final - medians.baseline);
  assert(run.growth <= contract.budgets.privateGrowthMiB * mib);
  assert(run.after <= contract.budgets.privateSteadyMiB * mib);
  return {
    trial,
    pid: run.pid,
    cycles: run.cycles.length,
    beforeMiB: run.before / mib,
    afterMiB: run.after / mib,
    growthMiB: run.growth / mib,
    sampledCombinedPeakMiB: peak / mib,
    windows,
  };
});
assert.equal(
  new Set(trials.map((trial) => trial.pid)).size,
  contract.fixture.repetitions,
);
const summary = {
  status: 'PASS',
  fixtureRevision: revision,
  scope:
    'Raw medians, sampled combined private peak, cycle exit records and current listed input hashes. Window duration and live pool assertions rely on the hashed runner; sample spans are reported, not substituted for elapsed windows. Not CPU, Player/GPU, all process dependencies or P63 qualification.',
  resultSha256: hash(resultPath),
  verifierSha256: hash(fileURLToPath(import.meta.url)),
  sourceHashesVerified: true,
  inputCount: Object.keys(hashes).length,
  trials,
};
if (process.argv[3])
  writeFileSync(
    resolve(process.argv[3]),
    JSON.stringify(summary, null, 2) + '\n',
    { flag: 'wx' },
  );
console.log(JSON.stringify(summary, null, 2));
