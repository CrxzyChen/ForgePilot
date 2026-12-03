import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationBlendTree } from './animation-blend-tree-parser.ts';
import { sampleAnimationBlendTree } from './animation-blend-tree.ts';
import { animationSkinPalette } from './animation-skinning.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
export const ANIMATION_BLEND_TREE_SAMPLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'treePath',
    'expectedTreeHash',
    'simulationTick',
    'parameters',
  ],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: hash,
    treePath: {
      type: 'string',
      pattern: '^animations/blends/[a-z0-9][a-z0-9_-]*\\.blend\\.json$',
      maxLength: 240,
    },
    expectedTreeHash: hash,
    simulationTick: {
      type: 'integer',
      minimum: 0,
      maximum: Number.MAX_SAFE_INTEGER,
    },
    parameters: {
      type: 'object',
      maxProperties: 128,
      propertyNames: { pattern: '^[a-z][a-z0-9_-]*$', maxLength: 80 },
      additionalProperties: { type: 'number' },
    },
  },
};
export function sampleAnimationBlendTreeCommand(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  const args = input as {
    path: string;
    expectedSourceHash: string;
    treePath: string;
    expectedTreeHash: string;
    simulationTick: number;
    parameters: Record<string, number>;
  };
  const fail = (path: string): never => {
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_BLEND_TREE_STALE',
        path,
        message:
          'Animation source or blend tree revision changed or is missing.',
      },
    ]);
  };
  const sourceFile = read(args.path),
    treeFile = read(args.treePath);
  if (!sourceFile || sourceFile.hash !== args.expectedSourceHash)
    fail('/expectedSourceHash');
  if (!treeFile || treeFile.hash !== args.expectedTreeHash)
    fail('/expectedTreeHash');
  const source = parseAnimationSource(sourceFile!.source),
    tree = parseAnimationBlendTree(treeFile!.source, source);
  const poses = sampleAnimationBlendTree(
    source,
    tree,
    args.simulationTick,
    args.parameters,
  );
  const local = new Map(poses.map((p) => [p.id, p.pose]));
  return {
    sourceHash: sourceFile!.hash,
    treeHash: treeFile!.hash,
    simulationTick: args.simulationTick,
    poses,
    palettes: source.skins.map((skin) => ({
      skinId: skin.id,
      bones: [...animationSkinPalette(source, skin.id, local)].map(
        ([boneId, matrix]) => ({ boneId, matrix }),
      ),
    })),
    scope:
      'Read-only 1D blend tree CPU sampling. No project writes, layered runtime or rendered frame.',
  };
}
