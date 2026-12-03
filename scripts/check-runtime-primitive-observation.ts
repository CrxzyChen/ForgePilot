import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import { RuntimeObservationService } from '../studio/workspace/runtime-observation-service.ts';
import type { RuntimeRenderSnapshot } from '../studio/contracts/runtime-session-protocol.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';

const root = mkdtempSync(resolve('artifacts/primitive-observation-'));
const service = new RuntimeObservationService({
  projectRoot: root,
  playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
});
const scene: SceneDocument = {
  schemaVersion: '2.0.0-alpha.1',
  id: 'test:scene',
  name: 'Primitive',
  space: '3d',
  objects: [
    {
      id: 'test:cube',
      name: 'Cube',
      enabled: true,
      parentId: null,
      order: 0,
      components: [
        {
          id: 'test:mesh',
          type: 'render:mesh3d',
          enabled: true,
          data: { primitive: 'cube', mesh: '' },
        },
      ],
    },
  ],
};
const snapshot: RuntimeRenderSnapshot = {
  protocolVersion: '3.0.0-preview.1',
  kind: 'render.snapshot',
  sessionId: 'session:primitive-test',
  generation: 1,
  sequence: 1,
  tick: 0,
  payload: {
    activeSceneId: 'test:scene',
    resources: [],
    lights: [],
    cameras: [
      {
        id: 'test:camera',
        space: '3d',
        primary: true,
        near: 0.1,
        far: 100,
        verticalFovRadians: 0.8,
        transform3d: {
          position: [0, 0, 5],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
    drawables: [
      {
        id: 'test:mesh',
        objectId: 'test:cube',
        space: '3d',
        primitive: 'mesh3d',
        visible: true,
        layer: 0,
        transform3d: {
          position: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
        tint: [0.2, 0.8, 0.3, 1],
      },
    ],
  },
};
const capture = (checkpointId: string) =>
  service.capture({
    source: 'studio',
    checkpointId,
    scene,
    snapshot,
    viewport: [320, 240],
  });
const primitive = capture('builtin-cube');
assert.equal(
  primitive.drawables[0].fallback,
  false,
  'Built-in cube needs no external mesh resource',
);
assert.equal(
  primitive.diagnostics.some((d) => d.code.startsWith('RUNTIME_RESOURCE_')),
  false,
);
scene.objects[0].components[0].data.mesh = 'test:missing-mesh';
const missing = capture('missing-mesh');
assert.equal(
  missing.drawables[0].fallback,
  true,
  'Declared missing meshes must remain errors',
);
assert(
  missing.diagnostics.some(
    (d) => d.code === 'RUNTIME_RESOURCE_REFERENCE_MISSING',
  ),
);
scene.objects[0].components[0].data.mesh = '';
const invalidSnapshot: RuntimeRenderSnapshot = {
  ...snapshot,
  payload: {
    ...snapshot.payload,
    drawables: [
      {
        ...snapshot.payload.drawables[0],
        resourceIssue: {
          code: 'RUNTIME_RESOURCE_REFERENCE_INVALID',
          componentId: 'test:material',
          field: 'texture',
          reference: 'test:missing-texture',
          reason: 'missing',
        },
      },
    ],
  },
};
assert.throws(
  () =>
    service.capture({
      source: 'studio',
      checkpointId: 'missing-texture',
      scene,
      snapshot: invalidSnapshot,
      viewport: [320, 240],
    }),
  { code: 'RUNTIME_OBSERVATION_FRAME_FAILED' },
  'Native renderer must still reject broken textures',
);
console.log(
  JSON.stringify({
    result: 'passed',
    root,
    cases: ['builtin-cube', 'missing-mesh', 'missing-texture'],
  }),
);
