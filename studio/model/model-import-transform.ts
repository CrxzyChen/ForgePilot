import { composeModelMatrix } from './model-geometry.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Lossless local TRS for Inspector fields. Never silently discard shear or reflection. */
export function decomposeImportedTransform(matrix: number[]) {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_IMPORT_TRANSFORM_UNREPRESENTABLE',
      '/transform',
      message,
    );
  };
  if (matrix.length !== 16 || matrix.some((value) => !Number.isFinite(value)))
    fail('Expected sixteen finite matrix values.');
  if (
    matrix[3] !== 0 ||
    matrix[7] !== 0 ||
    matrix[11] !== 0 ||
    matrix[15] !== 1
  )
    fail('Expected an affine matrix.');
  const scale = [0, 4, 8].map((offset) =>
    Math.hypot(...matrix.slice(offset, offset + 3)),
  );
  if (scale.some((value) => value < 1e-12))
    fail('Singular transform cannot be edited as TRS.');
  const determinant =
    matrix[0] * (matrix[5] * matrix[10] - matrix[9] * matrix[6]) -
    matrix[4] * (matrix[1] * matrix[10] - matrix[9] * matrix[2]) +
    matrix[8] * (matrix[1] * matrix[6] - matrix[5] * matrix[2]);
  if (determinant < 0) scale[0] = -scale[0];
  const columns = [0, 4, 8].map((offset, axis) =>
    matrix.slice(offset, offset + 3).map((value) => value / scale[axis]),
  );
  for (const [a, b] of [
    [0, 1],
    [0, 2],
    [1, 2],
  ])
    if (
      Math.abs(
        columns[a].reduce(
          (sum, value, index) => sum + value * columns[b][index],
          0,
        ),
      ) > 1e-8
    )
      fail('Transform has shear and cannot be edited as TRS.');
  const [[m11, m21, m31], [m12, m22, m32], [m13, m23, m33]] = columns;
  let x: number, y: number, z: number, w: number;
  const trace = m11 + m22 + m33;
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    w = s / 4;
    x = (m32 - m23) / s;
    y = (m13 - m31) / s;
    z = (m21 - m12) / s;
  } else if (m11 > m22 && m11 > m33) {
    const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
    w = (m32 - m23) / s;
    x = s / 4;
    y = (m12 + m21) / s;
    z = (m13 + m31) / s;
  } else if (m22 > m33) {
    const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
    w = (m13 - m31) / s;
    x = (m12 + m21) / s;
    y = s / 4;
    z = (m23 + m32) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
    w = (m21 - m12) / s;
    x = (m13 + m31) / s;
    y = (m23 + m32) / s;
    z = s / 4;
  }
  const length = Math.hypot(x, y, z, w);
  const rotation = [x, y, z, w].map((value) => value / length);
  const translation = matrix.slice(12, 15);
  const restored = composeModelMatrix(translation, rotation, scale);
  if (
    restored.some(
      (value, index) =>
        !Number.isFinite(value) ||
        Math.abs(value - matrix[index]) >
          1e-8 * Math.max(1, Math.abs(matrix[index])),
    )
  )
    fail('Transform cannot round-trip without loss.');
  return { translation, rotation, scale };
}
