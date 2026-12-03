import type { DirectionalShadowSettings } from '../contracts/render-settings.ts';

/** Exact selected near/far adapter into the existing bounded shadow frame.
 * This is derived presentation state; it does not install source capabilities. */
export function selectedDirectionalShadow(
  center: readonly number[],
): DirectionalShadowSettings {
  if (
    center.length !== 3 ||
    center.some(
      (value) =>
        !Number.isFinite(value) ||
        Math.abs(value) > 1e6 ||
        !Number.isFinite(Math.fround(value)),
    )
  )
    throw Error('NATIVE_RENDER_SHADOW_VOLUME_INVALID');
  const near = 0.1,
    far = 100,
    resolution = 1024;
  return {
    version: 1,
    center: [...center] as [number, number, number],
    radius: ((far - near) / 2) * (1 - 2 / resolution),
    resolution,
    bias: 0.001,
  };
}
