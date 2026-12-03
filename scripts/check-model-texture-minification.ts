import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { modelPng } from './fixtures/model-png.ts';
import {
  exportModelGlb,
  MODEL_GLB_EXPORTER,
} from '../studio/model/model-glb.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';

// A textured repeated surface must request mip levels from the existing native
// texture uploader. Linear-only filtering aliases at oblique/distant views.
const source = JSON.stringify({
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:minification',
  name: 'Minification fixture',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    {
      id: 'material:surface',
      name: 'Surface',
      baseColor: [1, 1, 1, 1],
      baseColorTexture: { resourceId: 'texture:surface' },
    },
  ],
  parts: [
    {
      id: 'part:surface',
      name: 'Surface',
      parentId: null,
      materialId: 'material:surface',
      geometry: { kind: 'plane', size: [30, 30] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
});
const output = exportModelGlb(source, {
  images: new Map([
    ['texture:surface', { bytes: modelPng(8, 255), mimeType: 'image/png' }],
  ]),
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
});
const { document: doc } = readGlbContainer(output.bytes);
assert.deepEqual(
  doc.samplers,
  [{ wrapS: 10497, wrapT: 10497, minFilter: 9987, magFilter: 9729 }],
  'Recipe minification must use the native mip chain.',
);
assert.equal(doc.images?.length, 1);
assert.equal(
  MODEL_GLB_EXPORTER,
  'forgepilot-glb/5',
  'Publication must invalidate prior exporter artifacts.',
);
console.log(
  JSON.stringify({
    status: 'PASS',
    exporter: MODEL_GLB_EXPORTER,
    sampler: doc.samplers,
    scope: 'recipe texture minification and publication version',
  }),
);
