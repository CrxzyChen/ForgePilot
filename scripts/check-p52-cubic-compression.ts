import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compressAnimationSource } from '../studio/animation/animation-compression.ts';
import { sampleAnimationTrack } from '../studio/animation/animation-sampler.ts';
import type { AnimationSource, AnimationTrack } from '../studio/contracts/animation-source.ts';
const source = JSON.parse(
  readFileSync(process.argv[2], 'utf8'),
) as AnimationSource;
const polynomial: AnimationTrack = {
  id: 'track:polynomial',
  target: { kind: 'node', id: 'node:root' },
  path: 'translation',
  interpolation: 'CUBICSPLINE',
  keys: [0, 10, 20, 30, 40].map((t) => ({
    id: `key:polynomial-${t}`,
    tick: t,
    value: [t ** 3 / 1000, 0, 0],
    inTangent: [(3 * t * t) / 1000, 0, 0],
    outTangent: [(3 * t * t) / 1000, 0, 0],
  })),
};
// Every original key and integer tick is zero; the curve is not zero between them.
const hidden: AnimationTrack = {
  id: 'track:hidden-peak',
  target: polynomial.target,
  path: 'translation',
  interpolation: 'CUBICSPLINE',
  keys: [
    {
      id: 'key:hidden-a',
      tick: 0,
      value: [0, 0, 0],
      inTangent: [0, 0, 0],
      outTangent: [0, 0, 0],
    },
    {
      id: 'key:hidden-b',
      tick: 0.5,
      value: [0, 0, 0],
      inTangent: [40, 0, 0],
      outTangent: [-40, 0, 0],
    },
    {
      id: 'key:hidden-c',
      tick: 1,
      value: [0, 0, 0],
      inTangent: [0, 0, 0],
      outTangent: [0, 0, 0],
    },
  ],
};
source.clips = [
  { id: 'clip:polynomial', durationTicks: 40, tracks: [polynomial] },
  { id: 'clip:hidden', durationTicks: 1, tracks: [hidden] },
];
const options = {
  translationError: 1e-10,
  rotationErrorRadians: 0,
  scaleError: 0,
  sampleStepTicks: 1,
};
const snapshot = JSON.stringify(source);
const compressed = compressAnimationSource(source, options);
assert.equal(compressed.source.clips[0].tracks[0].keys.length, 2);
assert.equal(compressed.source.clips[1].tracks[0].keys.length, 3);
assert.equal(JSON.stringify(source), snapshot);
assert.deepEqual(
  compressAnimationSource(JSON.parse(snapshot), options),
  compressed,
);
const unsafe = { ...hidden, keys: [hidden.keys[0], hidden.keys[2]] };
for (const tick of [0, 0.5, 1])
  assert.deepEqual(
    sampleAnimationTrack(unsafe, tick),
    sampleAnimationTrack(hidden, tick),
  );
assert(
  Math.abs(
    sampleAnimationTrack(hidden, 0.25)[0] -
      sampleAnimationTrack(unsafe, 0.25)[0],
  ) > 2,
);
const lossy = compressAnimationSource(source, {
  ...options,
  translationError: 4,
});
assert.equal(lossy.source.clips[1].tracks[0].keys.length, 2);
let samples = 0;
const nativeCases: {
  path: string;
  interpolation: string;
  keys: AnimationTrack['keys'];
  tick: number;
  expected: number[];
}[] = [];
for (const result of [compressed, lossy])
  for (let ci = 0; ci < source.clips.length; ci++) {
    const clip = source.clips[ci],
      report = result.report.tracks[ci];
    assert(report.continuousErrorUpperBound! <= report.tolerance);
    for (let i = 0; i <= 4000; i++) {
      const tick = (clip.durationTicks * i) / 4000;
      const a = sampleAnimationTrack(clip.tracks[0], tick),
        b = sampleAnimationTrack(result.source.clips[ci].tracks[0], tick);
      assert(
        Math.hypot(...a.map((v, j) => v - b[j])) <=
          report.continuousErrorUpperBound! + 1e-12,
      );
      if (i % 20 === 0)
        for (const track of [clip.tracks[0], result.source.clips[ci].tracks[0]])
          nativeCases.push({
            path: track.path,
            interpolation: track.interpolation,
            keys: track.keys,
            tick,
            expected: sampleAnimationTrack(track, tick),
          });
      samples++;
    }
  }
const evidence = mkdtempSync(resolve('artifacts/p52-cubic-compression-'));
writeFileSync(join(evidence, 'source.json'), snapshot);
writeFileSync(
  join(evidence, 'native-samples.json'),
  JSON.stringify(nativeCases),
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      independentSamples: samples,
      hiddenPeakProtected: true,
      exact: compressed.report,
      lossy: lossy.report,
    },
    null,
    2,
  ),
);
console.log(
  'PASS cubic polynomial reduction and continuous bound including hidden-between-samples peak: ' +
    evidence,
);
