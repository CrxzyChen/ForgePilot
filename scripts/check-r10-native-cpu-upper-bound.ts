import assert from 'node:assert/strict';
import { assessNativeCpuUpperBound, type BoundTrial } from './r10/native-cpu-upper-bound.ts';
const method = {
  reviewedSourceMatches: true,
  hardwareMatches: true,
  clockFrequency: 10_000_000,
};
const trial = (nativeMs = 3): BoundTrial => ({
  environment: { status: 'PASS' },
  warmupTicks: 10,
  warmupElapsedMs: 10_000,
  sampleElapsedMs: 60_000,
  samples: Array.from({ length: 100 }, (_, i) => ({ tick: 10 + i, nativeMs })),
});
const check = (t: BoundTrial[]) => assessNativeCpuUpperBound(t, method).status;
assert.equal(check([trial(), trial(), trial()]), 'BOUND_SATISFIED');
assert.equal(check([trial(4), trial(4), trial(4)]), 'INCONCLUSIVE');
const slow = trial();
slow.samples.slice(90).forEach((s) => (s.nativeMs = 9));
assert.equal(check([trial(), slow, trial()]), 'INCONCLUSIVE');
assert.equal(check([trial(), trial(), trial(3.4)]), 'INVALID_ENVIRONMENT');
const busy = trial();
busy.environment.status = 'INVALID_ENVIRONMENT';
assert.equal(check([trial(), busy, trial()]), 'INVALID_ENVIRONMENT');
for (const value of [0, -1, NaN, Infinity]) {
  const bad = trial();
  bad.samples[20]!.nativeMs = value;
  assert.equal(check([bad, trial(), trial()]), 'INVALID_METHOD');
}
const skipped = trial();
skipped.samples[5]!.tick++;
assert.equal(check([skipped, trial(), trial()]), 'INVALID_METHOD');
for (const patch of [
  { reviewedSourceMatches: false },
  { hardwareMatches: false },
  { clockFrequency: 0 },
])
  assert.equal(
    assessNativeCpuUpperBound([trial(), trial(), trial()], {
      ...method,
      ...patch,
    }).status,
    'INVALID_METHOD',
  );
assert.equal(check([trial()]), 'INVALID_METHOD');
for (const warmupElapsedMs of [0, 9999, NaN, Infinity]) {
  assert.equal(
    check([{ ...trial(), warmupElapsedMs }, trial(), trial()]),
    'INVALID_METHOD',
  );
}
console.log(
  'PASS CPU upper-bound decisions: conservative threshold, per-trial tails, environment, source, clock and sample rejection',
);
