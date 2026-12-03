import { ProjectError } from '../contracts/project.ts';
import type { SceneComponentDocument } from '../contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { NATIVE_SPRITE2D_DESCRIPTOR } from '../contracts/native-sprite2d-descriptor.ts';
const fail = (detail: string): never => {
  throw new ProjectError('NATIVE_RENDER_SPRITE_INVALID', detail);
};
/** Local component values only. Decoded pixel bounds belong to resource readiness. */
export function selectedNativeSprite(
  component: SceneComponentDocument,
  resources: ReadonlyMap<string, RuntimeAssetReference>,
) {
  const d = component.data;
  if (
    Object.keys(d).length !== 7 ||
    Object.keys(d).some(
      (k) => !NATIVE_SPRITE2D_DESCRIPTOR.fields.some((f) => f.name === k),
    )
  )
    fail('Exactly seven selected sprite fields are required.');
  const vector = (
    value: unknown,
    min: number,
    max: number,
  ): readonly [number, number] => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return fail('Invalid sprite vector.');
    const v = value as Record<string, unknown>;
    if (
      Object.keys(v).length !== 2 ||
      Object.keys(v).some((k) => k !== 'x' && k !== 'y')
    )
      fail('Invalid sprite vector axes.');
    if (
      [v.x, v.y].some(
        (n) =>
          typeof n !== 'number' ||
          !Number.isFinite(n) ||
          !Number.isFinite(Math.fround(n)) ||
          n < min ||
          n > max,
      )
    )
      return fail('Sprite vector exceeds GPU range.');
    return [v.x as number, v.y as number];
  };
  const size = vector(d.size, 0.001, 100000),
    pivot = vector(d.pivot, 0, 1);
  if (
    typeof d.tint !== 'string' ||
    !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu.test(d.tint)
  )
    return fail('Invalid RGBA tint.');
  if (
    typeof d.layer !== 'number' ||
    !Number.isFinite(d.layer) ||
    !Number.isFinite(Math.fround(d.layer)) ||
    Math.abs(d.layer) > 1000000
  )
    fail('Invalid sprite layer.');
  if (d.filter !== 'nearest' && d.filter !== 'linear')
    fail('Invalid sprite filter.');
  const asset =
    typeof d.texture === 'string' ? resources.get(d.texture) : undefined;
  if (!asset || asset.kind !== 'image')
    return fail('Sprite needs an admitted image ID.');
  if (typeof d.atlasRegion !== 'string' || d.atlasRegion.length > 64)
    return fail('Invalid pixel atlas region.');
  let region: readonly [number, number, number, number] | undefined;
  if (d.atlasRegion !== '') {
    if (!/^\d+,\d+,\d+,\d+$/u.test(d.atlasRegion))
      return fail('Pixel region needs four unsigned decimal integers.');
    const r = d.atlasRegion.split(',').map(Number);
    if (
      r.some((n) => !Number.isSafeInteger(n) || n > 4096) ||
      r[2]! < 1 ||
      r[3]! < 1 ||
      r[0]! + r[2]! > 4096 ||
      r[1]! + r[3]! > 4096
    )
      return fail('Pixel region exceeds image budget.');
    region = r as [number, number, number, number];
  }
  return { asset, size, pivot, region };
}
/** Admission binds the SDK resource field to the immutable image catalog. */
export function nativeSpriteDescriptor(
  resources: readonly RuntimeAssetReference[],
) {
  const ids = resources
    .filter((r) => r.kind === 'image')
    .map((r) => r.id)
    .sort();
  if (ids.length < 1 || ids.length > 64)
    fail('Selected sprites need one to64 admitted image IDs.');
  const descriptor = structuredClone(NATIVE_SPRITE2D_DESCRIPTOR);
  const texture = descriptor.fields.find((f) => f.name === 'texture')!;
  texture.default = ids[0]!;
  Object.assign(texture, { constraints: { enum: ids } });
  return descriptor;
}
export function selectedNativeCamera2d(component: SceneComponentDocument) {
  const d = component.data;
  if (
    Object.keys(d).length !== 3 ||
    Object.keys(d).some(
      (k) => !['zoom', 'primary', 'clearColor'].includes(k),
    ) ||
    typeof d.zoom !== 'number' ||
    !Number.isFinite(d.zoom) ||
    d.zoom <= 0 ||
    !Number.isFinite(Math.fround(18 / d.zoom)) ||
    Math.fround(18 / d.zoom) <= 0 ||
    typeof d.primary !== 'boolean' ||
    typeof d.clearColor !== 'string' ||
    !/^#[0-9a-f]{6}(?:ff)?$/iu.test(d.clearColor)
  )
    fail('Invalid selected2D camera.');
}
