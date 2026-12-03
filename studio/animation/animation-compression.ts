import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { sampleAnimationTrack } from './animation-sampler.ts';
import { cubicCompressionBound } from './animation-compression-bound.ts';
import type { AnimationSource, AnimationTrack } from '../contracts/animation-source.ts';

export type AnimationCompressionOptions = {
  translationError: number;
  rotationErrorRadians: number;
  scaleError: number;
  sampleStepTicks: number;
};

/** Local-channel key reduction. Reports measured rotation error, not a world-space guarantee. */
export function compressAnimationSource(
  input: AnimationSource,
  options: AnimationCompressionOptions,
) {
  for (const [name, value] of Object.entries(options))
    if (
      ![
        'translationError',
        'rotationErrorRadians',
        'scaleError',
        'sampleStepTicks',
      ].includes(name) ||
      !Number.isFinite(value) ||
      value < 0
    )
      throw new Error(`ANIMATION_COMPRESSION_OPTIONS: invalid ${name}`);
  if (
    !(options.sampleStepTicks > 0) ||
    options.sampleStepTicks > 1 ||
    ![
      'translationError',
      'rotationErrorRadians',
      'scaleError',
      'sampleStepTicks',
    ].every((k) => Object.hasOwn(options, k))
  )
    throw new Error(
      'ANIMATION_COMPRESSION_OPTIONS: step must be in (0,1] and all tolerances explicit',
    );
  const source = parseAnimationSource(JSON.stringify(input));
  const beforeBytes = Buffer.byteLength(JSON.stringify(source));
  let work = 0;
  const charge = () => {
    if (++work > 2_000_000)
      throw new Error(
        'ANIMATION_COMPRESSION_BUDGET: compression work exceeded',
      );
  };
  const error = (track: AnimationTrack, a: number[], b: number[]) => {
    if (track.path !== 'rotation')
      return Math.hypot(...a.map((v, i) => v - b[i]));
    const na = Math.hypot(...a),
      nb = Math.hypot(...b);
    const sign = a.reduce((sum, v, i) => sum + v * b[i], 0) < 0 ? -1 : 1;
    const chord = Math.hypot(...a.map((v, i) => v / na - (sign * b[i]) / nb));
    return 4 * Math.asin(Math.min(1, chord / 2));
  };
  const reports = [];
  for (const clip of source.clips)
    for (const track of clip.tracks) {
      const original = structuredClone(track);
      const tolerance =
        track.path === 'translation'
          ? options.translationError
          : track.path === 'scale'
            ? options.scaleError
            : options.rotationErrorRadians;
      const ticks = new Set(original.keys.map((k) => k.tick));
      ticks.add(0);
      ticks.add(clip.durationTicks);
      const count = Math.ceil(clip.durationTicks / options.sampleStepTicks);
      if (!Number.isSafeInteger(count) || count > 200_000)
        throw new Error('ANIMATION_COMPRESSION_BUDGET: sample grid exceeded');
      for (let i = 0; i < count; i++) ticks.add(i * options.sampleStepTicks);
      const probes = [...ticks]
        .sort((a, b) => a - b)
        .map((tick) => {
          charge();
          return { tick, value: sampleAnimationTrack(original, tick) };
        });
      // Keep endpoints and surviving semantic key IDs. Never alter duration or tangents.
      const cubic = track.interpolation === 'CUBICSPLINE';
      if (track.interpolation === 'LINEAR' || cubic) {
        for (let index = 1; index < track.keys.length - 1;) {
          const trial = {
            ...track,
            keys: track.keys.filter((_, i) => i !== index),
          };
          const accepted =
            (!cubic ||
              cubicCompressionBound(original, trial, tolerance, charge) <=
                tolerance) &&
            probes.every((probe) => {
              charge();
              return (
                error(
                  track,
                  probe.value,
                  sampleAnimationTrack(trial, probe.tick),
                ) <= tolerance
              );
            });
          if (accepted) track.keys = trial.keys;
          else index++;
        }
      } else if (track.interpolation === 'STEP') {
        // Exact equal-value plateaus only: no approximation near discontinuities.
        for (let index = 1; index < track.keys.length - 1;)
          if (
            track.keys[index].value.every(
              (v, i) => v === track.keys[index - 1].value[i],
            )
          )
            track.keys.splice(index, 1);
          else index++;
      }
      let maxError = 0,
        worstTick = 0;
      for (const probe of probes) {
        charge();
        const observed = error(
          track,
          probe.value,
          sampleAnimationTrack(track, probe.tick),
        );
        if (observed > maxError) {
          maxError = observed;
          worstTick = probe.tick;
        }
      }
      reports.push({
        clipId: clip.id,
        trackId: track.id,
        path: track.path,
        inputKeys: original.keys.length,
        outputKeys: track.keys.length,
        removedKeyIds: original.keys
          .filter((k) => !track.keys.some((v) => v.id === k.id))
          .map((k) => k.id),
        maxError,
        worstTick,
        tolerance,
        sampleCount: probes.length,
        ...(cubic
          ? {
              continuousErrorUpperBound: cubicCompressionBound(
                original,
                track,
                tolerance,
                charge,
              ),
            }
          : {}),
        guarantee: cubic
          ? track.path === 'rotation'
            ? 'continuous-angular-bernstein-bound'
            : 'continuous-local-vector-bernstein-bound'
          : track.interpolation === 'STEP'
            ? 'exact-plateaus'
            : track.path === 'rotation'
              ? 'sampled-angular-error'
              : 'continuous-local-vector-error',
      });
    }
  const validated = parseAnimationSource(JSON.stringify(source));
  return {
    source: validated,
    report: {
      schemaVersion: '1.0.0',
      algorithm: 'local-key-reduction-v3',
      options: { ...options },
      inputBytes: beforeBytes,
      outputBytes: Buffer.byteLength(JSON.stringify(validated)),
      workUnits: work,
      tracks: reports,
      limitations: [
        'Local channel error does not bound descendant or skinned vertex displacement.',
        'LINEAR rotation error is measured on the declared grid and every original key time, not certified between samples.',
        'Morph resources are retained unchanged. Cubic vector/angular bounds use Bernstein control hulls, normalization lower bounds and bounded subdivision.',
      ],
    },
  };
}
