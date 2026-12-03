import type { AnimationMorphSet } from './animation-morph.ts';
import { invertAnimationMatrix } from '../engine-math/animation-math.ts';
import type { AnimationMatrix } from '../contracts/animation-bindings.ts';
/** Compile admitted sparse deltas once. Render corners may repeat a semantic
 * vertex ID with different normals/tangents; never collapse those seam corners. */
export function compileAnimationMorphGpuInput(
  set: AnimationMorphSet,
  partTransform?: readonly number[],
) {
  if (partTransform && partTransform.length !== 16)
    throw Error('ANIMATION_MORPH_GPU_TRANSFORM');
  const matrix = partTransform ? ([...partTransform] as AnimationMatrix) : null;
  const inverse = matrix
    ? invertAnimationMatrix(matrix, '/morph/partTransform')
    : null;
  const direction = (
    m: readonly number[],
    v: readonly number[],
    transpose = false,
  ) =>
    [0, 1, 2].map((i) =>
      transpose
        ? m[i * 4] * v[0] + m[i * 4 + 1] * v[1] + m[i * 4 + 2] * v[2]
        : m[i] * v[0] + m[i + 4] * v[1] + m[i + 8] * v[2],
    );
  const targets = structuredClone(set.targets)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((t) => ({
      ...t,
      byVertex: new Map(t.deltas.map((d) => [d.vertexId, d])),
    }));
  const known = new Set(targets.map((t) => t.id));
  const normalize = (v: number[]) => {
    const length = Math.hypot(...v);
    if (!Number.isFinite(length) || length < 1e-12)
      throw Error('ANIMATION_MORPH_GPU_DIRECTION');
    return v.map((n) => n / length);
  };
  return (
    base: Uint8Array,
    vertexIds: readonly string[],
    weights: Readonly<Record<string, number>>,
  ) => {
    if (
      !vertexIds.length ||
      vertexIds.length > 1000000 ||
      base.length !== vertexIds.length * 128
    )
      throw Error('ANIMATION_MORPH_GPU_MAPPING');
    for (const [id, w] of Object.entries(weights))
      if (!known.has(id) || !Number.isFinite(w) || Math.abs(w) > 1e6)
        throw Error('ANIMATION_MORPH_GPU_WEIGHT');
    const output = base.slice(),
      view = new DataView(output.buffer, output.byteOffset, output.byteLength);
    for (let i = 0; i < vertexIds.length; i++) {
      const read = (offset: number) =>
        [0, 1, 2].map((a) => view.getFloat32(i * 128 + offset + a * 4, true));
      const position = read(0),
        hand = view.getFloat32(i * 128 + 44, true);
      let normal = read(16),
        tangent = read(32),
        outline = read(48);
      if (
        Math.abs(hand) !== 1 ||
        [...position, ...normal, ...tangent, ...outline].some(
          (n) => !Number.isFinite(n),
        )
      )
        throw Error('ANIMATION_MORPH_GPU_BASE');
      // Published corners already contain the part hierarchy transform. Restore
      // local direction magnitudes before adding authored local-space deltas.
      if (matrix && inverse) {
        normal = normalize(direction(matrix, normal, true));
        outline = normalize(direction(matrix, outline, true));
        tangent = normalize(direction(inverse, tangent));
      }
      for (const target of targets) {
        const weight = weights[target.id] ?? target.defaultWeight;
        if (!Number.isFinite(weight) || Math.abs(weight) > 1e6)
          throw Error('ANIMATION_MORPH_GPU_WEIGHT');
        const delta = target.byVertex.get(vertexIds[i]);
        if (!delta) continue;
        const offset = matrix
          ? direction(matrix, delta.position)
          : delta.position;
        for (let a = 0; a < 3; a++) {
          position[a] += offset[a] * weight;
          if (delta.normal) {
            normal[a] += delta.normal[a] * weight;
            outline[a] += delta.normal[a] * weight;
          }
          if (delta.tangent) tangent[a] += delta.tangent[a] * weight;
        }
      }
      if (matrix && inverse) {
        normal = direction(inverse, normal, true);
        outline = direction(inverse, outline, true);
        tangent = direction(matrix, tangent);
      }
      const n = normalize(normal),
        o = normalize(outline),
        dot = tangent.reduce((s, v, a) => s + v * n[a], 0),
        t = normalize(tangent.map((v, a) => v - dot * n[a]));
      for (const [offset, values] of [
        [0, position],
        [16, n],
        [32, t],
        [48, o],
      ] as const)
        values.forEach((value, a) => {
          if (!Number.isFinite(Math.fround(value)))
            throw Error('ANIMATION_MORPH_GPU_NONFINITE');
          view.setFloat32(i * 128 + offset + a * 4, value, true);
        });
    }
    return output;
  };
}
