import { ANIMATION_BLEND_TREE_SAMPLE_SCHEMA } from './animation-blend-tree-command.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationLayerStack } from './animation-layer-stack-parser.ts';
import { sampleAnimationLayerStack } from './animation-layer-stack.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
const {
  treePath: _treePath,
  expectedTreeHash: hash,
  ...common
} = ANIMATION_BLEND_TREE_SAMPLE_SCHEMA.properties;
export const ANIMATION_LAYER_STACK_SAMPLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'stackPath',
    'expectedStackHash',
    'simulationTick',
    'parameters',
  ],
  properties: {
    ...common,
    stackPath: {
      type: 'string',
      pattern: '^animations/layers/[a-z0-9][a-z0-9_-]*\\.layers\\.json$',
      maxLength: 240,
    },
    expectedStackHash: hash,
  },
};
export function sampleAnimationLayerStackCommand(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  const args = input as {
    path: string;
    expectedSourceHash: string;
    stackPath: string;
    expectedStackHash: string;
    simulationTick: number;
    parameters: Record<string, number>;
  };
  const sourceFile = read(args.path),
    stackFile = read(args.stackPath);
  const fail = (path: string): never => {
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_LAYER_STACK_STALE',
        path,
        message:
          'Animation source or layer stack revision changed or is missing.',
      },
    ]);
  };
  if (!sourceFile || sourceFile.hash !== args.expectedSourceHash)
    fail('/expectedSourceHash');
  if (!stackFile || stackFile.hash !== args.expectedStackHash)
    fail('/expectedStackHash');
  const source = parseAnimationSource(sourceFile!.source),
    stack = parseAnimationLayerStack(stackFile!.source, source);
  return {
    sourceHash: sourceFile!.hash,
    stackHash: stackFile!.hash,
    simulationTick: args.simulationTick,
    ...sampleAnimationLayerStack(
      source,
      stack,
      args.simulationTick,
      args.parameters,
    ),
    scope:
      'Read-only layer stack CPU poses and skin palettes. No project writes or rendered frame.',
  };
}
