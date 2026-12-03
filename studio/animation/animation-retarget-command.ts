import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationRetargetProfile } from './animation-retarget-parser.ts';
import { sampleRetargetedAnimationClip } from './animation-retarget-profile.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const sourcePath = {
  type: 'string',
  pattern: '^animations/.+\\.animation\\.json$',
  maxLength: 240,
};
export const ANIMATION_RETARGET_SAMPLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'sourcePath',
    'targetPath',
    'profilePath',
    'expectedSourceHash',
    'expectedTargetHash',
    'expectedProfileHash',
    'clipId',
    'simulationTick',
    'simulationTicksPerSecond',
    'loop',
  ],
  properties: {
    sourcePath,
    targetPath: sourcePath,
    profilePath: {
      type: 'string',
      pattern: '^animations/retarget/[a-z0-9][a-z0-9_-]*\\.retarget\\.json$',
      maxLength: 240,
    },
    expectedSourceHash: hash,
    expectedTargetHash: hash,
    expectedProfileHash: hash,
    clipId: { type: 'string', maxLength: 160 },
    simulationTick: {
      type: 'integer',
      minimum: 0,
      maximum: Number.MAX_SAFE_INTEGER,
    },
    simulationTicksPerSecond: {
      type: 'integer',
      minimum: 1,
      maximum: Number.MAX_SAFE_INTEGER,
    },
    loop: { type: 'boolean' },
  },
};
export function sampleAnimationRetargetCommand(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  const args = input as {
    sourcePath: string;
    targetPath: string;
    profilePath: string;
    expectedSourceHash: string;
    expectedTargetHash: string;
    expectedProfileHash: string;
    clipId: string;
    simulationTick: number;
    simulationTicksPerSecond: number;
    loop: boolean;
  };
  const checked = (path: string, expected: string, field: string) => {
    const file = read(path);
    if (!file || file.hash !== expected)
      throw new AnimationSourceError([
        {
          code: 'ANIMATION_RETARGET_STALE',
          path: '/' + field,
          message: 'Retarget input resource changed or is missing.',
        },
      ]);
    return file;
  };
  const sourceFile = checked(
    args.sourcePath,
    args.expectedSourceHash,
    'expectedSourceHash',
  );
  const targetFile = checked(
    args.targetPath,
    args.expectedTargetHash,
    'expectedTargetHash',
  );
  const profileFile = checked(
    args.profilePath,
    args.expectedProfileHash,
    'expectedProfileHash',
  );
  const source = parseAnimationSource(sourceFile.source),
    target = parseAnimationSource(targetFile.source);
  const profile = parseAnimationRetargetProfile(
    profileFile.source,
    source,
    target,
  );
  return {
    sourceHash: sourceFile.hash,
    targetHash: targetFile.hash,
    profileHash: profileFile.hash,
    simulationTick: args.simulationTick,
    sample: sampleRetargetedAnimationClip(
      source,
      target,
      profile,
      args.clipId,
      args.simulationTick,
      args.simulationTicksPerSecond,
      args.loop,
    ),
    scope:
      'Read-only clip retargeting to one target skeleton; no scene binding, writes or rendered acceptance.',
  };
}
