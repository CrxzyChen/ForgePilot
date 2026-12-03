import type { SceneDocument } from '../../contracts/scene-documents.ts';
import type {
  SceneSelectionView,
  SceneTransformEdit,
} from '../../contracts/scene-render-preview.ts';
import type { Vector3 } from '../../contracts/runtime-session-protocol.ts';
import {
  sceneWorldTransforms,
  rotateVector3,
  quaternionFromEuler,
} from '../../engine-math/scene-transforms.ts';

type V = [number, number, number];
type P = { x: number; y: number };
export type Axis = 'x' | 'y' | 'z';
const axes: Axis[] = ['x', 'y', 'z'];
const add = (a: V, b: V): V => a.map((v, i) => v + b[i]) as V;
const sub = (a: V, b: V): V => a.map((v, i) => v - b[i]) as V;
const mul = (a: V, n: number): V => a.map((v) => v * n) as V;
const dot = (a: V, b: V) => a.reduce((v, x, i) => v + x * b[i], 0);
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: V): V => {
  const n = Math.hypot(...a);
  if (n < 1e-9 || !Number.isFinite(n)) throw Error('变换轴不可用。');
  return mul(a, 1 / n);
};
const basis = (i: number): V => [
  i === 0 ? 1 : 0,
  i === 1 ? 1 : 0,
  i === 2 ? 1 : 0,
];
const transform = (m: readonly number[], v: readonly number[]) =>
  [0, 1, 2, 3].map(
    (r) => m[r] * v[0] + m[r + 4] * v[1] + m[r + 8] * v[2] + m[r + 12] * v[3],
  );
export function projectNativePoint(
  view: SceneSelectionView,
  point: Vector3,
): P | null {
  const p = transform(view.viewProjection, [...point, 1]);
  if (p[3] <= 1e-7 || p[2] < 0 || p[2] > p[3]) return null;
  return { x: (p[0] / p[3] + 1) * 480, y: (1 - p[1] / p[3]) * 270 };
}
function ray(view: SceneSelectionView, point: P) {
  const p = [point.x / 480 - 1, 1 - point.y / 270];
  const unproject = (z: number): V => {
    const v = transform(view.inverseViewProjection, [...p, z, 1]);
    if (Math.abs(v[3]) < 1e-12) throw Error('观察投影不可逆。');
    return v.slice(0, 3).map((x) => x / v[3]) as V;
  };
  const origin = unproject(0);
  return { origin, direction: unit(sub(unproject(1), origin)) };
}
function lineParameter(
  view: SceneSelectionView,
  point: P,
  pivot: V,
  direction: V,
) {
  const r = ray(view, point),
    a = dot(direction, r.direction),
    denominator = 1 - a * a;
  if (denominator < 1e-5) throw Error('变换轴接近视线，请调整观察角度。');
  const offset = sub(r.origin, pivot);
  return (dot(direction, offset) - a * dot(r.direction, offset)) / denominator;
}
function planePoint(
  view: SceneSelectionView,
  point: P,
  pivot: V,
  normal: V,
): V {
  const r = ray(view, point),
    d = dot(normal, r.direction);
  if (Math.abs(d) < 1e-5) throw Error('旋转平面接近侧视，请调整观察角度。');
  const t = dot(normal, sub(pivot, r.origin)) / d;
  if (t < 0) throw Error('旋转平面位于观察相机后方。');
  return unit(sub(add(r.origin, mul(r.direction, t)), pivot));
}
export type NativeTransformGizmo = {
  objectId: string;
  tool: SceneTransformEdit['tool'];
  pivot: V;
  center: P;
  view: SceneSelectionView;
  axes: {
    axis: Axis;
    direction: V;
    units: number;
    path: string;
    points: P[];
  }[];
};

