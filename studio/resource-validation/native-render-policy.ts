import {parseBurst3D} from './native-burst3d.ts';
import { ProjectError } from '../contracts/project.ts';
import type {
  RuntimeAssetReference,
  LinearColor,
  Vector3,
} from '../contracts/runtime-session-protocol.ts';
import type { NativeAffine3D } from '../contracts/session-data.ts';

/** Frozen R15 value policy. These pure validators do not install a backend,
 * register SDK methods, load resources or claim a rendered result. */
export type { NativeRenderSelection } from '../contracts/native-render-project.ts';
import type { NativeRenderSelection } from '../contracts/native-render-project.ts';
export type NativeRenderLight = {
  id: string;
  objectId: string;
  color: LinearColor;
  intensity: number;
  ambientIntensity: number;
} & (
  | { kind: 'point'; position: Vector3; radius: number }
  | {
      kind: 'directional';
      direction: Vector3;
      shadow: null | {
        resolution: 1024;
        near: number;
        far: number;
        bias: number;
        pcfKernel: 3;
      };
    }
);
export type NativeMaterialPolicy = {
  mode: 'pbr' | 'toon';
  alpha: 'opaque' | 'mask';
  cutoff: number;
  metallic: number;
  roughness: number;
  color: LinearColor;
  doubleSided: boolean;
  textures: Partial<
    Record<'baseColor' | 'normal' | 'metallicRoughness', RuntimeAssetReference>
  >;
};
function reject(code: string, detail: string): never {
  throw new ProjectError(code, detail);
}
function record(
  value: unknown,
  allowed: readonly string[],
  required: readonly string[] = allowed,
) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    reject('NATIVE_RENDER_POLICY_INVALID', 'Expected render policy record.');
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).some((key) => !allowed.includes(key)) ||
    required.some((key) => !Object.hasOwn(v, key))
  )
    reject(
      'NATIVE_RENDER_POLICY_INVALID',
      'Unknown or missing render policy field.',
    );
  return v;
}
function number(value: unknown, minimum: number, maximum: number) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < minimum ||
    value > maximum ||
    !Number.isFinite(Math.fround(value))
  )
    reject(
      'NATIVE_RENDER_POLICY_INVALID',
      'Render policy number is outside its finite GPU range.',
    );
  return value;
}
function semantic(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 256 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value)
  )
    reject(
      'NATIVE_RENDER_POLICY_INVALID',
      'Expected semantic render identity.',
    );
  return value;
}
function color(value: unknown): LinearColor {
  if (
    typeof value !== 'string' ||
    !/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/iu.test(value)
  )
    reject(
      'NATIVE_RENDER_POLICY_INVALID',
      'Expected finite hexadecimal render color.',
    );
  return [
    Number((parseInt(value.slice(1, 3), 16) / 255).toFixed(12)),
    Number((parseInt(value.slice(3, 5), 16) / 255).toFixed(12)),
    Number((parseInt(value.slice(5, 7), 16) / 255).toFixed(12)),
    value.length === 9
      ? Number((parseInt(value.slice(7, 9), 16) / 255).toFixed(12))
      : 1,
  ];
}
export function parseNativeRenderSelection(
  value: unknown,
  manifest: unknown,
): NativeRenderSelection | undefined {
  if (value === undefined) return undefined;
  const v = record(value, ['version', 'lightProbes', 'localReflections', 'cameraExposure'], ['version']);
  if (!['game-project/9','game-project/10'].includes(String(manifest)) || v.version !== 'native-scene-render/1')
    reject(
      'NATIVE_RENDER_SELECTION_INVALID',
      'Render policy requires explicit game-project/9 and native-scene-render/1.',
    );
  if (Object.hasOwn(v, 'lightProbes') && (manifest !== 'game-project/10' || v.lightProbes !== 'native-light-probes/1'))
    reject('NATIVE_LIGHT_PROBES_SELECTION_INVALID', 'Light probes require explicit project /10 and native-light-probes/1.');
  for (const [key, expected, code] of [['localReflections', 'native-reflection-probes/1', 'NATIVE_REFLECTION_PROBES_SELECTION_INVALID'], ['cameraExposure', 'native-camera-exposure/1', 'NATIVE_CAMERA_EXPOSURE_SELECTION_INVALID']] as const)
    if (Object.hasOwn(v, key) && (manifest !== 'game-project/10' || v[key] !== expected)) reject(code, 'Capability requires its explicit project10 version.');
  return { version: 'native-scene-render/1', ...(v.lightProbes ? { lightProbes: 'native-light-probes/1' as const } : {}), ...(v.localReflections ? { localReflections: 'native-reflection-probes/1' as const } : {}), ...(v.cameraExposure ? { cameraExposure: 'native-camera-exposure/1' as const } : {}) };
}
export function parseNativeMaterialPolicy(
  value: unknown,
  resources: ReadonlyMap<string, RuntimeAssetReference>,
): NativeMaterialPolicy {
  const v = record(value, [
    'mode',
    'alpha',
    'cutoff',
    'metallic',
    'roughness',
    'color',
    'doubleSided',
    'textures',
  ]);
  if (
    !['pbr', 'toon'].includes(String(v.mode)) ||
    !['opaque', 'mask'].includes(String(v.alpha)) ||
    typeof v.doubleSided !== 'boolean'
  )
    reject(
      'NATIVE_RENDER_MATERIAL_UNSUPPORTED',
      'Expected selected PBR/Toon and opaque/alpha-mask material.',
    );
  const tint = color(v.color);
  if (tint[3] !== 1)
    reject(
      'NATIVE_RENDER_MATERIAL_UNSUPPORTED',
      'General translucent source tint is unavailable.',
    );
  const textures = record(
    v.textures,
    ['baseColor', 'normal', 'metallicRoughness'],
    [],
  );
  const resolved: NativeMaterialPolicy['textures'] = {};
  for (const key of Object.keys(textures) as Array<
    keyof NativeMaterialPolicy['textures']
  >) {
    const id = semantic(textures[key]),
      resource = resources.get(id);
    if (
      !resource ||
      resource.kind !== 'image' ||
      resource.id !== id ||
      !/^[a-f0-9]{64}$/u.test(resource.sourceHash)
    )
      reject(
        'NATIVE_RENDER_RESOURCE_INVALID',
        'Material texture must reference an admitted hash-pinned image.',
      );
    resolved[key] = { ...resource };
  }
  return {
    mode: v.mode as 'pbr' | 'toon',
    alpha: v.alpha as 'opaque' | 'mask',
    cutoff: number(v.cutoff, 0, 1),
    metallic: number(v.metallic, 0, 1),
    roughness: number(v.roughness, 0, 1),
    color: tint,
    doubleSided: v.doubleSided,
    textures: resolved,
  };
}
export function parseNativeRenderLight(
  id: unknown,
  objectId: unknown,
  value: unknown,
  world: NativeAffine3D,
): NativeRenderLight {
  const v = record(
    value,
    [
      'kind',
      'color',
      'intensity',
      'ambientIntensity',
      'radius',
      'direction',
      'shadow',
    ],
    ['kind', 'color', 'intensity', 'ambientIntensity'],
  );
  if (
    !Array.isArray(world) ||
    world.length !== 12 ||
    world.some((n) => !Number.isFinite(n) || !Number.isFinite(Math.fround(n)))
  )
    reject(
      'NATIVE_RENDER_POLICY_INVALID',
      'Expected finite detached world affine.',
    );
  const common = {
    id: semantic(id),
    objectId: semantic(objectId),
    color: color(v.color),
    intensity: number(v.intensity, 0, 16),
    ambientIntensity: number(v.ambientIntensity, 0, 1),
  };
  if (common.color[3] !== 1)
    reject('NATIVE_RENDER_POLICY_INVALID', 'Light color alpha must be1.');
  if (v.kind === 'point') {
    if (
      !Object.hasOwn(v, 'radius') ||
      Object.hasOwn(v, 'direction') ||
      Object.hasOwn(v, 'shadow')
    )
      reject(
        'NATIVE_RENDER_LIGHT_UNSUPPORTED',
        'Point lights require a radius and do not support shadows/directional fields.',
      );
    const radius = number(v.radius, 0, 100);
    if (Math.fround(radius) < 2 ** -126)
      reject(
        'NATIVE_RENDER_POLICY_INVALID',
        'Point light radius must be positive.',
      );
    if (common.ambientIntensity !== 0)
      reject(
        'NATIVE_RENDER_POLICY_INVALID',
        'Ambient fill belongs to the directional light; point ambient must be0.',
      );
    return {
      ...common,
      kind: 'point',
      radius,
      position: [world[9], world[10], world[11]],
    };
  }
  if (
    v.kind !== 'directional' ||
    Object.hasOwn(v, 'radius') ||
    !Object.hasOwn(v, 'direction') ||
    !Object.hasOwn(v, 'shadow')
  )
    reject(
      'NATIVE_RENDER_LIGHT_UNSUPPORTED',
      'Expected explicit directional light fields.',
    );
  if (
    !Array.isArray(v.direction) ||
    v.direction.length !== 3 ||
    v.direction.some((n) => typeof n !== 'number' || !Number.isFinite(n))
  )
    reject('NATIVE_RENDER_POLICY_INVALID', 'Invalid directional light vector.');
  const [x, y, z] = v.direction as [number, number, number];
  const direction = [
    world[0] * x + world[3] * y + world[6] * z,
    world[1] * x + world[4] * y + world[7] * z,
    world[2] * x + world[5] * y + world[8] * z,
  ];
  const length = Math.hypot(...direction);
  if (!(length > 1e-12) || !Number.isFinite(length))
    reject(
      'NATIVE_RENDER_POLICY_INVALID',
      'Directional vector must be nonzero.',
    );
  let shadow: Extract<NativeRenderLight, { kind: 'directional' }>['shadow'] =
    null;
  if (v.shadow !== null) {
    const s = record(v.shadow, [
      'resolution',
      'near',
      'far',
      'bias',
      'pcfKernel',
    ]);
    if (s.resolution !== 1024 || s.pcfKernel !== 3)
      reject(
        'NATIVE_RENDER_SHADOW_BUDGET',
        'Selected shadow map is bounded1024 and3x3 PCF.',
      );
    const near = number(s.near, 0.1, 100),
      far = number(s.far, 0.1, 100);
    if (far <= near)
      reject('NATIVE_RENDER_POLICY_INVALID', 'Shadow far must exceed near.');
    shadow = {
      resolution: 1024,
      pcfKernel: 3,
      near,
      far,
      bias: number(s.bias, 0, 0.01),
    };
  }
  return {
    ...common,
    kind: 'directional',
    direction: direction.map((n) => n / length) as unknown as Vector3,
    shadow,
  };
}
export function validateNativeLightCatalog(
  lights: readonly NativeRenderLight[],
) {
  if (lights.length > 5)
    reject(
      'NATIVE_RENDER_LIGHT_BUDGET',
      'At most four point and one directional lights.',
    );
  const ids = new Set<string>();
  let point = 0,
    directional = 0,
    shadows = 0;
  for (const light of lights) {
    if (ids.has(light.id))
      reject(
        'NATIVE_RENDER_POLICY_INVALID',
        'Duplicate semantic light identity.',
      );
    ids.add(light.id);
    if (light.kind === 'point') point++;
    else {
      directional++;
      if (light.shadow) shadows++;
    }
  }
  if (point > 4 || directional > 1 || shadows > 1)
    reject(
      'NATIVE_RENDER_LIGHT_BUDGET',
      'Light or shadow catalog exceeds selected budget.',
    );
  return { point, directional, shadows };
}

