import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { selectedCameraImaging } from '../studio/resource-validation/native-camera-imaging.ts';
import { nativeBuiltinComponents } from '../studio/compiler/native-project-contract.ts';
import { native3dPart } from '../studio/presentation/native-render3d.ts';
import type { SceneObjectDocument } from '../studio/contracts/scene-documents.ts';
const data = { exposureEV: 1, toneMapping: 'reinhard' };
const camera = {
  id: 'neutral:camera',
  type: 'render:camera3d',
  enabled: true,
  data: {
    fieldOfView: 60,
    primary: true,
    near: 0.1,
    far: 100,
    clearColor: '#000000',
    projection: 'perspective',
    orthographicHeight: 30,
  },
};
const companion = {
  id: 'neutral:imaging',
  type: 'render:camera-imaging',
  enabled: true,
  data,
};
const object = {
  id: 'neutral:object',
  name: 'Camera',
  enabled: true,
  visible: true,
  locked: false,
  parentId: null,
  order: 0,
  components: [camera, companion],
} as SceneObjectDocument;
const expected = { version: 'native-camera-imaging/1', ...data };
assert.deepEqual(selectedCameraImaging(object), expected);
for (const bad of [
  { exposureEV: Infinity, toneMapping: 'linear' },
  { ...data, exposureEV: 9 },
  { ...data, toneMapping: 'aces' },
  { ...data, extra: 0 },
])
  assert.throws(() =>
    selectedCameraImaging({
      ...object,
      components: [camera, { ...companion, data: bad }],
    }),
  );
assert.throws(() =>
  selectedCameraImaging({ ...object, components: [companion] }),
);
assert.throws(() =>
  selectedCameraImaging({
    ...object,
    components: [camera, companion, companion],
  }),
);
assert.throws(() =>
  selectedCameraImaging({
    ...object,
    components: [{ ...camera, enabled: false }, companion],
  }),
);
assert.equal(
  selectedCameraImaging({
    ...object,
    components: [camera, { ...companion, enabled: false }],
  }),
  undefined,
);
assert.throws(() =>
  nativeBuiltinComponents(['render:camera-imaging'], 'game-project/9'),
);
assert.deepEqual(
  nativeBuiltinComponents(['render:camera-imaging'], 'game-project/10')[0],
  JSON.parse(
    readFileSync('schemas/native-camera-imaging-component.json', 'utf8'),
  ),
);
const part = native3dPart(
  object,
  [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
  () => 'render:neutral',
  new Map(),
  true,
);
assert.deepEqual(part?.cameras[0].imaging, expected);
assert.throws(() =>
  native3dPart(
    object,
    [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    () => 'render:neutral',
    new Map(),
    false,
  ),
);
console.log(
  JSON.stringify({
    status: 'PASS',
    cases: 13,
    scope:
      'imaging source bounds, exact fields, owner, enable, version admission and native projection',
  }),
);
