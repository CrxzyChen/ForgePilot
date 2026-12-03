import type { ModelGeometryResult } from '../../studio/contracts/model-geometry.ts';
import { ModelPreviewRenderer } from '../../studio/electron/renderer/model-preview-renderer.ts';

import type { ModelObservationLighting } from '../../studio/model/model-observation-lighting.ts';

export { render as renderScene } from './normal-scene-renderer.ts';
export async function render(
  geometry: ModelGeometryResult,
  distance: number,
  lighting?: ModelObservationLighting,
  images: Record<string, string> = {},
  pbr: Record<string, { metallic: number; roughness: number }> = {},
  pbrMaps: Record<string, { resourceId: string }> = {},
  yaw = 0,
  pitch = 0,
  blendMaterials: string[] = [],
) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  document.body.replaceChildren(canvas);
  document.body.style.margin = '0';
  const textures = new Map<string, ImageBitmap>();
  for (const [id, data] of Object.entries(images)) {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    textures.set(
      id,
      await createImageBitmap(new Blob([bytes], { type: 'image/png' }), {
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      }),
    );
  }
  const renderer = new ModelPreviewRenderer(canvas);
  try {
    renderer.setGeometry(geometry, textures, {
      ...(blendMaterials.length
        ? { blendMaterials: new Set(blendMaterials) }
        : {}),
      shadow: lighting?.shadow,
      pbrFactors: new Map(Object.entries(pbr)),
      pbrMaps: new Map(Object.entries(pbrMaps)),
      samplers: new Map(
        Object.values(pbrMaps).map((m) => [
          m.resourceId,
          { wrapS: 10497, wrapT: 10497, minFilter: 9728, magFilter: 9728 },
        ]),
      ),
    });
    const camera = {
      target: [0, 0, 0] as [number, number, number],
      distance,
      yaw,
      pitch,
    };
    if (
      blendMaterials.length ||
      geometry.materials.some((m) => m.alphaMode === 'BLEND')
    ) {
      renderer.draw(camera, 384, 256, null, null, lighting);
      renderer.draw(camera, 512, 512, null, null, lighting);
    }
    renderer.draw(camera, 512, 512, null, null, lighting);
    const gl = canvas.getContext('webgl2')!;
    if (gl.getError() !== gl.NO_ERROR)
      throw Error('Model renderer WebGL error');
    return canvas.toDataURL('image/png');
  } finally {
    renderer.dispose();
    textures.forEach((t) => t.close());
  }
}
