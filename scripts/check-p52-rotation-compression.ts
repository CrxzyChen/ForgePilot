import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { compressAnimationSource } from '../studio/animation/animation-compression.ts';
import { sampleAnimationTrack } from '../studio/animation/animation-sampler.ts';
import type { AnimationSource, AnimationTrack } from '../studio/contracts/animation-source.ts';
const source = JSON.parse(
  readFileSync(process.argv[2], 'utf8'),
) as AnimationSource;
const smooth: AnimationTrack = {
  id: 'track:rotation-smooth',
  path: 'rotation',
  interpolation: 'CUBICSPLINE',
  target: { kind: 'node', id: 'node:root' },
  keys: [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    id: `key:rotation-${t}`,
    tick: t,
    value: [0, 0, Math.sin(0.1 * t), Math.cos(0.1 * t)],
    inTangent: [0, 0, 0.1 * Math.cos(0.1 * t), -0.1 * Math.sin(0.1 * t)],
    outTangent: [0, 0, 0.1 * Math.cos(0.1 * t), -0.1 * Math.sin(0.1 * t)],
  })),
};
const singular: AnimationTrack = {
  ...smooth,
  id: 'track:singular-candidate',
  keys: [
    {
      id: 'key:singular-a',
      tick: 0,
      value: [0, 0, 0, 1],
      inTangent: [0, 0, 0, 0],
      outTangent: [0, 0, 0, 0],
    },
    {
      id: 'key:singular-b',
      tick: 0.3,
      value: [0, 0, 1, 0],
      inTangent: [0, 0, 0, 0],
      outTangent: [0, 0, 0, 0],
    },
    {
      id: 'key:singular-c',
      tick: 1,
      value: [0, 0, 0, -1],
      inTangent: [0, 0, 0, 0],
      outTangent: [0, 0, 0, 0],
    },
  ],
};
source.clips = [
  { id: 'clip:smooth', durationTicks: 1, tracks: [smooth] },
  { id: 'clip:singular-candidate', durationTicks: 1, tracks: [singular] },
];
const options = {
  translationError: 0,
  rotationErrorRadians: 1e-4,
  scaleError: 0,
  sampleStepTicks: 1,
};
const before = JSON.stringify(source),
  result = compressAnimationSource(source, options);
assert.equal(result.source.clips[0].tracks[0].keys.length, 2);
assert.equal(result.source.clips[1].tracks[0].keys.length, 3);
assert.equal(JSON.stringify(source), before);
assert.deepEqual(compressAnimationSource(JSON.parse(before), options), result);
// Even an angular tolerance admitting every valid rotation must reject a newly singular curve.
const permissive = compressAnimationSource(source, {
  ...options,
  rotationErrorRadians: Math.PI,
});
assert.equal(permissive.source.clips[1].tracks[0].keys.length, 3);
assert.throws(
  () =>
    sampleAnimationTrack(
      { ...singular, keys: [singular.keys[0], singular.keys[2]] },
      0.5,
    ),
  /singular/,
);
const nativeCases = [];
let worst = 0;
for (let ci = 0; ci < source.clips.length; ci++)
  for (let i = 0; i <= 8000; i++) {
    const tick = i / 8000,
      original = source.clips[ci].tracks[0],
      compressed = result.source.clips[ci].tracks[0];
    const a = sampleAnimationTrack(original, tick),
      b = sampleAnimationTrack(compressed, tick);
    const na = Math.hypot(...a),
      nb = Math.hypot(...b),
      sign = a.reduce((sum, v, j) => sum + v * b[j], 0) < 0 ? -1 : 1;
    const angle =
      4 *
      Math.asin(
        Math.min(
          1,
          Math.hypot(...a.map((v, j) => v / na - (sign * b[j]) / nb)) / 2,
        ),
      );
    assert(
      angle <= result.report.tracks[ci].continuousErrorUpperBound! + 1e-12,
    );
    worst = Math.max(worst, angle);
    if (i % 40 === 0)
      for (const track of [original, compressed])
        nativeCases.push({
          path: track.path,
          interpolation: track.interpolation,
          keys: track.keys,
          tick,
          expected: sampleAnimationTrack(track, tick),
        });
  }
const evidence = mkdtempSync(resolve('artifacts/p52-rotation-compression-'));
writeFileSync(join(evidence, 'source.json'), before);
writeFileSync(
  join(evidence, 'native-samples.json'),
  JSON.stringify(nativeCases),
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      independentSamples: 16002,
      worstAngularError: worst,
      singularCandidateRejected: true,
      report: result.report,
    },
    null,
    2,
  ),
);
console.log(
  'PASS cubic quaternion compression, continuous angular bound, off-grid singularity rejection: ' +
    evidence,
);
