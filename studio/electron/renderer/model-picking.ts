import type {
  ModelGeometryResult,
  Vector3,
} from '../../contracts/model-geometry.ts';

export interface ModelCamera {
  target: Vector3;
  distance: number;
  yaw: number;
  pitch: number;
}
export const MODEL_PROJECTION = 2.41421356;
/** One scale-relative frustum for rendering and all model selection modes.
 * At the orbit target, a 24-bit depth buffer resolves about 0.000012 times
 * the camera distance. The near plane stays at 0.5% of that distance; zooming
 * scales it with the view instead of imposing a fixed model-unit cutoff.
 * Keep the existing far boundary (10 distances), including during animation.
 * Bind-pose framing bounds are not conservative animation clipping bounds. */
export function modelCameraDepthRange(camera: ModelCamera) {
  const near = camera.distance * 0.005;
  const far = camera.distance * 10;
  if (!Number.isFinite(far) || near <= 0 || far <= near)
    throw Error('MODEL_CAMERA_DEPTH_INVALID');
  return {
    near,
    far,
    scale: (far + near) / (far - near),
    offset: (2 * far * near) / (far - near),
  };
}
export function modelCameraBasis(camera: ModelCamera) {
  const { yaw, pitch } = camera;
  const back: Vector3 = [
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(yaw) * Math.cos(pitch),
  ];
  const right: Vector3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const up: Vector3 = [
    -Math.sin(yaw) * Math.sin(pitch),
    Math.cos(pitch),
    -Math.cos(yaw) * Math.sin(pitch),
  ];
  const eye = camera.target.map(
    (v, i) => v + back[i] * camera.distance,
  ) as Vector3;
  return { back, right, up, eye };
}
/** Translate the view in screen pixels at the orbit target's depth. Geometry
 * stays unchanged and the target remains the pivot for subsequent rotation. */
export function panModelCamera(
  camera: ModelCamera,
  dx: number,
  dy: number,
  height: number,
): ModelCamera {
  const { right, up } = modelCameraBasis(camera);
  const scale = (2 * camera.distance) / Math.max(height, 1) / MODEL_PROJECTION;
  return {
    ...camera,
    target: camera.target.map(
      (v, i) => v + (-dx * right[i] + dy * up[i]) * scale,
    ) as Vector3,
  };
}
/** Shared perspective ray for selection and manipulation. Captured pointers may
 * be outside the viewport; callers decide whether that is an allowed action. */
export function modelCameraRay(
  camera: ModelCamera,
  x: number,
  y: number,
  width: number,
  height: number,
): { eye: Vector3; direction: Vector3 } | null {
  if (
    ![
      x,
      y,
      width,
      height,
      camera.distance,
      camera.yaw,
      camera.pitch,
      ...camera.target,
    ].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    camera.distance <= 0
  )
    return null;
  const { right, up, back, eye } = modelCameraBasis(camera);
  const nx = (((2 * x) / width - 1) * width) / height / MODEL_PROJECTION;
  const ny = (1 - (2 * y) / height) / MODEL_PROJECTION;
  const direction = right.map(
    (value, i) => value * nx + up[i] * ny - back[i],
  ) as Vector3;
  return { eye, direction };
}
const sub = (a: Vector3, b: Vector3): Vector3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
const dot = (a: Vector3, b: Vector3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vector3, b: Vector3): Vector3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Conservative slab intersection. Flat bounds, axis-parallel rays and origins
 * inside a mesh are retained for the exact triangle test. */
function boundsEntry(
  eye: Vector3,
  direction: Vector3,
  bounds: NonNullable<ModelGeometryResult['bounds']>,
): number {
  let entry = 0;
  let exit = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    if (direction[axis] === 0) {
      if (eye[axis] < bounds.min[axis] || eye[axis] > bounds.max[axis])
        return Infinity;
      continue;
    }
    const a = (bounds.min[axis] - eye[axis]) / direction[axis];
    const b = (bounds.max[axis] - eye[axis]) / direction[axis];
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (entry > exit) return Infinity;
  }
  return entry;
}

/** Two-sided triangle picking in the same camera/frustum as the viewport.
 * Returns an authored semantic ID, including for generated array instances. */
export function pickModelPart(
  geometry: ModelGeometryResult,
  camera: ModelCamera,
  x: number,
  y: number,
  width: number,
  height: number,
): string | null {
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    x < 0 ||
    y < 0 ||
    x > width ||
    y > height
  )
    return null;
  const ray = modelCameraRay(camera, x, y, width, height);
  if (!ray) return null;
  const { eye, direction } = ray;
  const { near, far } = modelCameraDepthRange(camera);
  let closest = Infinity;
  let selected: string | null = null;
  for (const mesh of geometry.meshes) {
    const entry = boundsEntry(eye, direction, mesh.bounds);
    if (!Number.isFinite(entry) || entry > closest) continue;
    const point = (index: number) =>
      mesh.positions.slice(index * 3, index * 3 + 3) as Vector3;
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const a = point(mesh.indices[i]);
      const e1 = sub(point(mesh.indices[i + 1]), a);
      const e2 = sub(point(mesh.indices[i + 2]), a);
      const p = cross(direction, e2);
      const determinant = dot(e1, p);
      if (
        Math.abs(determinant) <=
        Number.EPSILON * Math.hypot(...e1) * Math.hypot(...p) * 8
      )
        continue;
      const t = sub(eye, a);
      const u = dot(t, p) / determinant;
      if (u < 0 || u > 1) continue;
      const q = cross(t, e1);
      const v = dot(direction, q) / determinant;
      if (v < 0 || u + v > 1) continue;
      const distance = dot(e2, q) / determinant;
      // direction's camera depth is exactly one: same range as the GPU.
      if (distance >= near && distance <= far && distance < closest) {
        closest = distance;
        selected = mesh.sourcePartId;
      }
    }
  }
  return selected;
}

export function selectedModelGeometry(
  geometry: ModelGeometryResult,
  partId: string | readonly string[] | null,
): ModelGeometryResult {
  const meshes = geometry.meshes.filter((mesh) =>
    Array.isArray(partId)
      ? partId.includes(mesh.sourcePartId)
      : mesh.sourcePartId === partId,
  );
  if (!meshes.length) return geometry;
  return {
    ...geometry,
    meshes,
    bounds: {
      min: [0, 1, 2].map((axis) =>
        Math.min(...meshes.map((mesh) => mesh.bounds.min[axis])),
      ) as Vector3,
      max: [0, 1, 2].map((axis) =>
        Math.max(...meshes.map((mesh) => mesh.bounds.max[axis])),
      ) as Vector3,
    },
  };
}
