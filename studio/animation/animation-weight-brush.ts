import { normalizeAnimationWeights } from './animation-weight-normalization.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';
export type WeightBrushOptions = {
  skinId: string;
  boneId: string;
  fallbackBoneId: string | null;
  vertexIds: string[];
  targetWeight: number;
  strength: number;
  hardness: number;
  radius: number;
  maxInfluences: number;
  centers: AnimationVector3[];
  /** Frozen semantic selection per dab, e.g. visibility at the time of painting. */
  centerVertexIds?: string[][];
};
const id = { type: 'string', minLength: 1, maxLength: 160 };
const unit = { type: 'number', minimum: 0, maximum: 1 };
export const ANIMATION_WEIGHT_BRUSH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'skinId',
    'boneId',
    'fallbackBoneId',
    'vertexIds',
    'targetWeight',
    'strength',
    'hardness',
    'radius',
    'maxInfluences',
    'centers',
  ],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    skinId: id,
    boneId: id,
    fallbackBoneId: { anyOf: [id, { type: 'null' }] },
    vertexIds: {
      type: 'array',
      minItems: 1,
      maxItems: 100000,
      uniqueItems: true,
      items: id,
    },
    targetWeight: unit,
    strength: unit,
    hardness: unit,
    radius: { type: 'number', exclusiveMinimum: 0 },
    maxInfluences: { type: 'integer', minimum: 1, maximum: 8 },
    centerVertexIds: {
      type: 'array',
      minItems: 1,
      maxItems: 256,
      items: { type: 'array', maxItems: 100000, uniqueItems: true, items: id },
    },
    centers: {
      type: 'array',
      minItems: 1,
      maxItems: 256,
      items: {
        type: 'array',
        minItems: 3,
        maxItems: 3,
        items: { type: 'number' },
      },
    },
  },
};

/** Ordered mesh-local spherical dabs. Weight on other bones is redistributed proportionally. */
export function brushAnimationWeights(
  source: AnimationSource,
  vertices: ReadonlyMap<string, AnimationVector3>,
  options: WeightBrushOptions,
) {
  const {
    boneId,
    fallbackBoneId,
    vertexIds,
    radius,
    hardness,
    strength,
    targetWeight,
    centers,
    maxInfluences,
  } = options;
  if (
    [hardness, strength, targetWeight].some(
      (v) => !Number.isFinite(v) || v < 0 || v > 1,
    ) ||
    !Number.isFinite(radius) ||
    radius <= 0 ||
    !Number.isInteger(maxInfluences) ||
    maxInfluences < 1 ||
    maxInfluences > 8 ||
    !vertexIds.length ||
    vertexIds.length > 100000 ||
    new Set(vertexIds).size !== vertexIds.length ||
    !centers.length ||
    centers.length > 256 ||
    centers.some((c) => c.length !== 3 || c.some((v) => !Number.isFinite(v))) ||
    centers.length * vertexIds.length > 5000000
  )
    throw Error(
      'ANIMATION_WEIGHT_BRUSH_ARGUMENT: invalid parameters or stroke budget',
    );
  const candidate = structuredClone(source),
    skin = candidate.skins.find((s) => s.id === options.skinId);
  if (!skin) throw Error('ANIMATION_WEIGHT_TARGET: unknown skin');
  const allowed = new Set(vertexIds);
  const masks = options.centerVertexIds?.map((ids) => new Set(ids));
  if (
    options.centerVertexIds &&
    (options.centerVertexIds.length !== centers.length ||
      options.centerVertexIds.some(
        (ids, i) =>
          ids.length !== masks![i].size || ids.some((id) => !allowed.has(id)),
      ))
  )
    throw Error(
      'ANIMATION_WEIGHT_BRUSH_ARGUMENT: invalid per-dab vertex masks',
    );
  const known = new Set(skin.bindings.map((b) => b.boneId));
  if (
    !known.has(boneId) ||
    (fallbackBoneId !== null &&
      (!known.has(fallbackBoneId) || fallbackBoneId === boneId))
  )
    throw Error('ANIMATION_WEIGHT_TARGET: invalid brush or fallback bone');
  const byId = new Map(skin.vertices.map((v) => [v.vertexId, v]));
  const targets = vertexIds.map((id) => {
    const vertex = byId.get(id),
      position = vertices.get(id);
    if (!vertex || !position || position.some((v) => !Number.isFinite(v)))
      throw Error('ANIMATION_WEIGHT_TARGET: unknown or invalid brush vertex');
    return { vertex, position };
  });
  const changed = new Map<
    string,
    {
      vertexId: string;
      requestedWeight: number;
      resultingWeight: number;
      removedWeightFraction: number;
    }
  >();
  for (const [index, center] of centers.entries())
    for (const { vertex, position } of targets) {
      if (masks && !masks[index].has(vertex.vertexId)) continue;
      const distance = Math.hypot(...position.map((v, i) => v - center[i]));
      if (distance >= radius || strength === 0) continue;
      const t =
        hardness === 1
          ? 0
          : Math.max(0, (distance / radius - hardness) / (1 - hardness));
      const alpha = strength * (1 - t * t * (3 - 2 * t));
      const old =
        vertex.influences.find((i) => i.boneId === boneId)?.weight ?? 0;
      const desired = old + (targetWeight - old) * alpha;
      if (desired === old) continue;
      const others = vertex.influences.filter(
        (i) => i.boneId !== boneId && i.weight > 0,
      );
      const total = others.reduce((sum, i) => sum + i.weight, 0);
      if (desired < 1 && !total) {
        if (!fallbackBoneId)
          throw Error(
            'ANIMATION_WEIGHT_FALLBACK_REQUIRED: lowering sole influence requires explicit fallback',
          );
        others.push({ boneId: fallbackBoneId, weight: 1 });
      }
      const values = others.map((i) => ({
        boneId: i.boneId,
        weight: ((1 - desired) * i.weight) / (total || 1),
      }));
      values.push({ boneId, weight: desired });
      const result = normalizeAnimationWeights(values, maxInfluences, known);
      vertex.influences = result.influences;
      changed.set(vertex.vertexId, {
        vertexId: vertex.vertexId,
        requestedWeight: desired,
        resultingWeight:
          vertex.influences.find((i) => i.boneId === boneId)?.weight ?? 0,
        removedWeightFraction: result.removedWeightFraction,
      });
    }
  return {
    source: candidate,
    reports: [...changed.values()],
    scope:
      'Ordered spherical dabs in mesh-local rest geometry; explicit vertex mask. Visibility/surface picking is supplied by the editor, not inferred here.',
  };
}
