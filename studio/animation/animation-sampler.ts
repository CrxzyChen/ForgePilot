import { AnimationSourceError, type AnimationPose, type AnimationQuaternion, type AnimationSource, type AnimationSamplingSource, type AnimationTrack } from '../contracts/animation-source.ts';
import { type AnimationVector3 } from '../contracts/animation-bindings.ts';
import { copyAnimationPose } from './animation-pose-copy.ts';

function normalized(value: number[]): AnimationQuaternion {
  const length = Math.hypot(...value);
  if (!Number.isFinite(length) || length < 1e-12) {
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_SAMPLE_ROTATION',
        path: '/sample',
        message: 'Interpolated quaternion is singular.',
      },
    ]);
  }
  return value.map((component) => component / length) as AnimationQuaternion;
}

/** Pure local-pose sampling. Input must have passed parseAnimationSource. */
export function sampleAnimationTrack(
  track: AnimationTrack,
  tick: number,
): AnimationVector3 | AnimationQuaternion {
  if (!Number.isFinite(tick))
    throw new RangeError('Sample tick must be finite.');
  const keys = track.keys;
  if (tick <= keys[0].tick) return [...keys[0].value];
  if (tick >= keys[keys.length - 1].tick)
    return [...keys[keys.length - 1].value];
  let low = 0;
  let high = keys.length - 1;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (keys[middle].tick <= tick) low = middle;
    else high = middle;
  }
  const a = keys[low];
  const b = keys[high];
  if (track.interpolation === 'STEP' || tick === a.tick) return [...a.value];
  const span = b.tick - a.tick;
  const t = (tick - a.tick) / span;
  if (track.interpolation === 'CUBICSPLINE') {
    const t2 = t * t;
    const t3 = t2 * t;
    const value = a.value.map(
      (v, i) =>
        (2 * t3 - 3 * t2 + 1) * v +
        (t3 - 2 * t2 + t) * span * a.outTangent![i] +
        (-2 * t3 + 3 * t2) * b.value[i] +
        (t3 - t2) * span * b.inTangent![i],
    );
    return track.path === 'rotation'
      ? normalized(value)
      : (value as AnimationVector3);
  }
  if (track.path !== 'rotation')
    return a.value.map((v, i) => v + (b.value[i] - v) * t) as AnimationVector3;
  return interpolateAnimationRotation(
    a.value as AnimationQuaternion,
    b.value as AnimationQuaternion,
    t,
  );
}

/** Shortest-path quaternion interpolation shared by tracks and pose blending. */
export function interpolateAnimationRotation(
  a: AnimationQuaternion,
  b: AnimationQuaternion,
  t: number,
): AnimationQuaternion {
  if (!Number.isFinite(t) || t < 0 || t > 1)
    throw new RangeError('Rotation blend weight must be between zero and one.');
  const qa = normalized(a);
  let qb = normalized(b);
  let dot = qa.reduce((sum, v, i) => sum + v * qb[i], 0);
  if (dot < 0) {
    qb = qb.map((v) => -v) as AnimationQuaternion;
    dot = -dot;
  }
  dot = Math.min(1, Math.max(-1, dot));
  if (dot > 0.9995) return normalized(qa.map((v, i) => v + (qb[i] - v) * t));
  const angle = Math.acos(dot);
  const denominator = Math.sin(angle);
  return normalized(
    qa.map(
      (v, i) =>
        (Math.sin((1 - t) * angle) * v + Math.sin(t * angle) * qb[i]) /
        denominator,
    ),
  );
}

export type AnimationSample = {
  clipId: string;
  sourceTick: number;
  poses: { id: string; kind: 'bone' | 'node'; pose: AnimationPose }[];
};

/** Absolute integer simulation ticks; never accumulate wall-clock delta or mutate source. */
export function sampleAnimationClip(
  source: AnimationSource,
  clipId: string,
  simulationTick: number,
  simulationTicksPerSecond: number,
  loop = false,
): AnimationSample {
  if (
    !Number.isSafeInteger(simulationTick) ||
    simulationTick < 0 ||
    !Number.isSafeInteger(simulationTicksPerSecond) ||
    simulationTicksPerSecond < 1
  )
    throw new RangeError(
      'Simulation tick and frequency must be nonnegative/positive safe integers.',
    );
  const numerator = simulationTick * source.ticksPerSecond;
  if (!Number.isSafeInteger(numerator))
    throw new RangeError(
      'Animation tick conversion exceeds safe integer range.',
    );
  return sampleAnimationSourceTick(
    source,
    clipId,
    numerator / simulationTicksPerSecond,
    loop,
  );
}

/** Absolute source-time sampling used by versioned instance playback state. */
export function sampleAnimationSourceTick(
  source: AnimationSamplingSource,
  clipId: string,
  absoluteTick: number,
  loop = false,
): AnimationSample {
  if (
    !Number.isFinite(absoluteTick) ||
    absoluteTick < 0 ||
    absoluteTick > Number.MAX_SAFE_INTEGER
  )
    throw new RangeError('Source tick is out of range.');
  const clip = source.clips.find((value) => value.id === clipId);
  if (!clip)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_REFERENCE',
        path: '/clipId',
        message: `Unknown clip ${clipId}.`,
      },
    ]);
  const sourceTick = loop
    ? absoluteTick % clip.durationTicks
    : Math.min(absoluteTick, clip.durationTicks);
  const poses: AnimationSample['poses'] = [
    ...source.nodes.map((node) => ({
      id: node.id,
      kind: 'node' as const,
      pose: copyAnimationPose(node.pose),
    })),
    ...source.skeletons.flatMap((skeleton) =>
      skeleton.bones.map((bone) => ({
        id: bone.id,
        kind: 'bone' as const,
        pose: copyAnimationPose(bone.pose),
      })),
    ),
  ];
  const byId = new Map(poses.map((value) => [value.id, value.pose]));
  for (const track of clip.tracks) {
    const pose = byId.get(track.target.id)!;
    const value = sampleAnimationTrack(track, sourceTick);
    if (track.path === 'rotation') pose.rotation = value as AnimationQuaternion;
    else pose[track.path] = value as AnimationVector3;
  }
  return { clipId, sourceTick, poses };
}
