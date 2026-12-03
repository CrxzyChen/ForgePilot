import { ProjectError } from '../contracts/project.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type {
  LinearColor,
  RuntimeAssetReference,
} from '../contracts/runtime-session-protocol.ts';

export const NATIVE_RENDER3D_TYPES = [
  'render:camera3d',
  'render:mesh3d',
  'render:material',
] as const;
function reject(message: string): never {
  throw new ProjectError('NATIVE_RENDER_UNSUPPORTED', message);
}
const round = (n: number) => Math.round(n * 1e12) / 1e12;
function number(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value))
    reject('Invalid native 3D numeric field');
  return value;
}
function color(value: unknown, fallback: LinearColor): LinearColor {
  if (value === undefined) return fallback;
  if (
    typeof value !== 'string' ||
    !/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/u.test(value)
  )
    reject('Invalid native 3D color');
  return [
    round(parseInt(value.slice(1, 3), 16) / 255),
    round(parseInt(value.slice(3, 5), 16) / 255),
    round(parseInt(value.slice(5, 7), 16) / 255),
    value.length === 9 ? round(parseInt(value.slice(7, 9), 16) / 255) : 1,
  ];
}
/** Source admission shared by build preflight and live incremental conversion. */
export function native3dComponents(
  object: SceneObjectDocument,
  resources: ReadonlyMap<string, RuntimeAssetReference> = new Map(),
) {
  const selected = new Map<string, SceneObjectDocument['components'][number]>();
  for (const c of object.components) {
    if (
      c.type.startsWith('render:') &&
      c.type !== 'render:animation' &&
      !NATIVE_RENDER3D_TYPES.some((t) => t === c.type)
    )
      reject(`Missing native 3D renderer: ${c.type}`);
    if (!c.enabled) continue;
    if (NATIVE_RENDER3D_TYPES.some((t) => t === c.type)) {
      if (selected.has(c.type))
        reject(`Duplicate native 3D component: ${c.type}`);
      selected.set(c.type, c);
    }
  }
  const camera = selected.get('render:camera3d'),
    mesh = selected.get('render:mesh3d'),
    material = selected.get('render:material');
  if (
    mesh &&
    ((mesh.data.primitive ?? 'cube') !== 'cube' ||
      (mesh.data.material ?? '') !== '')
  )
    reject(
      'Native material resources and non-cube primitives require an adapter',
    );
  const meshId = mesh?.data.mesh ?? '';
  const asset =
    typeof meshId === 'string' && meshId !== ''
      ? resources.get(meshId)
      : undefined;
  if (
    typeof meshId !== 'string' ||
    (meshId !== '' && (!asset || asset.kind !== 'mesh'))
  )
    reject('Native mesh resource ID is invalid or not declared');
  const textureId = material?.data.texture ?? '';
  const texture =
    typeof textureId === 'string' && textureId !== ''
      ? resources.get(textureId)
      : undefined;
  if (
    typeof textureId !== 'string' ||
    (textureId !== '' && (!texture || texture.kind !== 'image'))
  )
    reject('Native image resource ID is invalid or not declared');
  const roughness = number(material?.data.roughness, 0.7);
  if (roughness < 0 || roughness > 1)
    reject('Native roughness must be within [0,1]');
  const fov = number(camera?.data.fieldOfView, 60),
    near = number(camera?.data.near, 0.1),
    far = number(camera?.data.far, 1000);
  if (
    fov <= 0 ||
    fov >= 180 ||
    near <= 0 ||
    Math.fround(near) <= 0 ||
    Math.fround((fov * Math.PI) / 180) <= 0 ||
    Math.fround((fov * Math.PI) / 180) >= Math.fround(Math.PI) ||
    far <= near ||
    ![near, far].every((v) => Number.isFinite(Math.fround(v))) ||
    Math.fround(far) <= Math.fround(near)
  )
    reject('Invalid native camera projection');
  // Resource materials already own their colors. Only unmaterialed primitives
  // need the placeholder tint; a missing/disabled override is neutral for assets.
  const tint = color(
    material?.data.color,
    asset && !material ? [1, 1, 1, 1] : [0.55, 0.65, 0.72, 1],
  );
  if (tint[3] !== 1)
    reject(
      'Native transparent primitive materials require the transparency adapter',
    );
  return {
    asset,
    texture,
    camera,
    mesh,
    roughness,
    fov,
    near,
    far,
    tint,
    clear: color(camera?.data.clearColor, [0.03, 0.05, 0.075, 1]),
  };
}
