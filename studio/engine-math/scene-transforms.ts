import type {
  SceneDocument,
  SceneObjectDocument,
} from '../contracts/scene-documents.ts';
import type {
  Quaternion,
  RuntimeTransform3D,
  Vector3,
} from '../contracts/runtime-session-protocol.ts';
const numeric = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
const component = (o: SceneObjectDocument, type: string) =>
  o.components.find((c) => c.type === type && c.enabled !== false);
export function normalizeProjection<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, child: unknown) => {
      if (typeof child !== 'number' || !Number.isFinite(child)) return child;
      const rounded = Math.round(child * 1_000_000_000_000) / 1_000_000_000_000;
      return Object.is(rounded, -0) ? 0 : rounded;
    }),
  ) as T;
}

export function quaternionFromEuler(value: unknown): Quaternion {
  const rotation = record(value);
  const x = (numeric(rotation.x, 0) * Math.PI) / 360;
  const y = (numeric(rotation.y, 0) * Math.PI) / 360;
  const z = (numeric(rotation.z, 0) * Math.PI) / 360;
  const [sx, cx] = [Math.sin(x), Math.cos(x)];
  const [sy, cy] = [Math.sin(y), Math.cos(y)];
  const [sz, cz] = [Math.sin(z), Math.cos(z)];
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  ];
}

function transform3d(object: SceneObjectDocument): RuntimeTransform3D {
  const data = component(object, 'core:transform3d')?.data ?? {};
  const position = record(data.position);
  const scale = record(data.scale);
  return {
    position: [
      numeric(position.x, 0),
      numeric(position.y, 0),
      numeric(position.z, 0),
    ],
    rotation: quaternionFromEuler(data.rotation),
    scale: [numeric(scale.x, 1), numeric(scale.y, 1), numeric(scale.z, 1)],
  };
}

function multiplyQuaternion(left: Quaternion, right: Quaternion): Quaternion {
  const [ax, ay, az, aw] = left;
  const [bx, by, bz, bw] = right;
  const value: Quaternion = [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
  const length = Math.hypot(...value) || 1;
  return [
    value[0] / length,
    value[1] / length,
    value[2] / length,
    value[3] / length,
  ];
}

export function rotateVector3(value: Vector3, rotation: Quaternion): Vector3 {
  const [x, y, z, w] = rotation;
  const [vx, vy, vz] = value;
  const ix = w * vx + y * vz - z * vy;
  const iy = w * vy + z * vx - x * vz;
  const iz = w * vz + x * vy - y * vx;
  const iw = -x * vx - y * vy - z * vz;
  return [
    ix * w + iw * -x + iy * -z - iz * -y,
    iy * w + iw * -y + iz * -x - ix * -z,
    iz * w + iw * -z + ix * -y - iy * -x,
  ];
}

/** The canonical Scene TRS composition, shared by projection and editor tools. */
export function sceneWorldTransforms(scene: SceneDocument) {
  const objectsById = new Map(
    scene.objects.map((object) => [object.id, object]),
  );
  const worldTransformCache = new Map<string, RuntimeTransform3D>();
  const worldTransform3d = (
    object: SceneObjectDocument,
    ancestry: ReadonlySet<string> = new Set(),
  ): RuntimeTransform3D => {
    const cached = worldTransformCache.get(object.id);
    if (cached) return cached;
    const local = transform3d(object);
    if (!object.parentId || ancestry.has(object.id)) {
      worldTransformCache.set(object.id, local);
      return local;
    }
    const parent = objectsById.get(object.parentId);
    if (!parent) {
      worldTransformCache.set(object.id, local);
      return local;
    }
    const nextAncestry = new Set(ancestry).add(object.id);
    const parentWorld = worldTransform3d(parent, nextAncestry);
    const scaledLocal: Vector3 = [
      local.position[0] * parentWorld.scale[0],
      local.position[1] * parentWorld.scale[1],
      local.position[2] * parentWorld.scale[2],
    ];
    const rotatedLocal = rotateVector3(scaledLocal, parentWorld.rotation);
    const world = normalizeProjection<RuntimeTransform3D>({
      position: [
        parentWorld.position[0] + rotatedLocal[0],
        parentWorld.position[1] + rotatedLocal[1],
        parentWorld.position[2] + rotatedLocal[2],
      ],
      rotation: multiplyQuaternion(parentWorld.rotation, local.rotation),
      scale: [
        parentWorld.scale[0] * local.scale[0],
        parentWorld.scale[1] * local.scale[1],
        parentWorld.scale[2] * local.scale[2],
      ],
    });
    worldTransformCache.set(object.id, world);
    return world;
  };
  return worldTransform3d;
}
