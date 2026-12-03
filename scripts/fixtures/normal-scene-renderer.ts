import type { ModelGeometryResult } from '../../studio/contracts/model-geometry.ts';
import {
  drawWebGl3D,
  disposeWebGl3D,
} from '../../studio/electron/renderer/webgl3d-renderer.ts';

import type { ResourceLoadState } from '../../studio/electron/renderer/model-resource-loader.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
import { loadImportedModelTextures } from '../../studio/electron/renderer/model-import-texture-loader.ts';
import { directionalShadowSettings } from '../../studio/resource-validation/model-shadow-settings.ts';

export async function render(
  input: ModelGeometryResult,
  normal: number[],
  scale: number | null,
  provided?: ResourceLoadState['data'],
  yaw = 0,
  options?: {
    camera?: RuntimeRenderSnapshot['payload']['cameras'][number];
    distance?: number;
    objectTransform?: {
      position: [number, number, number];
      rotation: [number, number, number, number];
      scale: [number, number, number];
    };
    shadow?: {
      center: [number, number, number];
      radius: number;
      resolution: number;
      bias: number;
    };
    lighting?: {
      direction: [number, number, number];
      color: [number, number, number];
      intensity: number;
      ambientIntensity?: number;
    };
  },
) {
  const geometry = structuredClone(input),
    hash = provided?.artifactHash ?? 'a'.repeat(64),
    resourceId = 'mesh:normal-test';
  if (scale !== null)
    geometry.materials[0].normalTexture = { resourceId: 'image:normal', scale };
  const canvas = document.createElement('canvas');
  document.body.replaceChildren(canvas);
  const image = await createImageBitmap(
    new ImageData(new Uint8ClampedArray(normal), 1, 1),
    { premultiplyAlpha: 'none', colorSpaceConversion: 'none' },
  );
  const asset = {
    id: resourceId as 'mesh:normal-test',
    kind: 'mesh' as const,
    sourceHash: hash,
    projectPath: 'model.glb',
  };
  const snapshot: RuntimeRenderSnapshot = {
    protocolVersion: '3.0.0-preview.1',
    kind: 'render.snapshot',
    sessionId: 'session:normal-scene',
    generation: 1,
    sequence: 1,
    tick: 0,
    payload: {
      activeSceneId: 'scene:normal-test',
      cameras: [
        {
          id: 'camera:normal-test',
          space: '3d',
          primary: true,
          transform3d: {
            position: [0, 0, 3.5],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
          verticalFovRadians: Math.PI / 4,
          near: 0.01,
          far: 100,
        },
      ],
      drawables: [
        {
          id: 'draw:normal-test',
          objectId: 'object:normal-test',
          space: '3d',
          primitive: 'mesh3d',
          visible: true,
          layer: 0,
          transform3d: {
            position: [0, 0, 0],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
          asset,
          tint: [1, 1, 1, 1],
        },
      ],
      lights: [
        {
          id: 'light:normal-test',
          objectId: 'light:normal-test',
          kind: 'directional',
          direction: [-0.6, -0.4, -1],
          color: [1, 1, 1, 1],
          intensity: 1,
        },
      ],
      resources: [asset],
    },
  };
  const orbitSnapshot: RuntimeRenderSnapshot = {
    ...snapshot,
    payload: {
      ...snapshot.payload,
      drawables: snapshot.payload.drawables.map((drawable) => ({
        ...drawable,
        ...(options?.objectTransform
          ? { transform3d: options.objectTransform }
          : {}),
      })),
      ...(options?.lighting
        ? {
            lights: [
              {
                ...snapshot.payload.lights[0],
                ...options.lighting,
                color: [...options.lighting.color, 1] as const,
              },
            ],
          }
        : {}),
      cameras: options?.camera
        ? [options.camera]
        : snapshot.payload.cameras.map((camera) => ({
            ...camera,
            transform3d: {
              position: [
                (options?.distance ?? 3.5) * Math.sin(yaw),
                0,
                (options?.distance ?? 3.5) * Math.cos(yaw),
              ],
              rotation: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
              scale: [1, 1, 1],
            },
          })),
    },
  };
  const data: NonNullable<ResourceLoadState['data']> = {
    kind: 'resource-preview',
    requestId: 'normal-scene',
    resourceId,
    artifactHash: hash,
    path: 'model.glb',
    preview: {
      draw: {
        geometry,
        textures: [
          {
            resourceId: 'image:normal',
            imageHash: hash,
            texCoord: 0,
            sampler: {
              wrapS: 10497,
              wrapT: 10497,
              minFilter: 9729,
              magFilter: 9729,
            },
          },
        ],
        materialSettings: [{ id: 'material:clay', doubleSided: false }],
        mirroredParts: [],
      },
      images: [
        {
          sha256: hash,
          mimeType: 'image/png',
          width: 1,
          height: 1,
          decodedBytes: 4,
          hasTransparency: false,
          bytes: new Uint8Array(4),
        },
      ],
    },
  };
  if (
    !provided &&
    geometry.materials.some(
      (m) => m.baseColorTexture?.resourceId === 'image:alpha',
    )
  )
    data.preview.draw.textures.push({
      ...data.preview.draw.textures[0],
      resourceId: 'image:alpha',
    });
  if (!provided)
    data.preview.draw.materialSettings = geometry.materials.map((material) => ({
      id: material.id,
      doubleSided: material.doubleSided ?? false,
    }));
  if (provided)
    for (const item of provided.preview.images)
      item.bytes = Uint8Array.from(item.bytes);
  const textures = provided
    ? await loadImportedModelTextures(
        {
          images: provided.preview.images,
          textures: provided.preview.draw.textures,
        },
        new AbortController().signal,
      )
    : {
        bindings: new Map([
          ['image:normal', image],
          ['image:alpha', image],
        ]),
        close: () => {},
      };
  const state: ResourceLoadState = {
    key: `${resourceId}@${hash}`,
    resourceId,
    expectedArtifactHash: hash,
    status: 'ready',
    data: provided ?? data,
    textures,
  };
  const savedSnapshot: RuntimeRenderSnapshot = {
    ...orbitSnapshot,
    payload: {
      ...orbitSnapshot.payload,
      lights: orbitSnapshot.payload.lights.map((light, index) =>
        index === 0 && options?.shadow
          ? {
              ...light,
              shadow: directionalShadowSettings({
                version: 1,
                ...options.shadow,
              }),
            }
          : light,
      ),
    },
  };
  try {
    if (geometry.materials.some((m) => String(m.alphaMode) === 'BLEND'))
      drawWebGl3D({
        canvas,
        snapshot: savedSnapshot,
        width: 384,
        height: 256,
        pixelRatio: 1,
        modelResources: [state],
      });
    drawWebGl3D({
      canvas,
      snapshot: savedSnapshot,
      width: 512,
      height: 512,
      pixelRatio: 1,
      modelResources: [state],
    });
    const gl = canvas.getContext('webgl2')!;
    if (gl.getError() !== gl.NO_ERROR)
      throw Error('Scene renderer WebGL error');
    return canvas.toDataURL('image/png');
  } finally {
    disposeWebGl3D(canvas);
    textures.close();
    image.close();
  }
}
