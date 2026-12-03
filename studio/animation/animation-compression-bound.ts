import type { AnimationTrack } from '../contracts/animation-source.ts';
type Curve = number[][];
const lerp = (a: number[], b: number[], t: number) =>
  a.map((v, i) => v + (b[i] - v) * t);
function split(p: Curve, t: number): [Curve, Curve] {
  const a = lerp(p[0], p[1], t),
    b = lerp(p[1], p[2], t),
    c = lerp(p[2], p[3], t);
  const d = lerp(a, b, t),
    e = lerp(b, c, t),
    f = lerp(d, e, t);
  return [
    [p[0], a, d, f],
    [f, e, c, p[3]],
  ];
}
function curve(track: AnimationTrack, index: number): Curve {
  const a = track.keys[index],
    b = track.keys[index + 1],
    span = b.tick - a.tick;
  return [
    a.value,
    a.value.map((v, i) => v + (a.outTangent![i] * span) / 3),
    b.value.map((v, i) => v - (b.inTangent![i] * span) / 3),
    b.value,
  ];
}

/** Bernstein convex-hull bound on vector differences and normalized quaternion angles.
 * Keys in candidate must be a subset of original; surviving Hermite handles stay intact.
 * Subdivision only tightens the bound, never substitutes finite sampling for it.
 */
export function cubicCompressionBound(
  original: AnimationTrack,
  candidate: AnimationTrack,
  tolerance: number,
  charge: () => void,
) {
  if (
    original.interpolation !== 'CUBICSPLINE' ||
    candidate.interpolation !== 'CUBICSPLINE'
  )
    throw new Error('ANIMATION_COMPRESSION_BOUND: cubic tracks required');
  const normLower = (p: Curve) =>
    Math.hypot(
      ...p[0].map((_, axis) => {
        const low = Math.min(...p.map((v) => v[axis])),
          high = Math.max(...p.map((v) => v[axis]));
        return low > 0 ? low : high < 0 ? -high : 0;
      }),
    );
  const rotation = original.path === 'rotation';
  const upper = (
    originalCurve: Curve,
    candidateCurve: Curve,
    depth: number,
  ): number => {
    charge();
    const p = originalCurve.map((v, j) =>
      v.map((n, axis) => n - candidateCurve[j][axis]),
    );
    const difference = Math.max(...p.map((v) => Math.hypot(...v)));
    // Identical polynomials introduce no new normalization behavior.
    if (difference === 0) return 0;
    const minimumNorm = rotation
      ? Math.min(normLower(originalCurve), normLower(candidateCurve))
      : 1;
    // ||normalize(a)-normalize(b)|| <= 2||a-b||/min(||a||,||b||).
    // Chord-to-angle conversion is conservative, with antipodal rotations equivalent.
    const bound = !rotation
      ? difference
      : minimumNorm <= 1e-12
        ? Infinity
        : Math.min(
            Math.PI,
            4 * Math.asin(Math.min(1, difference / minimumNorm)),
          );
    if (
      bound <= tolerance ||
      depth === 12 ||
      (!rotation &&
        Math.max(Math.hypot(...p[0]), Math.hypot(...p[3])) > tolerance)
    )
      return bound;
    const [a, b] = split(originalCurve, 0.5),
      [c, d] = split(candidateCurve, 0.5);
    const first = upper(a, c, depth + 1);
    if (first > tolerance) return first;
    return Math.max(first, upper(b, d, depth + 1));
  };
  let maximum = 0,
    candidateIndex = 0;
  for (let i = 0; i < original.keys.length - 1; i++) {
    charge();
    const start = original.keys[i].tick,
      end = original.keys[i + 1].tick;
    while (
      candidateIndex + 1 < candidate.keys.length - 1 &&
      candidate.keys[candidateIndex + 1].tick <= start
    )
      candidateIndex++;
    const a = candidate.keys[candidateIndex],
      b = candidate.keys[candidateIndex + 1];
    const from = (start - a.tick) / (b.tick - a.tick),
      to = (end - a.tick) / (b.tick - a.tick);
    let restricted = curve(candidate, candidateIndex);
    if (to < 1) restricted = split(restricted, to)[0];
    if (from > 0) restricted = split(restricted, from / to)[1];
    const baseline = curve(original, i);
    maximum = Math.max(maximum, upper(baseline, restricted, 0));
    if (maximum > tolerance) return maximum;
  }
  return maximum;
}
