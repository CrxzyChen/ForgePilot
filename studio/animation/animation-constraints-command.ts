import { ANIMATION_CONSTRAINTS_PREVIEW_SCHEMA } from './animation-constraints-authoring.ts';
import { ANIMATION_INSTANCE_SCHEMA, parseAnimationInstance } from './animation-instance.ts';
import { type AnimationInstance } from '../contracts/animation-bindings.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationConstraints } from './animation-constraints-parser.ts';
import { applyAnimationConstraints } from './animation-constraints.ts';
import { sampleAnimationInstance } from './animation-instance-sampling.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
const p = ANIMATION_CONSTRAINTS_PREVIEW_SCHEMA.properties;
export const ANIMATION_CONSTRAINTS_SAMPLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'constraintPath',
    'expectedConstraintHash',
    'playback',
    'simulationTick',
  ],
  properties: {
    path: p.path,
    expectedSourceHash: p.expectedSourceHash,
    constraintPath: p.constraintPath,
    expectedConstraintHash: p.expectedSourceHash,
    playback: ANIMATION_INSTANCE_SCHEMA,
    simulationTick: {
      type: 'integer',
      minimum: 0,
      maximum: Number.MAX_SAFE_INTEGER,
    },
  },
};
export function sampleAnimationConstraintsCommand(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  const args = input as {
    path: string;
    expectedSourceHash: string;
    constraintPath: string;
    expectedConstraintHash: string;
    playback: AnimationInstance;
    simulationTick: number;
  };
  const sourceFile = read(args.path),
    constraintFile = read(args.constraintPath);
  for (const [field, actual, expected] of [
    ['expectedSourceHash', sourceFile?.hash, args.expectedSourceHash],
    [
      'expectedConstraintHash',
      constraintFile?.hash,
      args.expectedConstraintHash,
    ],
  ])
    if (!actual || actual !== expected)
      throw new AnimationSourceError([
        {
          code: 'ANIMATION_CONSTRAINT_STALE',
          path: '/' + field,
          message: 'Animation or constraint resource changed or is missing.',
        },
      ]);
  const source = parseAnimationSource(sourceFile!.source),
    set = parseAnimationConstraints(constraintFile!.source, source);
  const playback = parseAnimationInstance(
    JSON.stringify(args.playback),
    source,
  );
  const sample = sampleAnimationInstance(source, playback, args.simulationTick);
  const result = applyAnimationConstraints(
    source,
    new Map(sample.poses.map((p) => [p.id, p.pose])),
    set,
  );
  return {
    sourceHash: sourceFile!.hash,
    constraintHash: constraintFile!.hash,
    simulationTick: args.simulationTick,
    sample: {
      ...sample,
      poses: sample.poses.map((p) => ({
        ...p,
        pose: result.poses.get(p.id) ?? p.pose,
      })),
    },
    reports: result.reports,
    scope:
      'Sampled clip followed by ordered skeleton-space constraints; read-only, no scene binding or rendering.',
  };
}
