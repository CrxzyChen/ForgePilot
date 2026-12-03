import { createHash } from 'node:crypto';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { sampleAnimationTrack, interpolateAnimationRotation } from './animation-sampler.ts';
import type { AnimationSource, AnimationTrack, AnimationKey, AnimationQuaternion } from '../contracts/animation-source.ts';
const tick = { type: 'number', minimum: 0, maximum: 1000000000 };
export const ANIMATION_CLIP_TRIM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'clipId',
    'startTick',
    'endTick',
    'rotationToleranceRadians',
  ],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    clipId: { type: 'string', minLength: 1, maxLength: 160 },
    startTick: tick,
    endTick: tick,
    rotationToleranceRadians: {
      type: 'number',
      minimum: 0.000001,
      maximum: 0.01,
    },
  },
};
/** Creates a source-time subclip; callers must preview, approve and transact it. */
export function trimAnimationClip(
  source: AnimationSource,
  clipId: string,
  start: number,
  end: number,
  tolerance: number,
) {
  const candidate = structuredClone(source),
    clip = candidate.clips.find((c) => c.id === clipId);
  if (
    !clip ||
    ![start, end, tolerance].every(Number.isFinite) ||
    start < 0 ||
    end <= start ||
    end > clip.durationTicks ||
    tolerance < 1e-6 ||
    tolerance > 0.01
  )
    throw Error('ANIMATION_TRIM_RANGE');
  const reports: {
    trackId: string;
    interpolation: string;
    outputKeys: number;
    maxMeasuredAngularError: number;
  }[] = [];
  if (start === 0 && end === clip.durationTicks)
    return { source: candidate, reports, samples: 0 };
  const ids = new Set(
    candidate.clips.flatMap((c) =>
      c.tracks.flatMap((t) => t.keys.map((k) => k.id)),
    ),
  );
  let samples = 0;
  const sample = (track: AnimationTrack, t: number) => {
    if (++samples > 500000) throw Error('ANIMATION_TRIM_SAMPLE_BUDGET');
    return sampleAnimationTrack(track, t);
  };
  const newId = (track: AnimationTrack, t: number) => {
    const base =
      'key:trim-' +
      createHash('sha256')
        .update(JSON.stringify([track.id, start, end, t]))
        .digest('hex');
    let id = base,
      n = 0;
    while (ids.has(id)) id = base + '-' + ++n;
    ids.add(id);
    return id;
  };
  for (let index = 0; index < clip.tracks.length; index++) {
    const original = clip.tracks[index],
      track = structuredClone(original);
    const keyAt = (time: number): AnimationKey => {
      const exact = original.keys.find((k) => k.tick === time);
      if (exact) return structuredClone(exact);
      const key: AnimationKey = {
        id: newId(original, time),
        tick: time,
        value: sample(original, time),
      };
      if (original.interpolation === 'CUBICSPLINE') {
        let derivative = key.value.map(() => 0);
        const right = original.keys.findIndex((k) => k.tick > time);
        if (right > 0) {
          const a = original.keys[right - 1],
            b = original.keys[right],
            span = b.tick - a.tick,
            u = (time - a.tick) / span;
          derivative = a.value.map(
            (v, i) =>
              ((6 * u * u - 6 * u) * v) / span +
              (3 * u * u - 4 * u + 1) * a.outTangent![i] +
              ((-6 * u * u + 6 * u) * b.value[i]) / span +
              (3 * u * u - 2 * u) * b.inTangent![i],
          );
        }
        key.inTangent = derivative as AnimationKey['value'];
        key.outTangent = [...derivative] as AnimationKey['value'];
      }
      return key;
    };
    let keys = [
      keyAt(start),
      ...original.keys
        .filter((k) => k.tick > start && k.tick < end)
        .map((k) => structuredClone(k)),
      keyAt(end),
    ];
    if (original.interpolation === 'CUBICSPLINE') {
      const first = original.keys[0],
        last = original.keys[original.keys.length - 1];
      if (start < first.tick) {
        const boundary = keys.find((k) => k.tick === first.tick);
        if (boundary)
          boundary.inTangent = boundary.value.map(
            () => 0,
          ) as AnimationKey['value'];
      }
      if (end > last.tick) {
        const boundary = keys.find((k) => k.tick === last.tick);
        if (boundary)
          boundary.outTangent = boundary.value.map(
            () => 0,
          ) as AnimationKey['value'];
      }
    }
    let maxMeasuredAngularError = 0;
    if (original.path === 'rotation' && original.interpolation !== 'STEP') {
      const result: AnimationKey[] = [];
      const subdivide = (a: AnimationKey, b: AnimationKey, depth: number) => {
        let error = 0;
        for (let i = 1; i < 8; i++) {
          const expected = sample(
            original,
            a.tick + ((b.tick - a.tick) * i) / 8,
          );
          const actual = interpolateAnimationRotation(
            a.value as AnimationQuaternion,
            b.value as AnimationQuaternion,
            i / 8,
          );
          const dot = Math.abs(
            expected.reduce((sum, v, j) => sum + v * actual[j], 0),
          );
          error = Math.max(error, 2 * Math.acos(Math.min(1, dot)));
        }
        if (error > tolerance) {
          if (depth >= 20 || result.length >= 4095)
            throw Error('ANIMATION_TRIM_ROTATION_BUDGET');
          const mid = (a.tick + b.tick) / 2;
          if (mid === a.tick || mid === b.tick)
            throw Error('ANIMATION_TRIM_PRECISION');
          const key = keyAt(mid);
          subdivide(a, key, depth + 1);
          subdivide(key, b, depth + 1);
        } else {
          maxMeasuredAngularError = Math.max(maxMeasuredAngularError, error);
          result.push(a);
        }
        if (result.length > 4095) throw Error('ANIMATION_TRIM_KEY_BUDGET');
      };
      for (let i = 0; i < keys.length - 1; i++)
        subdivide(keys[i], keys[i + 1], 0);
      result.push(keys[keys.length - 1]);
      keys = result;
      track.interpolation = 'LINEAR';
      for (const key of keys) {
        delete key.inTangent;
        delete key.outTangent;
      }
    }
    for (const key of keys) key.tick -= start;
    track.keys = keys;
    clip.tracks[index] = track;
    reports.push({
      trackId: track.id,
      interpolation: track.interpolation,
      outputKeys: keys.length,
      maxMeasuredAngularError,
    });
  }
  clip.durationTicks = end - start;
  return {
    source: parseAnimationSource(JSON.stringify(candidate)),
    reports,
    samples,
  };
}