/** Uses the same parent TRS composition as the actual Scene projection. */
export function nativeTransformGizmo(
  scene: SceneDocument,
  objectId: string,
  tool: SceneTransformEdit['tool'],
  view: SceneSelectionView,
): NativeTransformGizmo {
  const object = scene.objects.find((o) => o.id === objectId),
    transform = object?.components.find(
      (c) => c.type === 'core:transform3d' && c.enabled !== false,
    );
  if (!object || object.enabled === false || object.locked || !transform)
    throw Error('请选择一个未锁定且有3D变换的对象。');
  // Socket/constraint driven objects need their own authored transform frame.
  if (
    object.components.some(
      (c) =>
        c.enabled !== false &&
        c.type === 'render:mesh3d' &&
        c.data.socketBinding !== undefined,
    )
  )
    throw Error('挂点驱动对象请使用 Inspector 调整。');
  const world = sceneWorldTransforms(scene),
    pose = world(object),
    parent = object.parentId
      ? scene.objects.find((o) => o.id === object.parentId)
      : undefined;
  const parentPose = parent
    ? world(parent)
    : {
        position: [0, 0, 0] as V,
        rotation: [0, 0, 0, 1] as const,
        scale: [1, 1, 1] as V,
      };
  if (parentPose.scale.some((v) => Math.abs(v) < 1e-8))
    throw Error('父对象缩放不可逆，请先修正父变换。');
  const pivot = [...pose.position] as V,
    center = projectNativePoint(view, pivot);
  if (!center) throw Error('对象中心位于视口外，请调整观察角度。');
  const rotation = transform.data.rotation as Record<Axis, number>;
  const result: NativeTransformGizmo = {
    objectId,
    tool,
    pivot,
    center,
    view,
    axes: [],
  };
  for (const [i, axis] of axes.entries()) {
    let direction: V,
      units = 1;
    if (tool === 'move') {
      direction = unit(
        rotateVector3(
          mul(basis(i), parentPose.scale[i]),
          parentPose.rotation,
        ) as V,
      );
      units = Math.abs(parentPose.scale[i]);
    } else if (tool === 'scale') {
      direction = unit(
        rotateVector3(
          mul(basis(i), Math.sign(parentPose.scale[i])),
          pose.rotation,
        ) as V,
      );
      units = Math.abs(parentPose.scale[i]);
    } else {
      const local = rotateVector3(
        basis(i),
        quaternionFromEuler({
          x: 0,
          y: i === 0 ? (rotation?.y ?? 0) : 0,
          z: i < 2 ? (rotation?.z ?? 0) : 0,
        }),
      );
      direction = unit(rotateVector3(local, parentPose.rotation) as V);
    }
    const one = projectNativePoint(view, add(pivot, direction));
    if (!one) continue;
    const pixels = Math.hypot(one.x - center.x, one.y - center.y);
    if (pixels < 1e-3) continue;
    const length = 75 / pixels;
    let points: P[] = [];
    if (tool === 'rotate') {
      const u = unit(
          cross(
            direction,
            Math.abs(direction[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0],
          ),
        ),
        v = cross(direction, u);
      const projected = Array.from({ length: 65 }, (_, n) => {
        const a = (n * Math.PI) / 32;
        return projectNativePoint(
          view,
          add(
            pivot,
            add(mul(u, Math.cos(a) * length), mul(v, Math.sin(a) * length)),
          ),
        );
      });
      if (projected.some((p) => !p)) continue;
      points = projected as P[];
    } else {
      const end = projectNativePoint(view, add(pivot, mul(direction, length)));
      if (!end) continue;
      points = [center, end];
    }
    result.axes.push({
      axis,
      direction,
      units,
      path: points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(''),
      points,
    });
  }
  return result;
}
export function hitNativeTransform(
  gizmo: NativeTransformGizmo,
  point: P,
): Axis | null {
  let best = 9,
    axis: Axis | null = null;
  for (const a of gizmo.axes)
    for (let i = 1; i < a.points.length; i++) {
      const p = a.points[i - 1],
        q = a.points[i],
        dx = q.x - p.x,
        dy = q.y - p.y,
        l = dx * dx + dy * dy;
      const t = l
        ? Math.max(
            0,
            Math.min(1, ((point.x - p.x) * dx + (point.y - p.y) * dy) / l),
          )
        : 0;
      // Avoid ambiguous axis origin, including zero-length projections.
      if (gizmo.tool !== 'rotate' && t < 0.15) continue;
      const d = Math.hypot(point.x - p.x - t * dx, point.y - p.y - t * dy);
      if (d < best) {
        best = d;
        axis = a.axis;
      }
    }
  return axis;
}
export function beginNativeTransform(
  gizmo: NativeTransformGizmo,
  axis: Axis,
  start: P,
) {
  const a = gizmo.axes.find((v) => v.axis === axis);
  if (!a) throw Error('变换轴不可用。');
  const initial =
    gizmo.tool === 'rotate'
      ? planePoint(gizmo.view, start, gizmo.pivot, a.direction)
      : lineParameter(gizmo.view, start, gizmo.pivot, a.direction);
  let previousAngle = 0,
    angle = 0;
  return (point: P): SceneTransformEdit => {
    let amount: number;
    if (typeof initial === 'number')
      amount =
        (lineParameter(gizmo.view, point, gizmo.pivot, a.direction) - initial) /
        a.units;
    else {
      const current = planePoint(gizmo.view, point, gizmo.pivot, a.direction),
        wrapped = Math.atan2(
          dot(a.direction, cross(initial, current)),
          dot(initial, current),
        );
      let difference = wrapped - previousAngle;
      if (difference > Math.PI) difference -= 2 * Math.PI;
      if (difference < -Math.PI) difference += 2 * Math.PI;
      angle += difference;
      previousAngle = wrapped;
      amount = (angle * 180) / Math.PI;
    }
    if (!Number.isFinite(amount)) throw Error('变换值无效。');
    return {
      objectId: gizmo.objectId,
      tool: gizmo.tool,
      delta: { x: 0, y: 0, z: 0, [axis]: amount },
    };
  };
}
