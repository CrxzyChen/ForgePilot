import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/animation-blend-tree.schema.json' with { type: 'json' };
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
import { parseAnimationInstance } from './animation-instance.ts';
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationBlendTree } from './animation-blend-tree.ts';
export const ANIMATION_BLEND_TREE_SCHEMA = schema;
const validate = deferredSchemaValidator(() => new Ajv2020({ allErrors: true }).compile<AnimationBlendTree>(
  schema,
));
const fail = (path: string, message: string): never => {
  throw new AnimationSourceError([
    { code: 'ANIMATION_BLEND_TREE', path, message },
  ]);
};

/** Host admission only; renderer sampling never loads AJV or evaluates schemas. */
export function parseAnimationBlendTree(
  text: string,
  source: AnimationSource,
): AnimationBlendTree {
  if (Buffer.byteLength(text, 'utf8') > 2 * 1024 * 1024)
    fail('/', 'Blend tree exceeds 2 MiB.');
  let tree: unknown;
  try {
    tree = JSON.parse(text);
  } catch {
    fail('/', 'Invalid blend tree JSON.');
  }
  if (!validate.validate(tree))
    throw new AnimationSourceError(
      (validate.validate.errors ?? []).slice(0, 32).map((error) => ({
        code: 'ANIMATION_BLEND_TREE_SHAPE',
        path: animationDiagnosticPath(error),
        message: error.message ?? 'Invalid field.',
      })),
    );
  const nodes = new Map<string, number>(),
    instances = new Set<string>();
  let clock: number | undefined;
  tree.nodes.forEach((node, i) => {
    if (nodes.has(node.id)) fail(`/nodes/${i}/id`, 'Duplicate node identity.');
    nodes.set(node.id, i);
    if (node.kind === 'clip') {
      try {
        parseAnimationInstance(JSON.stringify(node.playback), source);
      } catch (error) {
        if (error instanceof AnimationSourceError)
          throw new AnimationSourceError(
            error.diagnostics.map((d) => ({
              ...d,
              path: `/nodes/${i}/playback${d.path}`,
            })),
          );
        throw error;
      }
      if (
        clock !== undefined &&
        clock !== node.playback.simulationTicksPerSecond
      )
        fail(
          `/nodes/${i}/playback/simulationTicksPerSecond`,
          'Leaf clock mismatch.',
        );
      clock = node.playback.simulationTicksPerSecond;
      if (instances.has(node.playback.instanceId))
        fail(
          `/nodes/${i}/playback/instanceId`,
          'Leaf instances must have distinct semantic IDs.',
        );
      instances.add(node.playback.instanceId);
    }
  });
  if (!nodes.has(tree.rootId)) fail('/rootId', 'Unknown root node.');
  tree.nodes.forEach((node, i) => {
    if (node.kind !== 'blend1d') return;
    const thresholds = new Set<number>();
    node.children.forEach((child, j) => {
      if (!nodes.has(child.nodeId))
        fail(`/nodes/${i}/children/${j}/nodeId`, 'Unknown child node.');
      if (thresholds.has(child.threshold))
        fail(`/nodes/${i}/children/${j}/threshold`, 'Duplicate threshold.');
      thresholds.add(child.threshold);
    });
    const sorted = node.children
      .map((child, j) => ({ ...child, j }))
      .sort((a, b) => a.threshold - b.threshold);
    sorted.slice(1).forEach((child, j) => {
      if (!Number.isFinite(child.threshold - sorted[j].threshold))
        fail(
          `/nodes/${i}/children/${child.j}/threshold`,
          'Threshold interval overflow.',
        );
    });
  });
  const visiting = new Set<string>(),
    depths = new Map<string, number>();
  const depth = (nodeId: string, edge: string): number => {
    if (visiting.has(nodeId)) fail(edge, 'Blend graph contains a cycle.');
    if (depths.has(nodeId)) return depths.get(nodeId)!;
    visiting.add(nodeId);
    const index = nodes.get(nodeId)!,
      node = tree.nodes[index];
    const value =
      node.kind === 'clip'
        ? 1
        : 1 +
          Math.max(
            ...node.children.map((child, j) =>
              depth(child.nodeId, `/nodes/${index}/children/${j}/nodeId`),
            ),
          );
    visiting.delete(nodeId);
    if (value > 16) fail(`/nodes/${index}`, 'Blend graph exceeds depth 16.');
    depths.set(nodeId, value);
    return value;
  };
  for (const node of tree.nodes) depth(node.id, '/rootId');
  return tree;
}
