import type { ModelGeometryResult } from '../../studio/contracts/model-geometry.ts';
import { ModelPreviewRenderer } from '../../studio/electron/renderer/model-preview-renderer.ts';

function normalImage(normal: number[]) {
  const size = Math.sqrt(normal.length / 4);
  if (!Number.isInteger(size)) throw new Error('Expected square RGBA fixture');
  return new ImageData(new Uint8ClampedArray(normal), size, size);
}
export function render(
  geometry: ModelGeometryResult,
  normal: number[],
  scale: number | null,
  reflect = false,
  reset = false,
  imageAliases: string[] = [],
) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  document.body.replaceChildren(canvas);
  const renderer = new ModelPreviewRenderer(canvas);
  try {
    const images = new Map([['image:normal', normalImage(normal)]]);
    for (const id of imageAliases) images.set(id, normalImage(normal));
    renderer.setGeometry(
      geometry,
      images,
      scale === null
        ? {}
        : {
            normalMaps: new Map([
              ['material:clay', { resourceId: 'image:normal', scale }],
            ]),
          },
    );
    const draw = () =>
      renderer.draw(
        { target: [0, 0, 0], distance: 3.5, yaw: 0, pitch: 0 },
        512,
        512,
        null,
        reflect
          ? { 'part:curved': [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }
          : null,
        { direction: [-0.6, -0.4, -1], color: [1, 1, 1], intensity: 1 },
      );
    draw();
    if (reset) {
      renderer.setGeometry(geometry, images);
      draw();
    }
    return canvas.toDataURL('image/png');
  } finally {
    renderer.dispose();
  }
}
export function lifecycle(geometry: ModelGeometryResult, normal: number[]) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  document.body.replaceChildren(canvas);
  const renderer = new ModelPreviewRenderer(canvas);
  const images = new Map([['image:normal', normalImage(normal)]]);
  const options = {
    normalMaps: new Map([
      ['material:clay', { resourceId: 'image:normal', scale: 1 }],
    ]),
  };
  const capture = () => {
    renderer.draw(
      { target: [0, 0, 0], distance: 3.5, yaw: 0, pitch: 0 },
      512,
      512,
      null,
      null,
      { direction: [-0.6, -0.4, -1], color: [1, 1, 1], intensity: 1 },
    );
    return canvas.toDataURL('image/png');
  };
  try {
    renderer.setGeometry(geometry, images, options);
    const before = capture();
    const invalid = structuredClone(geometry);
    delete invalid.meshes[0].tangents;
    let rejected = 0;
    for (const attempt of [
      () => renderer.setGeometry(invalid, images, options),
      () => renderer.setDeformedGeometry(invalid),
      () => renderer.setGeometry(geometry, new Map(), options),
    ]) {
      let failed = false;
      try {
        attempt();
      } catch {
        failed = true;
        rejected++;
      }
      if (!failed || capture() !== before)
        throw new Error(
          'Invalid update did not preserve the last valid rendered model',
        );
    }
    renderer.setDeformedGeometry(geometry);
    if (capture() !== before)
      throw new Error('Geometry refresh changed unchanged tangent shading');
    return {
      rejected,
      failedUpdatesPreserved: true,
      deformationRefreshExact: true,
    };
  } finally {
    renderer.dispose();
  }
}