/** Authoring checks the same point field bounds before a transaction can apply.
 * Transform and catalog budgets remain execution-admission responsibilities. */
export function validateNativePointLightAuthoring(type: string, data: Record<string, unknown>): void {
  if (type !== 'render:point-light') return;
  parseNativeRenderLight('render:authoring-point', 'authoring:point',
    { ...data, kind: 'point', ambientIntensity: 0 },
    [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
}

/** Detached consumer preparation only. Selected source admission is separate;
 * this validator never installs capabilities. GPU layouts remain private. */
export function parseNativePointProjectionCatalog(value: unknown) {
  if (!Array.isArray(value))
    reject('NATIVE_RENDER_POLICY_INVALID', 'Expected detached light catalog.');
  const points: Array<{
    id: string;
    position: Vector3;
    radius: number;
    color: LinearColor;
    intensity: number;
  }> = [];
  for (const row of value) {
    if (!row || typeof row !== 'object' || row.kind !== 'point') continue;
    if (value.length > 5 || points.length === 4)
      reject(
        'NATIVE_RENDER_LIGHT_BUDGET',
        'At most four point and one directional lights.',
      );
    const v = record(
      row,
      [
        'id',
        'objectId',
        'burst',
        'kind',
        'position',
        'radius',
        'color',
        'intensity',
        'ambientIntensity',
      ],
      [
        'id',
        'kind',
        'position',
        'radius',
        'color',
        'intensity',
        'ambientIntensity',
      ],
    );
    if (Object.hasOwn(v,'burst')) parseBurst3D(v.burst);
    if (v.ambientIntensity !== 0)
      reject('NATIVE_RENDER_POLICY_INVALID', 'Point ambient must be0.');
    if (Object.hasOwn(v, 'objectId')) semantic(v.objectId);
    if (!Array.isArray(v.position) || v.position.length !== 3)
      reject('NATIVE_RENDER_POLICY_INVALID', 'Expected finite world position.');
    const position: Vector3 = [
      number(v.position[0], -Number.MAX_VALUE, Number.MAX_VALUE),
      number(v.position[1], -Number.MAX_VALUE, Number.MAX_VALUE),
      number(v.position[2], -Number.MAX_VALUE, Number.MAX_VALUE),
    ];
    if (!Array.isArray(v.color) || v.color.length !== 4)
      reject(
        'NATIVE_RENDER_POLICY_INVALID',
        'Expected detached linear light color.',
      );
    const linear: LinearColor = [
      number(v.color[0], 0, 1),
      number(v.color[1], 0, 1),
      number(v.color[2], 0, 1),
      number(v.color[3], 0, 1),
    ];
    if (linear[3] !== 1)
      reject('NATIVE_RENDER_POLICY_INVALID', 'Light alpha must be1.');
    const radius = number(v.radius, 0, 100);
    if (Math.fround(radius) < 2 ** -126)
      reject(
        'NATIVE_RENDER_POLICY_INVALID',
        'Point radius must be normal positive f32.',
      );
    points.push({
      id: semantic(v.id),
      position,
      radius,
      color: linear,
      intensity: number(v.intensity, 0, 16),
    });
  }
  if (points.length) {
    const ids = new Set<string>();
    let directional = 0;
    for (const row of value) {
      if (row?.kind === 'directional') directional++;
      else if (row?.kind !== 'point')
        reject('NATIVE_RENDER_POLICY_INVALID', 'Expected explicit light kind.');
      const id = semantic(row.id);
      if (ids.has(id))
        reject(
          'NATIVE_RENDER_POLICY_INVALID',
          'Duplicate semantic light identity.',
        );
      ids.add(id);
      if (Object.hasOwn(row, 'objectId')) semantic(row.objectId);
    }
    if (directional > 1)
      reject('NATIVE_RENDER_LIGHT_BUDGET', 'At most one directional light.');
  }
  return points;
}
