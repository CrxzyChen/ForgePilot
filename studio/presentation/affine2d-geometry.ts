/** Pixel-space geometry for a Y-up world matrix and Y-down canvas local rectangle. */
export function affineShapeGeometry(
  matrix: readonly number[],
  size: readonly number[],
  pixels: number,
  center: readonly number[],
  width: number,
  height: number,
  view: readonly number[] = [1, 0, 0, 1],
) {
  const [ma, mb, mc, md, tx, ty] = matrix as readonly [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const [u, v, vc, z] = view as readonly [number, number, number, number];
  const a = u * ma + vc * mb,
    b = v * ma + z * mb,
    c = u * mc + vc * md,
    d = v * mc + z * md;
  const dx = tx - center[0]!,
    dy = ty - center[1]!;
  const x = width / 2 + (u * dx + vc * dy) * pixels,
    y = height / 2 - (v * dx + z * dy) * pixels;
  const w = size[0]! * pixels,
    h = size[1]! * pixels;
  const corners = [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ].map(
    ([px, py]) =>
      [x + a * px! - c * py!, y - b * px! + d * py!] as [number, number],
  );
  return {
    x,
    y,
    width: w,
    height: h,
    canvas: [a, -b, -c, d] as const,
    corners,
    left: Math.min(...corners.map((p) => p[0])),
    right: Math.max(...corners.map((p) => p[0])),
    top: Math.min(...corners.map((p) => p[1])),
    bottom: Math.max(...corners.map((p) => p[1])),
  };
}
export function insideAffineShape(
  corners: readonly (readonly number[])[],
  x: number,
  y: number,
): boolean {
  let sign = 0;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!,
      b = corners[(i + 1) % corners.length]!;
    const cross = (b[0]! - a[0]!) * (y - a[1]!) - (b[1]! - a[1]!) * (x - a[0]!);
    if (cross !== 0) {
      const next = Math.sign(cross);
      if (sign && next !== sign) return false;
      sign = next;
    }
  }
  return sign !== 0;
}
