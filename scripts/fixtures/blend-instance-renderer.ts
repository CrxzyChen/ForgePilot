import { drawWebGl3D, disposeWebGl3D } from '../../studio/electron/renderer/webgl3d-renderer.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
import type { ResourceLoadState } from '../../studio/electron/renderer/model-resource-loader.ts';

// Keep one live renderer/resource cache across camera and object changes.
export function render(
  rows: Array<{ name: string; snapshot: RuntimeRenderSnapshot }>,
  resources: ResourceLoadState[],
) {
  const canvas = document.createElement('canvas');
  document.body.replaceChildren(canvas);
  for (const resource of resources)
    resource.textures = { bindings: new Map(), close: () => {} };
  try {
    return rows.map((row) => {
      drawWebGl3D({
        canvas,
        snapshot: row.snapshot,
        width: 512,
        height: 512,
        pixelRatio: 1,
        modelResources: resources,
      });
      const gl = canvas.getContext('webgl2')!;
      if (gl.getError() !== gl.NO_ERROR)
        throw Error(`WebGL error after ${row.name}`);
      return { name: row.name, png: canvas.toDataURL('image/png') };
    });
  } finally {
    disposeWebGl3D(canvas);
  }
}
