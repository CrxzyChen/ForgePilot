import assert from 'node:assert/strict';
import { native3dComponents } from '../studio/resource-validation/native-render3d.ts';
import type { SceneObjectDocument } from '../studio/contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../studio/contracts/runtime-session-protocol.ts';

const object: SceneObjectDocument = {
  id: 'fixture:model',
  name: 'Model',
  enabled: true,
  visible: true,
  locked: false,
  parentId: null,
  order: 0,
  components: [
    {
      id: 'fixture:mesh-component',
      type: 'render:mesh3d',
      enabled: true,
      data: { primitive: 'cube', mesh: 'fixture:mesh', material: '' },
    },
  ],
};
const resources = new Map<string, RuntimeAssetReference>([
  [
    'fixture:mesh',
    {
      id: 'fixture:mesh',
      kind: 'mesh',
      projectPath: 'assets/model.glb',
      sourceHash: 'a'.repeat(64),
    },
  ],
]);
assert.deepEqual(
  native3dComponents(object, resources).tint,
  [1, 1, 1, 1],
  'Absent material must preserve embedded model colors.',
);
object.components.push({
  id: 'fixture:material',
  type: 'render:material',
  enabled: true,
  data: { color: '#ff0000' },
});
assert.deepEqual(native3dComponents(object, resources).tint, [1, 0, 0, 1]);
object.components[1].enabled = false;
assert.deepEqual(
  native3dComponents(object, resources).tint,
  [1, 1, 1, 1],
  'Disabled override must restore embedded colors.',
);
object.components[0].data.mesh = '';
assert.deepEqual(
  native3dComponents(object).tint,
  [0.55, 0.65, 0.72, 1],
  'Unmaterialed primitive appearance remains unchanged.',
);
console.log(
  'PASS native mesh tint: embedded colors, explicit override, disabled override, primitive fallback.',
);
