import { ProjectError } from '../contracts/project.ts';

/** Derived once per changed camera, not per drawable or frame. Column-major 2x2. */
export function cameraViewBasis2d(
  matrix: readonly number[],
): readonly [number, number, number, number] {
  const fail = (): never => {
    throw new ProjectError(
      'NATIVE_CAMERA_MATRIX_INVALID',
      'Camera matrix must have a finite, invertible GPU-representable basis.',
    );
  };
  if (
    matrix.length !== 6 ||
    matrix.some(
      (v) => !Number.isFinite(v) || Math.abs(v) > 3.4028234663852886e38,
    )
  )
    fail();
  const [a, b, c, d] = matrix as readonly [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const determinant = a * d - b * c;
  if (!Number.isFinite(determinant) || determinant === 0) fail();
  const inverse = [
    d / determinant,
    -b / determinant,
    -c / determinant,
    a / determinant,
  ] as const;
  if (
    inverse.some(
      (v) => !Number.isFinite(v) || Math.abs(v) > 3.4028234663852886e38,
    )
  )
    fail();
  return inverse;
}
