import { ANIMATION_INSTANCE_SCHEMA, parseAnimationInstance } from './animation-instance.ts';
import { type AnimationInstance } from '../contracts/animation-bindings.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { sampleAnimationRootMotion } from './animation-root-motion.ts';
import { type AnimationRootMotionTarget } from '../contracts/animation-bindings.ts';
export const ANIMATION_ROOT_MOTION_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'playback',
    'target',
    'fromTick',
    'toTick',
  ],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    playback: ANIMATION_INSTANCE_SCHEMA,
    target: {
      type: 'object',
      additionalProperties: false,
      required: ['kind', 'id'],
      properties: {
        kind: { enum: ['bone', 'node'] },
        id: { type: 'string', minLength: 1, maxLength: 160 },
      },
    },
    fromTick: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
    toTick: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
  },
};
export function queryAnimationRootMotion(
  input: unknown,
  read: (path: string) => { source: string; hash: string } | null,
) {
  const args = input as {
    path: string;
    expectedSourceHash: string;
    playback: AnimationInstance;
    target: AnimationRootMotionTarget;
    fromTick: number;
    toTick: number;
  };
  const file = read(args.path);
  if (!file || file.hash !== args.expectedSourceHash)
    throw new RangeError('ANIMATION_ROOT_MOTION_STALE');
  const source = parseAnimationSource(file.source);
  const playback = parseAnimationInstance(
    JSON.stringify(args.playback),
    source,
  );
  return {
    sourceHash: file.hash,
    target: args.target,
    fromTick: args.fromTick,
    toTick: args.toTick,
    delta: sampleAnimationRootMotion(
      source,
      playback,
      args.target,
      args.fromTick,
      args.toTick,
    ),
    scope:
      'Read-only continuous clip rigid delta in the initial root frame. Does not move actors or remove motion from rendered poses. Controls require split intervals.',
  };
}
