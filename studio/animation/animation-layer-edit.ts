import schema from '../../schemas/animation-layer-stack.schema.json' with { type: 'json' };
import { ANIMATION_LAYER_STACK_PREVIEW_SCHEMA, previewAnimationLayerStack } from './animation-layer-stack-authoring.ts';
import { parseAnimationLayerStack } from './animation-layer-stack-parser.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import type { AnimationLayerStack } from './animation-layer-stack.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
const action = (
  kind: string,
  fields: Record<
    string,
    import('../contracts/commands/json.ts').JsonSchemaDocument
  >,
) => ({
  type: 'object',
  additionalProperties: false,
  required: ['kind', ...Object.keys(fields)],
  properties: { kind: { const: kind }, ...fields },
});
const inline = (value: unknown) =>
  JSON.parse(
    JSON.stringify(value, (_key, v) =>
      v?.$ref === '#/$defs/tree'
        ? schema.$defs.tree
        : v?.$ref === '#/$defs/instance'
          ? schema.$defs.instance
          : v,
    ),
  );
const p = ANIMATION_LAYER_STACK_PREVIEW_SCHEMA.properties;
export const ANIMATION_LAYER_EDIT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'stackPath',
    'expectedStackHash',
    'edits',
  ],
  properties: {
    path: p.path,
    expectedSourceHash: p.expectedSourceHash,
    stackPath: p.stackPath,
    expectedStackHash: p.expectedSourceHash,
    edits: {
      type: 'array',
      minItems: 1,
      maxItems: 256,
      items: {
        oneOf: [
          action('tree.upsert', {
            tree: inline(schema.properties.trees.items),
          }),
          action('tree.remove', { id: schema.properties.id }),
          action('layer.upsert', {
            layer: inline(schema.properties.layers.items),
          }),
          action('layer.remove', { id: schema.properties.id }),
          action('base.set', { treeId: schema.properties.baseTreeId }),
          action('layers.order', {
            ids: {
              type: 'array',
              maxItems: 32,
              uniqueItems: true,
              items: schema.properties.id,
            },
          }),
        ],
      },
    },
  },
};
export type AnimationLayerEdit =
  | { kind: 'tree.upsert'; tree: AnimationLayerStack['trees'][number] }
  | { kind: 'tree.remove'; id: string }
  | { kind: 'layer.upsert'; layer: AnimationLayerStack['layers'][number] }
  | { kind: 'layer.remove'; id: string }
  | { kind: 'base.set'; treeId: string }
  | { kind: 'layers.order'; ids: string[] };
export function editAnimationLayers(
  stack: AnimationLayerStack,
  source: AnimationSource,
  edits: AnimationLayerEdit[],
) {
  if (!edits.length || edits.length > 256)
    throw Error('ANIMATION_LAYER_EDIT_BUDGET');
  const result = structuredClone(stack);
  const upsert = <T extends { id: string }>(items: T[], value: T) => {
    const index = items.findIndex((i) => i.id === value.id);
    if (index < 0) items.push(structuredClone(value));
    else items[index] = structuredClone(value);
  };
  const remove = <T extends { id: string }>(items: T[], id: string) => {
    const index = items.findIndex((i) => i.id === id);
    if (index < 0) throw Error('ANIMATION_LAYER_EDIT_TARGET: ' + id);
    items.splice(index, 1);
  };
  for (const edit of edits)
    switch (edit.kind) {
      case 'tree.upsert':
        upsert(result.trees, edit.tree);
        break;
      case 'tree.remove':
        remove(result.trees, edit.id);
        break;
      case 'layer.upsert':
        upsert(result.layers, edit.layer);
        break;
      case 'layer.remove':
        remove(result.layers, edit.id);
        break;
      case 'base.set':
        result.baseTreeId = edit.treeId;
        break;
      case 'layers.order': {
        const layers = new Map(result.layers.map((l) => [l.id, l]));
        if (
          edit.ids.length !== layers.size ||
          new Set(edit.ids).size !== layers.size ||
          edit.ids.some((id) => !layers.has(id))
        )
          throw Error(
            'ANIMATION_LAYER_ORDER: every layer ID is required exactly once',
          );
        result.layers = edit.ids.map((id) => layers.get(id)!);
        break;
      }
      default:
        throw Error('ANIMATION_LAYER_EDIT_KIND');
    }
  return parseAnimationLayerStack(JSON.stringify(result), source);
}
export function previewAnimationLayerEdit(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  const args = input as {
    path: string;
    expectedSourceHash: string;
    stackPath: string;
    expectedStackHash: string;
    edits: AnimationLayerEdit[];
  };
  const file = read(args.path),
    definition = read(args.stackPath);
  if (
    !file ||
    file.hash !== args.expectedSourceHash ||
    !definition ||
    definition.hash !== args.expectedStackHash
  )
    throw Error('ANIMATION_LAYER_EDIT_STALE');
  const source = parseAnimationSource(file.source);
  const stack = editAnimationLayers(
    parseAnimationLayerStack(definition.source, source),
    source,
    args.edits,
  );
  return previewAnimationLayerStack(
    {
      path: args.path,
      expectedSourceHash: args.expectedSourceHash,
      stackPath: args.stackPath,
      expectedStackHash: args.expectedStackHash,
      stack,
    },
    read,
  );
}
