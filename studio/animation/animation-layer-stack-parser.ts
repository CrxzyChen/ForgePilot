import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/animation-layer-stack.schema.json' with { type: 'json' };
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
import { parseAnimationBlendTree } from './animation-blend-tree-parser.ts';
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationLayerStack } from './animation-layer-stack.ts';
export const ANIMATION_LAYER_STACK_SCHEMA = schema;
const validate = deferredSchemaValidator(() => new Ajv2020({ allErrors: true }).compile<AnimationLayerStack>(
  schema,
));
const fail = (path: string, message: string): never => {
  throw new AnimationSourceError([
    { code: 'ANIMATION_LAYER_STACK', path, message },
  ]);
};
export function parseAnimationLayerStack(
  text: string,
  source: AnimationSource,
): AnimationLayerStack {
  if (Buffer.byteLength(text, 'utf8') > 4 * 1024 * 1024)
    fail('/', 'Layer stack exceeds 4 MiB.');
  let stack: unknown;
  try {
    stack = JSON.parse(text);
  } catch {
    fail('/', 'Invalid layer stack JSON.');
  }
  if (!validate.validate(stack))
    throw new AnimationSourceError(
      (validate.validate.errors ?? []).slice(0, 32).map((e) => ({
        code: 'ANIMATION_LAYER_STACK_SHAPE',
        path: animationDiagnosticPath(e),
        message: e.message ?? 'Invalid field.',
      })),
    );
  if (stack.trees.reduce((n, t) => n + t.nodes.length, 0) > 256)
    fail('/trees', 'Combined tree budget exceeds 256 nodes.');
  const trees = new Set<string>(),
    instances = new Set<string>();
  let clock: number | undefined;
  stack.trees.forEach((tree, i) => {
    if (trees.has(tree.id)) fail(`/trees/${i}/id`, 'Duplicate tree identity.');
    trees.add(tree.id);
    try {
      parseAnimationBlendTree(JSON.stringify(tree), source);
    } catch (error) {
      if (error instanceof AnimationSourceError)
        throw new AnimationSourceError(
          error.diagnostics.map((d) => ({
            ...d,
            path: `/trees/${i}${d.path}`,
          })),
        );
      throw error;
    }
    tree.nodes.forEach((node, j) => {
      if (node.kind !== 'clip') return;
      if (instances.has(node.playback.instanceId))
        fail(
          `/trees/${i}/nodes/${j}/playback/instanceId`,
          'Duplicate leaf instance across trees.',
        );
      instances.add(node.playback.instanceId);
      if (
        clock !== undefined &&
        clock !== node.playback.simulationTicksPerSecond
      )
        fail(
          `/trees/${i}/nodes/${j}/playback/simulationTicksPerSecond`,
          'Layer stack clock mismatch.',
        );
      clock = node.playback.simulationTicksPerSecond;
    });
  });
  if (!trees.has(stack.baseTreeId)) fail('/baseTreeId', 'Unknown base tree.');
  const targets = new Set([
    ...source.nodes.map((n) => 'node:' + n.id),
    ...source.skeletons.flatMap((s) => s.bones.map((b) => 'bone:' + b.id)),
  ]);
  const layers = new Set<string>();
  stack.layers.forEach((layer, i) => {
    if (layers.has(layer.id))
      fail(`/layers/${i}/id`, 'Duplicate layer identity.');
    layers.add(layer.id);
    if (!trees.has(layer.treeId))
      fail(`/layers/${i}/treeId`, 'Unknown layer tree.');
    if (
      layer.mode === 'additive' &&
      layer.referenceTreeId !== null &&
      !trees.has(layer.referenceTreeId)
    )
      fail(`/layers/${i}/referenceTreeId`, 'Unknown additive reference tree.');
    const mask = new Set<string>();
    layer.mask?.forEach((target, j) => {
      const key = target.kind + ':' + target.id;
      if (!targets.has(key))
        fail(`/layers/${i}/mask/${j}/id`, 'Unknown semantic mask target.');
      if (mask.has(key))
        fail(`/layers/${i}/mask/${j}/id`, 'Duplicate mask target.');
      mask.add(key);
    });
  });
  return stack;
}
