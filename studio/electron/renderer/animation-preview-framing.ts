import type { Vector3 } from '../../contracts/runtime-session-protocol.ts';

/** Fixed bind-geometry framing; animation does not recenter the camera each tick. */
export function animationPreviewFraming(
  bounds: { min: readonly number[]; max: readonly number[] },
  aspect: number,
) {
  if (
    !Number.isFinite(aspect) ||
    aspect <= 0 ||
    bounds.min.length !== 3 ||
    bounds.max.length !== 3 ||
    bounds.min.some(
      (v, i) =>
        !Number.isFinite(v) ||
        !Number.isFinite(bounds.max[i]) ||
        v > bounds.max[i],
    )
  )
    throw Error('Invalid animation preview bounds or viewport aspect');
  const center = bounds.min.map((v, i) => v / 2 + bounds.max[i] / 2);
  const half = bounds.max.map((v, i) => v / 2 - bounds.min[i] / 2);
  const extent = Math.max(1e-4, ...half);
  const verticalFovRadians = Math.PI / 3;
  const distance =
    half[2] +
    1.2 *
      Math.max(
        extent * 0.1,
        half[1] / Math.tan(verticalFovRadians / 2),
        half[0] / (Math.tan(verticalFovRadians / 2) * aspect),
      );
  if (!Number.isFinite(distance))
    throw Error('Animation preview framing overflow');
  return {
    offset: center.map((v) => -v) as unknown as Vector3,
    position: [0, 0, distance] as Vector3,
    near: Math.max(1e-7, (distance - half[2]) * 0.01),
    far: distance + extent * 4,
    verticalFovRadians,
  };
}
