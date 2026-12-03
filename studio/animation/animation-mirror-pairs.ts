import type { AnimationVector3 } from '../contracts/animation-bindings.ts';

export type AnimationMirrorPlane = {
  axis: 'x' | 'y' | 'z';
  offset: number;
  tolerance: number;
  direction: 'positive-to-negative' | 'negative-to-positive';
};
/** Pair authoring vertices in mesh-local space. Ambiguity is never resolved by array order. */
export function animationMirrorPairs(
  vertices: ReadonlyMap<string, AnimationVector3>,
  plane: AnimationMirrorPlane,
) {
  const axis = ['x', 'y', 'z'].indexOf(plane.axis);
  if (
    axis < 0 ||
    !Number.isFinite(plane.offset) ||
    !Number.isFinite(plane.tolerance) ||
    plane.tolerance <= 0 ||
    !['positive-to-negative', 'negative-to-positive'].includes(
      plane.direction,
    ) ||
    vertices.size > 100000
  )
    throw Error('ANIMATION_MIRROR_ARGUMENT: invalid plane or vertex budget');
  const sign = plane.direction === 'positive-to-negative' ? 1 : -1;
  const grid = new Map<string, { id: string; point: AnimationVector3 }[]>();
  const cell = (point: AnimationVector3) =>
    point.map((v) => Math.floor(v / plane.tolerance));
  for (const [id, point] of vertices) {
    if (
      point.length !== 3 ||
      point.some((v) => !Number.isFinite(v)) ||
      cell(point).some((v) => !Number.isSafeInteger(v))
    )
      throw Error(
        'ANIMATION_MIRROR_ARGUMENT: invalid position or excessive precision',
      );
    if ((point[axis] - plane.offset) * sign > plane.tolerance) continue;
    const key = cell(point).join(',');
    const bucket = grid.get(key) ?? [];
    bucket.push({ id, point });
    grid.set(key, bucket);
  }
  const pairs: { fromVertexId: string; toVertexId: string }[] = [];
  const unmatched: string[] = [],
    ambiguous: { vertexId: string; candidates: string[] }[] = [];
  let comparisons = 0;
  for (const [id, point] of [...vertices].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    const side = (point[axis] - plane.offset) * sign;
    if (side < -plane.tolerance) continue;
    if (Math.abs(side) <= plane.tolerance) {
      pairs.push({ fromVertexId: id, toVertexId: id });
      continue;
    }
    const reflected = [...point] as AnimationVector3;
    reflected[axis] = 2 * plane.offset - point[axis];
    const c = cell(reflected),
      matches: string[] = [];
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++) {
          for (const candidate of grid.get(
            [c[0] + x, c[1] + y, c[2] + z].join(','),
          ) ?? []) {
            if (++comparisons > 2000000)
              throw Error('ANIMATION_MIRROR_BUDGET: ambiguous/dense geometry');
            if (
              Math.hypot(...candidate.point.map((v, i) => v - reflected[i])) <=
              plane.tolerance
            )
              matches.push(candidate.id);
          }
        }
    matches.sort();
    if (!matches.length) unmatched.push(id);
    else if (matches.length > 1)
      ambiguous.push({ vertexId: id, candidates: matches });
    else pairs.push({ fromVertexId: id, toVertexId: matches[0] });
  }
  // Multiple source vertices can each have a unique candidate but collide at the destination.
  const counts = new Map<string, number>();
  for (const pair of pairs)
    counts.set(pair.toVertexId, (counts.get(pair.toVertexId) ?? 0) + 1);
  const vertexMap = pairs.filter((p) => {
    if (counts.get(p.toVertexId) === 1) return true;
    ambiguous.push({ vertexId: p.fromVertexId, candidates: [p.toVertexId] });
    return false;
  });
  return {
    vertexMap,
    unmatched,
    ambiguous,
    complete: !unmatched.length && !ambiguous.length,
    scope:
      'Mesh-local geometric pairing only. Center-plane vertices map to themselves. Bone correspondence must be supplied explicitly; seam duplicates require manual resolution.',
  };
}
