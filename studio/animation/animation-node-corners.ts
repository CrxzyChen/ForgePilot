import { invertAnimationMatrix, transformAnimationPoint } from '../engine-math/animation-math.ts';
import type { AnimationMatrix, AnimationVector3 } from '../contracts/animation-bindings.ts';

/** Convert model-space corners to drawable-space frames; no skin or joint palette. */
export function transformAnimationNodeCorners(
  input: Uint8Array,
  matrix: AnimationMatrix,
) {
  if (!input.length || input.length % 128 || input.length / 128 > 1000000)
    throw Error('ANIMATION_NODE_CORNER_BUDGET');
  const inverse = invertAnimationMatrix(matrix, '/nodeMatrix');
  const determinant =
    matrix[0] * (matrix[5] * matrix[10] - matrix[9] * matrix[6]) -
    matrix[4] * (matrix[1] * matrix[10] - matrix[9] * matrix[2]) +
    matrix[8] * (matrix[1] * matrix[6] - matrix[5] * matrix[2]);
  const direction = (
    m: readonly number[],
    v: readonly number[],
    transpose = false,
  ) =>
    [0, 1, 2].map((a) =>
      transpose
        ? m[a * 4] * v[0] + m[a * 4 + 1] * v[1] + m[a * 4 + 2] * v[2]
        : m[a] * v[0] + m[a + 4] * v[1] + m[a + 8] * v[2],
    );
  const normalize = (v: number[]) => {
    const n = Math.hypot(...v);
    if (!Number.isFinite(n) || n < 1e-12)
      throw Error('ANIMATION_NODE_DIRECTION');
    return v.map((x) => x / n);
  };
  const read = new DataView(input.buffer, input.byteOffset, input.byteLength),
    output = new Float32Array(input.length / 8);
  for (let i = 0; i < input.length / 128; i++) {
    const vector = (offset: number) =>
      [0, 1, 2].map((a) =>
        read.getFloat32(i * 128 + offset + a * 4, true),
      ) as AnimationVector3;
    const position = transformAnimationPoint(matrix, vector(0));
    const normal = normalize(direction(inverse, vector(16), true));
    const tangent = direction(matrix, vector(32)),
      dot = tangent.reduce((s, x, a) => s + x * normal[a], 0);
    const t = normalize(tangent.map((x, a) => x - dot * normal[a]));
    const outline = normalize(direction(inverse, vector(48), true));
    const hand = read.getFloat32(i * 128 + 44, true);
    if (Math.abs(hand) !== 1) throw Error('ANIMATION_NODE_TANGENT');
    output.set(
      [
        ...position,
        1,
        ...normal,
        1,
        ...t,
        hand * Math.sign(determinant),
        ...outline,
        0,
      ],
      i * 16,
    );
  }
  if (output.some((x) => !Number.isFinite(x)))
    throw Error('ANIMATION_NODE_NONFINITE');
  return output;
}
