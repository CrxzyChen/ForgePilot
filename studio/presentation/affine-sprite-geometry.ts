import { affineShapeGeometry } from './affine2d-geometry.ts';
/** Authored sprite pivots are top-origin. GPU draw origin and input geometry
 * share this shifted local center; a parent mirror/shear is never decomposed. */
export function affineSpriteGeometry(
  matrix: readonly number[],
  size: readonly number[],
  pivot: readonly number[],
  pixels: number,
  center: readonly number[],
  width: number,
  height: number,
  view: readonly number[] = [1, 0, 0, 1],
) {
  const dx = (0.5 - pivot[0]!) * size[0]!,
    dy = (pivot[1]! - 0.5) * size[1]!;
  const shifted = [
    matrix[0]!,
    matrix[1]!,
    matrix[2]!,
    matrix[3]!,
    matrix[4]! + matrix[0]! * dx + matrix[2]! * dy,
    matrix[5]! + matrix[1]! * dx + matrix[3]! * dy,
  ];
  return affineShapeGeometry(
    shifted,
    size,
    pixels,
    center,
    width,
    height,
    view,
  );
}
