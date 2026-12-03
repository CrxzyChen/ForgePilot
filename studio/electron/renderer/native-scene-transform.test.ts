import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SceneDocument } from '../../contracts/scene-documents.ts';
import {
  animationPoseMatrix,
  invertAnimationMatrix,
} from '../../engine-math/animation-math.ts';
import {
  quaternionFromEuler,
  sceneWorldTransforms,
} from '../../engine-math/scene-transforms.ts';
import { projectSceneToRenderSnapshot } from '../../presentation/runtime-projection.ts';
import {
  beginNativeTransform,
  nativeTransformGizmo,
  projectNativePoint,
  hitNativeTransform,
} from './native-scene-transform.ts';
import {
  validSceneTransformControl,
  validSceneTransformEdit,
} from '../../contracts/scene-render-preview.ts';
const matrix = animationPoseMatrix({
  translation: [0, 0, 0.5],
  rotation: [...quaternionFromEuler({ x: 37, y: 29, z: 11 })],
  scale: [0.07, 0.07, 0.02],
});
const view = {
  viewProjection: matrix,
  inverseViewProjection: invertAnimationMatrix(matrix),
};
function fixture(): SceneDocument {
  return {
    schemaVersion: '2.0.0-alpha.1',
    id: 'test:scene',
    name: 'Gizmo',
    space: '3d',
    objects: [
      {
        id: 'test:parent',
        name: 'Parent',
        parentId: null,
        order: 0,
        enabled: true,
        components: [
          {
            id: 'test:parent-transform',
            type: 'core:transform3d',
            enabled: true,
            data: {
              position: { x: 0, y: 0, z: 0 },
              rotation: { x: 15, y: 40, z: 20 },
              scale: { x: -2, y: 3, z: 0.5 },
            },
          },
        ],
      },
      {
        id: 'test:child',
        name: 'Child',
        parentId: 'test:parent',
        order: 1,
        enabled: true,
        components: [
          {
            id: 'test:child-transform',
            type: 'core:transform3d',
            enabled: true,
            data: {
              position: { x: 0.3, y: 0.4, z: 0.2 },
              rotation: { x: 25, y: 15, z: 32 },
              scale: { x: 1, y: 2, z: 1 },
            },
          },
          { id: 'test:mesh', type: 'render:mesh3d', enabled: true, data: {} },
        ],
      },
    ],
  };
}
void test('native gizmo uses projected parent TRS for all move and scale axes, including mirrored nonuniform parents', () => {
  const scene = fixture(),
    world = sceneWorldTransforms(scene)(scene.objects[1]);
  assert.deepEqual(
    projectSceneToRenderSnapshot({ scene }).payload.drawables[0].transform3d,
    world,
  );
  for (const tool of ['move', 'scale'] as const) {
    const g = nativeTransformGizmo(scene, 'test:child', tool, view);
    assert.equal(g.axes.length, 3);
    for (const axis of g.axes) {
      const p = (d: number) =>
        projectNativePoint(
          view,
          g.pivot.map((v, i) => v + axis.direction[i] * d) as [
            number,
            number,
            number,
          ],
        )!;
      const drag = beginNativeTransform(g, axis.axis, p(1)),
        edit = drag(p(1 + axis.units * 0.7));
      assert(Math.abs(edit.delta[axis.axis] - 0.7) < 1e-8);
      assert(validSceneTransformEdit(edit));
      assert.deepEqual(
        Object.entries(edit.delta)
          .filter(([k]) => k !== axis.axis)
          .map(([, v]) => v),
        [0, 0],
      );
      const end = axis.points.at(-1)!;
      assert(hitNativeTransform(g, end));
    }
  }
});
void test('native rotation rings change the intended Euler component with rotated parents', () => {
  const g = nativeTransformGizmo(fixture(), 'test:child', 'rotate', view);
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  for (const a of g.axes) {
    const c = cross(
        a.direction,
        Math.abs(a.direction[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0],
      ),
      n = Math.hypot(...c),
      u = c.map((v) => v / n),
      v = cross(a.direction, u);
    const p = (degrees: number) => {
      const theta = (degrees * Math.PI) / 180;
      return projectNativePoint(
        view,
        g.pivot.map(
          (x, i) => x + u[i] * Math.cos(theta) + v[i] * Math.sin(theta),
        ) as [number, number, number],
      )!;
    };
    const drag = beginNativeTransform(g, a.axis, p(0));
    assert(Math.abs(drag(p(43)).delta[a.axis] - 43) < 1e-7);
    drag(p(179));
    assert(Math.abs(drag(p(200)).delta[a.axis] - 200) < 1e-7);
  }
});
void test('native tools reject locked absent singular and socket-driven frames; controls retain strict identities', () => {
  const scene = fixture();
  scene.objects[1].locked = true;
  assert.throws(() => nativeTransformGizmo(scene, 'test:child', 'move', view));
  delete scene.objects[1].locked;
  scene.objects[0].components[0].data.scale = { x: 0, y: 1, z: 1 };
  assert.throws(() => nativeTransformGizmo(scene, 'test:child', 'move', view));
  assert.throws(() => nativeTransformGizmo(scene, 'missing', 'move', view));
  const edit = {
    objectId: 'test:child',
    tool: 'move',
    delta: { x: 1, y: 0, z: 0 },
  };
  assert(
    validSceneTransformControl({ requestId: 'transform_1', sequence: 1, edit }),
  );
  assert(
    validSceneTransformControl({
      requestId: 'reset_2',
      sequence: 2,
      edit: null,
    }),
  );
  for (const bad of [
    { requestId: 'bad id', sequence: 1, edit },
    { requestId: 'ok', sequence: 0, edit },
    { requestId: 'ok', sequence: 1, edit, path: 'outside' },
    {
      requestId: 'ok',
      sequence: 1,
      edit: { ...edit, delta: { x: Infinity, y: 0, z: 0 } },
    },
  ])
    assert(!validSceneTransformControl(bad));
  const socket = fixture();
  socket.objects[1].components[1].data.socketBinding = {};
  assert.throws(() => nativeTransformGizmo(socket, 'test:child', 'move', view));
});
