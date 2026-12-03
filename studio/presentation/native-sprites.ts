import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type {
  RuntimeAssetReference,
  RuntimeDrawableProjection,
  RuntimeTransform2D,
} from '../contracts/runtime-session-protocol.ts';
import { selectedNativeSprite } from '../resource-validation/native-sprite2d-policy.ts';
import { linearColor } from './runtime-projection.ts';
export function nativeSprites(
  object: SceneObjectDocument,
  transform: RuntimeTransform2D | undefined,
  resources: ReadonlyMap<string, RuntimeAssetReference>,
  semantic: (object: string, component: string) => `render:${string}`,
): RuntimeDrawableProjection[] {
  return object.components
    .filter((c) => c.type === 'render:sprite2d' && c.enabled)
    .map((c) => {
      const { asset, size, pivot, region } = selectedNativeSprite(c, resources);
      const tint = linearColor(c.data.tint, [1, 1, 1, 1]).map(
        (n) => Math.round(n * 1e12) / 1e12,
      ) as unknown as readonly [number, number, number, number];
      return {
        id: semantic(object.id, c.id),
        objectId: object.id as `${string}:${string}`,
        space: '2d',
        primitive: 'sprite2d',
        visible: object.visible !== false,
        layer: c.data.layer as number,
        transform2d: transform,
        asset,
        tint,
        size,
        pivot,
        filter: c.data.filter as 'nearest' | 'linear',
        ...(region ? { atlasRegion: region } : {}),
        atlasRegionUnits: 'pixels',
      };
    });
}
