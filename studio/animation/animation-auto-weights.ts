import { animationWorldMatrices, invertAnimationMatrix, transformAnimationPoint } from '../engine-math/animation-math.ts';
import { normalizeAnimationWeights } from './animation-weight-edit.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';

export type AutoWeightOptions = {
  skinId: string;
  vertexIds: string[];
  boneIds: string[];
  maxInfluences: number;
  distanceFloor: number;
};
const id = { type: 'string', minLength: 1, maxLength: 160 };
export const ANIMATION_AUTO_WEIGHTS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'skinId',
    'vertexIds',
    'boneIds',
    'maxInfluences',
    'distanceFloor',
  ],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    skinId: id,
    vertexIds: {
      type: 'array',
      minItems: 1,
      maxItems: 100000,
      uniqueItems: true,
      items: id,
    },
    boneIds: {
      type: 'array',
      minItems: 1,
      maxItems: 1024,
      uniqueItems: true,
      items: id,
    },
    maxInfluences: { type: 'integer', minimum: 1, maximum: 8 },
    distanceFloor: { type: 'number', exclusiveMinimum: 0 },
  },
};

function segmentDistance(
  p: AnimationVector3,
  a: AnimationVector3,
  b: AnimationVector3,
) {
  const delta = b.map((v, i) => v - a[i]);
  const length = Math.hypot(...delta);
  if (!length) return Math.hypot(...p.map((v, i) => v - a[i]));
  const unit = delta.map((v) => v / length);
  const t = Math.max(
    0,
    Math.min(
      length,
      p.reduce((sum, v, i) => sum + (v - a[i]) * unit[i], 0),
    ),
  );
  return Math.hypot(...p.map((v, i) => v - a[i] - unit[i] * t));
}

/** Deterministic inverse-square distance initialization; no heat/volume solver implied. */
export function autoAnimationWeights(
  source: AnimationSource,
  vertices: ReadonlyMap<string, AnimationVector3>,
  options: AutoWeightOptions,
) {
  const { skinId, vertexIds, boneIds, maxInfluences, distanceFloor } = options;
  if (
    !Number.isFinite(distanceFloor) ||
    distanceFloor <= 0 ||
    !Number.isInteger(maxInfluences) ||
    maxInfluences < 1 ||
    maxInfluences > 8 ||
    !vertexIds.length ||
    vertexIds.length > 100000 ||
    new Set(vertexIds).size !== vertexIds.length ||
    !boneIds.length ||
    boneIds.length > 1024 ||
    new Set(boneIds).size !== boneIds.length
  )
    throw Error('ANIMATION_AUTO_WEIGHT_ARGUMENT');
  const candidate = structuredClone(source),
    skin = candidate.skins.find((s) => s.id === skinId);
  if (!skin) throw Error('ANIMATION_WEIGHT_TARGET: unknown skin');
  const known = new Set(skin.bindings.map((b) => b.boneId));
  if (boneIds.some((id) => !known.has(id)))
    throw Error('ANIMATION_WEIGHT_TARGET: unbound bone');
  const skeleton = candidate.skeletons.find((s) => s.id === skin.skeletonId)!;
  const world = animationWorldMatrices(skeleton.bones),
    inverseMesh = invertAnimationMatrix(skin.bindMatrix);
  const origins = new Map(
    [...world].map(([id, matrix]) => [
      id,
      transformAnimationPoint(
        inverseMesh,
        transformAnimationPoint(matrix, [0, 0, 0]),
      ),
    ]),
  );
  const segments = boneIds.map((id) => {
    const a = origins.get(id)!;
    const ends = skeleton.bones
      .filter((b) => b.parentId === id)
      .map((b) => origins.get(b.id)!);
    return { id, a, ends: ends.length ? ends : [a] };
  });
  if (
    segments.reduce((sum, s) => sum + s.ends.length, 0) * vertexIds.length >
    5000000
  )
    throw Error(
      'ANIMATION_AUTO_WEIGHT_BUDGET: vertex/segment comparisons exceed limit',
    );
  const targets = new Map(skin.vertices.map((v) => [v.vertexId, v]));
  const reports = vertexIds.map((vertexId) => {
    const point = vertices.get(vertexId),
      target = targets.get(vertexId);
    if (
      !point ||
      !target ||
      point.length !== 3 ||
      point.some((v) => !Number.isFinite(v))
    )
      throw Error('ANIMATION_WEIGHT_TARGET: missing or invalid vertex');
    const distances = segments.map((s) => ({
      boneId: s.id,
      distance: Math.max(
        distanceFloor,
        Math.min(...s.ends.map((end) => segmentDistance(point, s.a, end))),
      ),
    }));
    if (distances.some((d) => !Number.isFinite(d.distance)))
      throw Error('ANIMATION_AUTO_WEIGHT_GEOMETRY: distance overflow');
    distances.sort(
      (a, b) =>
        a.distance - b.distance ||
        (a.boneId < b.boneId ? -1 : a.boneId > b.boneId ? 1 : 0),
    );
    const nearest = distances[0].distance;
    const weighted = distances.map((d) => ({
      boneId: d.boneId,
      weight: (nearest / d.distance) ** 2,
    }));
    // Only the selected strongest candidates enter the fixed-size normalization primitive.
    const selected = weighted.slice(0, maxInfluences);
    const total = weighted.reduce((sum, i) => sum + i.weight, 0);
    const removedWeightFraction =
      weighted.slice(maxInfluences).reduce((sum, i) => sum + i.weight, 0) /
      total;
    target.influences = normalizeAnimationWeights(
      selected,
      maxInfluences,
      known,
    ).influences;
    return {
      vertexId,
      nearestDistance: distances[0].distance,
      removedWeightFraction,
    };
  });
  return {
    source: parseAnimationSource(JSON.stringify(candidate)),
    reports,
    method:
      'inverse-square distance to rest-pose bone-to-child segments in mesh-local space; leaf joints are points',
  };
}
