import { normalizeAnimationWeights } from './animation-weight-normalization.ts';
export { normalizeAnimationWeights } from './animation-weight-normalization.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';

type Influence = { boneId: string; weight: number };
export type AnimationWeightEdit =
  | {
      kind: 'weights.set';
      vertexId: string;
      influences: Influence[];
      maxInfluences: number;
    }
  | { kind: 'weights.normalize'; vertexIds: string[]; maxInfluences: number }
  | {
      kind: 'weights.mirror';
      vertexMap: { fromVertexId: string; toVertexId: string }[];
      boneMap: { fromBoneId: string; toBoneId: string }[];
      maxInfluences: number;
    };
const id = { type: 'string', minLength: 1, maxLength: 160 };
const object = (
  properties: Record<
    string,
    import('../contracts/commands/json.ts').JsonSchemaDocument
  >,
) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const maxInfluences = { type: 'integer', minimum: 1, maximum: 8 };
export const ANIMATION_WEIGHT_EDIT_SCHEMA = object({
  path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
  expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
  skinId: id,
  edits: {
    type: 'array',
    minItems: 1,
    maxItems: 256,
    items: {
      oneOf: [
        object({
          kind: { const: 'weights.mirror' },
          vertexMap: {
            type: 'array',
            minItems: 1,
            maxItems: 100000,
            items: object({ fromVertexId: id, toVertexId: id }),
          },
          boneMap: {
            type: 'array',
            minItems: 1,
            maxItems: 16384,
            items: object({ fromBoneId: id, toBoneId: id }),
          },
          maxInfluences,
        }),
        object({
          kind: { const: 'weights.set' },
          vertexId: id,
          influences: {
            type: 'array',
            minItems: 1,
            maxItems: 128,
            items: object({
              boneId: id,
              weight: { type: 'number', minimum: 0, maximum: 1 },
            }),
          },
          maxInfluences,
        }),
        object({
          kind: { const: 'weights.normalize' },
          vertexIds: {
            type: 'array',
            minItems: 1,
            maxItems: 100000,
            uniqueItems: true,
            items: id,
          },
          maxInfluences,
        }),
      ],
    },
  },
});

export function editAnimationWeights(
  source: AnimationSource,
  skinId: string,
  edits: AnimationWeightEdit[],
) {
  if (!edits.length || edits.length > 256)
    throw Error('ANIMATION_WEIGHT_BUDGET');
  const candidate = structuredClone(source);
  const skin = candidate.skins.find((s) => s.id === skinId);
  if (!skin) throw Error('ANIMATION_WEIGHT_TARGET: unknown skin');
  const known = new Set(skin.bindings.map((b) => b.boneId));
  const vertices = new Map(skin.vertices.map((v) => [v.vertexId, v]));
  const reports: {
    vertexId: string;
    removedBoneIds: string[];
    removedWeightFraction: number;
  }[] = [];
  let visits = 0;
  for (const edit of edits) {
    if (edit.kind === 'weights.mirror') {
      if (!edit.vertexMap.length || (visits += edit.vertexMap.length) > 100000)
        throw Error('ANIMATION_WEIGHT_BUDGET');
      const bones = new Map(
        edit.boneMap.map((m) => [m.fromBoneId, m.toBoneId]),
      );
      if (
        !bones.size ||
        bones.size !== edit.boneMap.length ||
        new Set(bones.values()).size !== bones.size ||
        [...bones].some(([from, to]) => !known.has(from) || !known.has(to)) ||
        new Set(edit.vertexMap.map((m) => m.fromVertexId)).size !==
          edit.vertexMap.length ||
        new Set(edit.vertexMap.map((m) => m.toVertexId)).size !==
          edit.vertexMap.length
      )
        throw Error(
          'ANIMATION_WEIGHT_MAPPING: expected known one-to-one vertex and bone mappings',
        );
      // Stage every destination before writing any: left/right swaps are simultaneous.
      const staged = edit.vertexMap.map(({ fromVertexId, toVertexId }) => {
        const from = vertices.get(fromVertexId),
          to = vertices.get(toVertexId);
        if (!from || !to)
          throw Error('ANIMATION_WEIGHT_TARGET: unknown mirror vertex');
        const mapped = from.influences.map((i) => {
          const boneId = bones.get(i.boneId);
          if (!boneId)
            throw Error(
              'ANIMATION_WEIGHT_MAPPING: missing source bone ' + i.boneId,
            );
          return { boneId, weight: i.weight };
        });
        return {
          vertex: to,
          result: normalizeAnimationWeights(mapped, edit.maxInfluences, known),
        };
      });
      for (const { vertex, result } of staged) {
        vertex.influences = result.influences;
        reports.push({
          vertexId: vertex.vertexId,
          removedBoneIds: result.removedBoneIds,
          removedWeightFraction: result.removedWeightFraction,
        });
      }
      continue;
    }
    const ids = edit.kind === 'weights.set' ? [edit.vertexId] : edit.vertexIds;
    if (
      !ids.length ||
      new Set(ids).size !== ids.length ||
      (visits += ids.length) > 100000
    )
      throw Error(
        'ANIMATION_WEIGHT_BUDGET: empty, duplicate or excessive vertex selection',
      );
    for (const vertexId of ids) {
      const vertex = vertices.get(vertexId);
      if (!vertex)
        throw Error('ANIMATION_WEIGHT_TARGET: unknown vertex ' + vertexId);
      const result = normalizeAnimationWeights(
        edit.kind === 'weights.set' ? edit.influences : vertex.influences,
        edit.maxInfluences,
        known,
      );
      vertex.influences = result.influences;
      reports.push({
        vertexId,
        removedBoneIds: result.removedBoneIds,
        removedWeightFraction: result.removedWeightFraction,
      });
    }
  }
  return { source: parseAnimationSource(JSON.stringify(candidate)), reports };
}
