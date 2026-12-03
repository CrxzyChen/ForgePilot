import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { compressAnimationSource } from '../studio/animation/animation-compression.ts';
import { sampleAnimationSourceTick } from '../studio/animation/animation-sampler.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import type { AnimationSource, AnimationTrack } from '../studio/contracts/animation-source.ts';

const makeTrack = (
  id: string,
  path: AnimationTrack['path'],
  interpolation: AnimationTrack['interpolation'],
  values: number[][],
): AnimationTrack => ({
  id,
  target: { kind: 'node', id: 'node:root' },
  path,
  interpolation,
  keys: values.map((value, i) => ({
    id: `${id}/key${i}`,
    tick: i * 10,
    value: value as [number, number, number],
    ...(interpolation === 'CUBICSPLINE'
      ? {
          inTangent: [0, 0, 0] as [number, number, number],
          outTangent: [0, 0, 0] as [number, number, number],
        }
      : {}),
  })),
});
const source: AnimationSource = parseAnimationSource(
  JSON.stringify({
    schemaVersion: '1.3.0',
    animationId: 'animation:compression',
    ticksPerSecond: 60,
    nodes: [
      {
        id: 'node:root',
        parentId: null,
        pose: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
    skeletons: [],
    skins: [],
    meshes: [],
    clips: [
      {
        id: 'clip:line',
        durationTicks: 40,
        tracks: [
          makeTrack(
            'track:line',
            'translation',
            'LINEAR',
            [0, 1, 2, 3, 4].map((x) => [x, 0, 0]),
          ),
        ],
      },
      {
        id: 'clip:corner',
        durationTicks: 40,
        tracks: [
          makeTrack('track:corner', 'translation', 'LINEAR', [
            [0, 0, 0],
            [1, 0, 0],
            [2, 1, 0],
            [3, 0, 0],
            [4, 0, 0],
          ]),
        ],
      },
      {
        id: 'clip:step',
        durationTicks: 40,
        tracks: [
          makeTrack(
            'track:step',
            'scale',
            'STEP',
            [1, 1, 2, 2, 2].map((x) => [x, x, x]),
          ),
        ],
      },
      {
        id: 'clip:cubic',
        durationTicks: 40,
        tracks: [
          makeTrack(
            'track:cubic',
            'translation',
            'CUBICSPLINE',
            [0, 1, 0, 1, 0].map((x) => [x, 0, 0]),
          ),
        ],
      },
      {
        id: 'clip:rotation',
        durationTicks: 40,
        tracks: [
          makeTrack(
            'track:rotation',
            'rotation',
            'LINEAR',
            [0, 0.2, 0.4, 0.6, 0.8].map((a) => [
              0,
              0,
              Math.sin(a / 2),
              Math.cos(a / 2),
            ]),
          ),
        ],
      },
    ],
  }),
);
const options = {
  translationError: 1e-10,
  rotationErrorRadians: 1e-7,
  scaleError: 0,
  sampleStepTicks: 0.25,
};
const saved = JSON.stringify(source);
const result = compressAnimationSource(source, options);
assert.equal(JSON.stringify(source), saved);
assert(result.report.outputBytes < result.report.inputBytes);
assert.equal(result.source.clips[0].tracks[0].keys.length, 2);
assert.equal(result.source.clips[1].tracks[0].keys.length, 5);
assert.equal(result.source.clips[2].tracks[0].keys.length, 3);
assert.deepEqual(result.source.clips[3], source.clips[3]);
assert.equal(result.source.clips[4].tracks[0].keys.length, 2);
assert.deepEqual(compressAnimationSource(JSON.parse(saved), options), result);
const restored = parseAnimationSource(JSON.stringify(result.source));
for (const clip of source.clips)
  for (let i = 0; i <= 800; i++) {
    const tick = i / 20;
    const a = sampleAnimationSourceTick(source, clip.id, tick).poses[0].pose;
    const b = sampleAnimationSourceTick(restored, clip.id, tick).poses[0].pose;
    for (const path of ['translation', 'scale', 'rotation'] as const)
      assert(
        Math.hypot(...a[path].map((v, j) => v - b[path][j])) < 1e-7,
        `${clip.id}/${tick}/${path}`,
      );
  }
const lossy = compressAnimationSource(source, {
  ...options,
  translationError: 1.01,
});
assert.equal(lossy.source.clips[1].tracks[0].keys.length, 2);
assert.equal(lossy.report.tracks[1].maxError, 1);
assert.equal(lossy.report.tracks[1].worstTick, 20);
assert.throws(
  () => compressAnimationSource(source, { ...options, sampleStepTicks: 0 }),
  /OPTIONS/,
);
assert.throws(
  () => compressAnimationSource(source, { ...options, translationError: NaN }),
  /OPTIONS/,
);
assert.throws(
  () => compressAnimationSource(source, { ...options, sampleStepTicks: 1e-9 }),
  /BUDGET/,
);
const evidence = mkdtempSync(resolve('artifacts/p52-compression-'));
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      independentSamples: 4005,
      report: result.report,
      lossyReport: lossy.report,
    },
    null,
    2,
  ),
);
writeFileSync(join(evidence, 'source.json'), saved);
writeFileSync(
  join(evidence, 'compressed.json'),
  JSON.stringify(restored, null, 2),
);
console.log(
  'PASS local key reduction, independent fractional samples, exact step/cubic retention, lossy report and budgets: ' +
    evidence,
);
