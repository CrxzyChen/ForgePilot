import { ModelDocumentError } from '../contracts/model-error.ts';
type V2 = [number, number];
/** Deterministic polygon tessellation; indexes remain derived geometry details. */
export function triangulate(points: V2[], path: string): number[][] {
  const orient = (a: V2, b: V2, c: V2) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const extent = Math.max(...points.flat().map(Math.abs), 1);
  const epsilon = Number.EPSILON * extent * extent * 32;
  const on = (a: V2, b: V2, p: V2) =>
    Math.abs(orient(a, b, p)) <= epsilon &&
    p[0] >= Math.min(a[0], b[0]) &&
    p[0] <= Math.max(a[0], b[0]) &&
    p[1] >= Math.min(a[1], b[1]) &&
    p[1] <= Math.max(a[1], b[1]);
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= Math.sqrt(epsilon))
      throw new ModelDocumentError(
        'MODEL_OUTLINE_DEGENERATE',
        path,
        'Duplicate or numerically indistinguishable outline vertices.',
      );
  }
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    for (let j = i + 1; j < points.length; j++) {
      if (j === i + 1 || (i === 0 && j === points.length - 1)) continue;
      const c = points[j],
        d = points[(j + 1) % points.length];
      const abC = orient(a, b, c),
        abD = orient(a, b, d),
        cdA = orient(c, d, a),
        cdB = orient(c, d, b);
      if (
        (abC * abD < 0 && cdA * cdB < 0) ||
        on(a, b, c) ||
        on(a, b, d) ||
        on(c, d, a) ||
        on(c, d, b)
      )
        throw new ModelDocumentError(
          'MODEL_OUTLINE_INTERSECTION',
          path,
          'Self-intersecting or touching outline edges.',
        );
    }
  }
  let area = 0;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    area += a[0] * b[1] - b[0] * a[1];
  });
  if (Math.abs(area) <= epsilon)
    throw new ModelDocumentError(
      'MODEL_OUTLINE_DEGENERATE',
      path,
      'Outline has no stable area.',
    );
  const remaining = points.map((_, i) => i);
  if (area < 0) remaining.reverse();
  const triangles: number[][] = [];
  while (remaining.length > 3) {
    let clipped = false;
    for (let i = 0; i < remaining.length; i++) {
      const a = remaining[(i + remaining.length - 1) % remaining.length],
        b = remaining[i],
        c = remaining[(i + 1) % remaining.length];
      if (orient(points[a], points[b], points[c]) <= epsilon) continue;
      const occupied = remaining.some(
        (p) =>
          p !== a &&
          p !== b &&
          p !== c &&
          orient(points[a], points[b], points[p]) >= -epsilon &&
          orient(points[b], points[c], points[p]) >= -epsilon &&
          orient(points[c], points[a], points[p]) >= -epsilon,
      );
      if (occupied) continue;
      triangles.push([a, b, c]);
      remaining.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped)
      throw new ModelDocumentError(
        'MODEL_OUTLINE_DEGENERATE',
        path,
        'Outline cannot be robustly triangulated.',
      );
  }
  triangles.push([...remaining]);
  return triangles;
}
