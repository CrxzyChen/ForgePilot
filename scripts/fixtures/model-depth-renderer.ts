import type { AssetCandidatePreviewAnimation } from '../../studio/contracts/asset-candidate-preview.ts';
import type { ModelGeometryResult } from '../../studio/contracts/model-geometry.ts';
import {
  ModelPreviewRenderer,
  fitModelCamera,
} from '../../studio/electron/renderer/model-preview-renderer.ts';
import {
  modelCameraBasis,
  modelCameraDepthRange,
  type ModelCamera,
} from '../../studio/electron/renderer/model-picking.ts';

type SerializedAnimation = Omit<AssetCandidatePreviewAnimation, 'parts'> & {
  parts: (Omit<
    AssetCandidatePreviewAnimation['parts'][number],
    'vertexBytes'
  > & { vertexBytes: number[] })[];
};
let renderer: ModelPreviewRenderer | undefined;
let canvas: HTMLCanvasElement | undefined;
export function render(input: {
  geometry: ModelGeometryResult;
  camera: ModelCamera;
  animation?: SerializedAnimation;
  tick?: number;
}) {
  if (!canvas) {
    canvas = document.createElement('canvas');
    document.body.replaceChildren(canvas);
    document.body.style.margin = '0';
    renderer = new ModelPreviewRenderer(canvas);
  }
  renderer!.setGeometry(input.geometry);
  if (input.animation) {
    const animation = {
      ...input.animation,
      parts: input.animation.parts.map((part) => ({
        ...part,
        vertexBytes: new Uint8Array(part.vertexBytes),
      })),
    };
    renderer!.setAnimation(animation);
    renderer!.setAnimationTime(animation.clips[0].id, input.tick ?? 0);
  }
  renderer!.draw(input.camera, 256, 256, null, null, {
    direction: [0, 0, -1],
    color: [1, 1, 1],
    intensity: 0,
    ambientIntensity: 0,
  });
  const gl = canvas.getContext('webgl2')!;
  const pixels = new Uint8Array(64 * 64 * 4);
  gl.readPixels(96, 96, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  let green = 0,
    magenta = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 1] > pixels[i] + 100 && pixels[i + 1] > pixels[i + 2] + 100)
      green++;
    if (pixels[i] > pixels[i + 1] + 100 && pixels[i + 2] > pixels[i + 1] + 100)
      magenta++;
  }
  const error = gl.getError();
  if (error !== gl.NO_ERROR) throw Error(`MODEL_DEPTH_GPU_ERROR:${error}`);
  const fitted = fitModelCamera(input.geometry),
    fitBasis = modelCameraBasis(fitted),
    fitClip = modelCameraDepthRange(fitted);
  const bounds = input.geometry.bounds!;
  const fittedBoundsVisible = Array.from({ length: 8 }, (_, corner) => {
    const point = [0, 1, 2].map(
      (axis) => (corner & (1 << axis) ? bounds.max : bounds.min)[axis],
    );
    const depth = -point.reduce(
      (value, component, axis) =>
        value + (component - fitBasis.eye[axis]) * fitBasis.back[axis],
      0,
    );
    return depth >= fitClip.near && depth <= fitClip.far;
  }).every(Boolean);
  return {
    green,
    magenta,
    sampledPixels: pixels.length / 4,
    depthBits: gl.getParameter(gl.DEPTH_BITS),
    antialias: gl.getContextAttributes()?.antialias,
    clip: modelCameraDepthRange(input.camera),
    fittedBoundsVisible,
    image: canvas.toDataURL('image/png'),
  };
}
export function dispose() {
  renderer?.dispose();
  renderer = undefined;
  canvas
    ?.getContext('webgl2')
    ?.getExtension('WEBGL_lose_context')
    ?.loseContext();
  canvas?.remove();
  canvas = undefined;
}
