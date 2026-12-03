import type {
  ModelGeometryResult,
  ModelMesh,
} from '../../studio/contracts/model-geometry.ts';
import { ModelPreviewRenderer } from '../../studio/electron/renderer/model-preview-renderer.ts';

import { render as renderScene } from './normal-scene-renderer.ts';
import type { ResourceLoadState } from '../../studio/electron/renderer/model-resource-loader.ts';

function plane(id: string, x: number, z: number, half: number): ModelMesh {
  return {
    partId: id,
    sourcePartId: id,
    materialId: id,
    positions: [
      x - half,
      -half,
      z,
      x + half,
      -half,
      z,
      x + half,
      half,
      z,
      x - half,
      half,
      z,
    ],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    indices: [0, 1, 2, 0, 2, 3],
    bounds: { min: [x - half, -half, z], max: [x + half, half, z] },
  };
}
export async function run() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  document.body.replaceChildren(canvas);
  const geometry: ModelGeometryResult = {
    modelId: 'model:shadow',
    generatorVersion: 'fixture',
    triangleCount: 4,
    bounds: { min: [-1, -1, 0], max: [1, 1, 0.7] },
    meshes: [
      plane('part:receiver', 0, 0, 1),
      plane('part:caster', -0.55, 0.7, 0.25),
    ],
    materials: [
      { id: 'part:receiver', name: 'Receiver', baseColor: [0.8, 0.8, 0.8, 1] },
      {
        id: 'part:caster',
        name: 'Caster',
        baseColor: [0.3, 0.3, 0.3, 1],
        doubleSided: true,
      },
    ],
  };
  const renderer = new ModelPreviewRenderer(canvas),
    image = new ImageData(
      new Uint8ClampedArray([255, 255, 255, 0, 255, 255, 255, 255]),
      2,
      1,
    ),
    results = [],
    pixels = new Map<string, Uint8Array>(),
    comparisons = [];
  const imageCanvas = document.createElement('canvas');
  imageCanvas.width = 2;
  imageCanvas.height = 1;
  imageCanvas.getContext('2d')!.putImageData(image, 0, 0);
  const png = Uint8Array.from(
    atob(imageCanvas.toDataURL().split(',')[1]),
    (v) => v.charCodeAt(0),
  );
  const maskBitmap = await createImageBitmap(
    new Blob([png], { type: 'image/png' }),
    { premultiplyAlpha: 'none', colorSpaceConversion: 'none' },
  );
  try {
    for (const name of [
      'off',
      'opaque',
      'mask',
      'emission-off',
      'emission-on',
    ]) {
      const data = structuredClone(geometry),
        emission = name.startsWith('emission');
      if (name === 'mask')
        Object.assign(data.materials[1], {
          alphaMode: 'MASK',
          alphaCutoff: 0.5,
          baseColorTexture: { resourceId: 'image:mask' },
        });
      if (emission) data.materials[0].emissiveFactor = [0.2, 0.2, 0.2];
      renderer.setGeometry(
        data,
        new Map([['image:mask', maskBitmap]]),
        name === 'off' || name === 'emission-off'
          ? {}
          : {
              shadow: {
                center: [0, 0, 0.3],
                radius: 1.6,
                resolution: 512,
                bias: 0.003,
              },
            },
      );
      renderer.draw(
        { target: [0, 0, 0], distance: 3.5, yaw: 0, pitch: 0 },
        512,
        512,
        null,
        null,
        {
          direction: [1, 0, -1],
          color: [1, 1, 1],
          intensity: emission ? 0 : 1,
        },
      );
      const gl = canvas.getContext('webgl2')!,
        rgba = new Uint8Array(512 * 512 * 4);
      gl.readPixels(0, 0, 512, 512, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      if (gl.getError() !== gl.NO_ERROR) throw Error('Receiver GPU error');
      pixels.set(name, rgba);
      results.push({ name, image: canvas.toDataURL('image/png') });
      const hash = 'a'.repeat(64),
        imageHash = Array.from(
          new Uint8Array(await crypto.subtle.digest('SHA-256', png)),
          (v) => v.toString(16).padStart(2, '0'),
        ).join(''),
        resource: NonNullable<ResourceLoadState['data']> = {
          kind: 'resource-preview',
          requestId: 'shadow-parity',
          resourceId: 'mesh:normal-test',
          artifactHash: hash,
          path: 'model.glb',
          preview: {
            draw: {
              geometry: data,
              textures:
                name === 'mask'
                  ? [
                      {
                        resourceId: 'image:mask',
                        imageHash,
                        texCoord: 0,
                        sampler: {
                          wrapS: 10497,
                          wrapT: 10497,
                          minFilter: null,
                          magFilter: null,
                        },
                      },
                    ]
                  : [],
              materialSettings: data.materials.map((m) => ({
                id: m.id,
                doubleSided: !!m.doubleSided,
              })),
              mirroredParts: [],
            },
            images:
              name === 'mask'
                ? [
                    {
                      sha256: imageHash,
                      mimeType: 'image/png',
                      width: 2,
                      height: 1,
                      decodedBytes: 8,
                      hasTransparency: true,
                      bytes: png,
                    },
                  ]
                : [],
          },
        };
      const sceneImage = await renderScene(
        data,
        [128, 128, 255, 255],
        null,
        resource,
        0,
        {
          shadow:
            name === 'off' || name === 'emission-off'
              ? undefined
              : {
                  center: [0, 0, 0.3],
                  radius: 1.6,
                  resolution: 512,
                  bias: 0.003,
                },
          lighting: {
            direction: [1, 0, -1],
            color: [1, 1, 1],
            intensity: emission ? 0 : 1,
          },
        },
      );
      results.push({ name: `${name}-scene`, image: sceneImage });
      const bitmap = await createImageBitmap(
          await (await fetch(sceneImage)).blob(),
        ),
        comparisonCanvas = document.createElement('canvas');
      comparisonCanvas.width = 512;
      comparisonCanvas.height = 512;
      const context = comparisonCanvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      const scenePixels = context.getImageData(0, 0, 512, 512).data;
      let error = 0,
        n = 0,
        bad = 0;
      for (let y = 100; y < 412; y++)
        for (let x = 100; x < 412; x++)
          for (let c = 0; c < 3; c++) {
            const delta = Math.abs(
              rgba[(y * 512 + x) * 4 + c] -
                scenePixels[((511 - y) * 512 + x) * 4 + c],
            );
            error += delta;
            n++;
            if (delta > 3) bad++;
          }
      const row = { name, meanError: error / n, badRatio: bad / n };
      if (row.meanError > 1.5 || row.badRatio > 0.02)
        throw Error(JSON.stringify(row));
      comparisons.push(row);
    }
    const count = (name: string) => {
      let n = 0;
      const a = pixels.get('off')!,
        b = pixels.get(name)!;
      for (let y = 180; y < 330; y++)
        for (let x = 245; x < 355; x++) {
          const i = (y * 512 + x) * 4;
          if (a[i] - b[i] > 40) n++;
        }
      return n;
    };
    const opaque = count('opaque'),
      mask = count('mask');
    if (opaque < 1000 || mask < 100 || mask > opaque * 0.8)
      throw Error(`Receiver/cutout shadow failed: ${opaque},${mask}`);
    const off = pixels.get('off')!,
      shadow = pixels.get('opaque')!;
    let acne = 0;
    for (let y = 100; y < 400; y++)
      for (let x = 90; x < 125; x++) {
        const i = (y * 512 + x) * 4;
        if (off[i] - shadow[i] > 3) acne++;
      }
    if (acne) throw Error(`Unoccluded receiver has ${acne} acne pixels`);
    const a = pixels.get('emission-off')!,
      b = pixels.get('emission-on')!;
    if (a.some((v, i) => v !== b[i]))
      throw Error('Shadow changed ambient/emission without direct light');
    return {
      images: results,
      opaqueDarkPixels: opaque,
      maskDarkPixels: mask,
      emissionInvariant: true,
      sceneComparisons: comparisons,
    };
  } finally {
    renderer.dispose();
    maskBitmap.close();
  }
}
