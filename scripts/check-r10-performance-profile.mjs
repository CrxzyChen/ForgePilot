import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const path = 'docs/testing/R10-REFERENCE-PROFILE-v1.json';
const lockPath = 'docs/testing/R10-REFERENCE-PROFILE-v1.lock.json';
const bytes = readFileSync(path);
const profile = JSON.parse(bytes);
const hash = (value) => createHash('sha256').update(value).digest('hex');
assert.equal(profile.status, 'FROZEN_TARGET');
assert.equal(profile.qualification, 'NOT_RUN');
assert.deepEqual(profile.execution.physicalResolution, [1280, 720]);
assert.equal(profile.execution.repetitions, 3);
assert.equal(profile.execution.warmupSeconds, 10);
assert.equal(profile.execution.sampleSeconds, 60);
assert.deepEqual(
  profile.fixtures.map((f) => f.id),
  [
    'component-access',
    'static-world',
    'multi-material-animation',
    'slow-system-input',
    'resource-invalidation',
  ],
);
const positiveBudgets = [
  'simulationTickCpuP95Ms',
  'renderPreparationCpuP95Ms',
  'gpuFrameP95Ms',
  'presentedFrameIntervalP95Ms',
  'presentedFrameIntervalP99Ms',
  'inputToVisibleP95Ms',
  'coldStartToFirstInteractiveFrameMaxMs',
  'singleResourceReloadMaxMs',
];
for (const key of positiveBudgets)
  assert(profile.budgets.normalLoad[key] > 0, `Missing budget ${key}`);
function checkDefined(value, location = '') {
  assert.notEqual(value, null, `Undefined profile field ${location}`);
  if (typeof value === 'number')
    assert(Number.isFinite(value) && value >= 0, location);
  if (typeof value === 'string') assert(value.length > 0, location);
  if (typeof value === 'object')
    for (const [key, child] of Object.entries(value))
      checkDefined(child, `${location}/${key}`);
}
checkDefined(profile);
const sources = new Set([
  path,
  profile.hardware.hardwareEvidence,
  profile.hardware.actualAdapterEvidence,
]);
for (const fixture of profile.fixtures) {
  assert(fixture.expected.length > 0);
  if (fixture.generator) sources.add(fixture.generator);
  if (fixture.baseline) {
    const report = JSON.parse(readFileSync(fixture.baseline));
    assert.equal(report.correctness, 'PASS');
    assert.equal(report.qualification, 'NOT_RUN');
    sources.add(fixture.baseline);
  } else assert.equal(fixture.baselineStatus, 'NOT_IMPLEMENTED');
}
const lock = {
  profileId: profile.id,
  qualification: 'NOT_RUN',
  hashes: Object.fromEntries(
    [...sources]
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((source) => [source, hash(readFileSync(source))]),
  ),
};
if (process.argv.includes('--freeze')) {
  // Never silently overwrite an existing frozen contract.
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, { flag: 'wx' });
} else {
  assert.deepEqual(
    JSON.parse(readFileSync(lockPath)),
    lock,
    'Frozen contract/input changed; preserve old version and record a new revision',
  );
}
console.log(
  'PASS frozen R10 target profile: five fixtures, concrete budgets, evidence/input hashes. Qualification NOT_RUN; baseline acceptance is recorded separately.',
);
