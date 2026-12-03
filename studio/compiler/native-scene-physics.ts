import {physicsAssemblies,validatePhysicsAssemblies} from './native-physics-assemblies.ts';
import type {PhysicsAssembly} from '../contracts/physics-assemblies.ts';
import {physicsConstraints} from './native-physics-constraints.ts';
import type {PhysicsConstraints} from '../contracts/physics-constraints.ts';
import type {
  NativeCompiledPhysics,
  Body,
  Key,
} from '../contracts/compiled-project.ts';
import { ProjectError } from '../contracts/project.ts';
import {selectedTerrain} from '../resource-validation/native-terrain.ts';
import type { SceneDocument } from '../contracts/scene-documents.ts';

export type NativeScenePhysics = {
  version: 'native-scene-physics/1' | 'native-scene-physics/2' | 'native-scene-physics/3' | 'native-scene-physics/4';
  assemblies?:PhysicsAssembly[];
  compounds?:PhysicsConstraints['compounds'];
  joints?:PhysicsConstraints['joints'];
  dimension: '2d' | '3d';
  gravity: number[];
  capacity: number;
  layers: Array<{ name: string; collidesWith: string[]; restitution?: number }>;
};
function fail(code: string, at: string): never {
  throw new ProjectError(code, at);
}
function record(
  value: unknown,
  allowed: string[],
  at: string,
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('NATIVE_PHYSICS_CONFIG', at);
  const result = value as Record<string, unknown>;
  for (const key of Object.keys(result))
    if (!allowed.includes(key))
      fail('NATIVE_PHYSICS_FIELD_UNKNOWN', `${at}/${key}`);
  return result;
}
function number(value: unknown, min: number, max: number, at: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    fail('NATIVE_PHYSICS_RANGE', at);
  return value;
}
function vector(
  value: unknown,
  axes: string[],
  bound: number,
  at: string,
): number[] {
  const v = record(value, axes, at);
  return axes.map((axis) => number(v[axis], -bound, bound, `${at}/${axis}`));
}
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Strict selection shared by compilation and discovery; no scene or solver work. */
export function nativeScenePhysics(
  value: unknown,
  version: unknown,
): NativeScenePhysics | undefined {
  if (value === undefined) return undefined;
  const p = record(
    value,
    ['version', 'dimension', 'gravity', 'capacity', 'layers', ...(['native-scene-physics/3','native-scene-physics/4'].includes(String((value as {version?:unknown})?.version))?['compounds','joints']:[]), ...((value as {version?:unknown})?.version==='native-scene-physics/4'?['assemblies']:[])],
    'physics',
  );
  if (
    !['native-scene-physics/1', 'native-scene-physics/2','native-scene-physics/3','native-scene-physics/4'].includes(
      String(p.version),
    ) ||
    !(
      (version === 'game-project/6' && p.dimension === '2d') ||
      (version === 'game-project/7' && p.dimension === '3d') ||
      ((version === 'game-project/8' || version === 'game-project/9' || version === 'game-project/10') &&
        ['2d', '3d'].includes(String(p.dimension)))
    )
  )
    fail('NATIVE_PHYSICS_SELECTION', 'physics/version or dimension');
  if(p.version==='native-scene-physics/4'&&p.dimension!=='3d')fail('NATIVE_PHYSICS_SELECTION','physics/dimension');
  const n = p.dimension === '2d' ? 2 : 3;
  if (!Array.isArray(p.gravity) || p.gravity.length !== n)
    fail('NATIVE_PHYSICS_CONFIG', 'physics/gravity');
  const gravity = p.gravity.map((v, i) =>
    number(v, -1000, 1000, `physics/gravity/${i}`),
  );
  const capacity = number(p.capacity, 1, 8192, 'physics/capacity');
  if (!Number.isInteger(capacity))
    fail('NATIVE_PHYSICS_CONFIG', 'physics/capacity');
  if (!Array.isArray(p.layers) || p.layers.length < 1 || p.layers.length > 32)
    fail('NATIVE_PHYSICS_LAYERS', 'physics/layers');
  const layers = p.layers.map((entry, i) => {
    const at = `physics/layers/${i}`;
    const continued = p.version !== 'native-scene-physics/1';
    const layer = record(
      entry,
      continued
        ? ['name', 'collidesWith', 'restitution']
        : ['name', 'collidesWith'],
      at,
    );
    if (
      typeof layer.name !== 'string' ||
      !/^[a-z][a-z0-9_-]{0,63}$/u.test(layer.name) ||
      !Array.isArray(layer.collidesWith) ||
      layer.collidesWith.length > 32 ||
      layer.collidesWith.some((name) => typeof name !== 'string') ||
      new Set(layer.collidesWith).size !== layer.collidesWith.length
    )
      fail('NATIVE_PHYSICS_LAYERS', at);
    return {
      name: layer.name,
      collidesWith: [...layer.collidesWith] as string[],
      ...(continued
        ? { restitution: number(layer.restitution, 0, 1, `${at}/restitution`) }
        : {}),
    };
  });
  const names = new Set(layers.map((l) => l.name));
  if (
    names.size !== layers.length ||
    layers.some((l) => l.collidesWith.some((name) => !names.has(name)))
  )
    fail('NATIVE_PHYSICS_LAYERS', 'physics/layers');
  return {
    version: p.version as NativeScenePhysics['version'],
    dimension: p.dimension as '2d' | '3d',
    gravity,
    capacity,
    ...(['native-scene-physics/3','native-scene-physics/4'].includes(String(p.version))?physicsConstraints(p.compounds,p.joints,n,p.version==='native-scene-physics/4'):{}),
    ...(p.version==='native-scene-physics/4'?{assemblies:physicsAssemblies(p.assemblies)}:{}),
    layers: layers.sort((a, b) => order(a.name, b.name)),
  };
}

export function nativePhysicsTypes(physics?: NativeScenePhysics): string[] {
  return physics
    ? [
        `physics:collider${physics.dimension}`,
        `physics:rigidbody${physics.dimension}`,
      ]
    : [];
}

/** Cold compiler: scene data remains authoritative; no VM or mutable world lives here. */
export function compileNativeScenePhysics(
  scene: Pick<SceneDocument, 'objects'>,
  config: NativeScenePhysics | undefined,
): NativeCompiledPhysics | undefined {
  if (!config) return undefined;
  const axes = config.dimension === '2d' ? ['x', 'y'] : ['x', 'y', 'z'];
  const types = nativePhysicsTypes(config);
  const [colliderType, rigidType] = types;
  const transformType = `core:transform${config.dimension}`;
  const layers = new Map(
    config.layers.map((layer, index) => [
      layer.name,
      { ...layer, bit: (2 ** index) >>> 0 },
    ]),
  );
  const compounds=new Map((config.compounds??[]).map(c=>[c.body,c.parts]));
  const usedCompounds=new Set<string>();
  const bodies: Body[] = [];
  const owned: Key[] = [];
  for (const object of scene.objects) {
    const terrain=selectedTerrain(object);
    const physical = object.components.filter((c) =>
      /^physics:(collider|rigidbody)[23]d$/u.test(c.type),
    );
    if (!physical.length) continue;
    const at = object.id;
    if (
      !object.enabled ||
      object.parentId !== null ||
      object.id.length > 128 ||
      physical.some((c) => !c.enabled || !types.includes(c.type))
    )
      fail('NATIVE_PHYSICS_OBJECT_UNSUPPORTED', at);
    const colliders = physical.filter((c) => c.type === colliderType);
    const rigids = physical.filter((c) => c.type === rigidType);
    const transforms = object.components.filter(
      (c) => c.type === transformType,
    );
    if (
      colliders.length !== 1 ||
      rigids.length > 1 ||
      transforms.length !== 1 ||
      !transforms[0]!.enabled
    )
      fail('NATIVE_PHYSICS_COMPOSITION', at);
    const transform = transforms[0]!;
    const collider = colliders[0]!;
    const c = record(
      collider.data,
      ['shape', 'isTrigger', 'size', 'offset', 'layer'],
      `${at}/${collider.id}`,
    );
    const scale = vector(
      transform.data.scale,
      axes,
      1e9,
      `${at}/${transform.id}/scale`,
    );
    if (scale.some((v) => v <= 0))
      fail('NATIVE_PHYSICS_GEOMETRY', `${at}/scale`);
    const size = vector(c.size, axes, 1e9, `${at}/${collider.id}/size`);
    const extent = size.map((v, i) =>
      number((v * scale[i]!) / 2, 0.001, 1000, `${at}/extent/${i}`),
    );
    const offset = vector(
      c.offset,
      axes,
      1e9,
      `${at}/${collider.id}/offset`,
    ).map((v, i) => number(v * scale[i]!, -1000, 1000, `${at}/offset/${i}`));
    const ball = c.shape === (config.dimension === '2d' ? 'circle' : 'sphere');
    const capsule = config.dimension === '3d' && c.shape === 'capsule';
    const compound=['native-scene-physics/3','native-scene-physics/4'].includes(config.version)&&c.shape==='compound';
    if(compound){if(!compounds.has(at)||scale.some(v=>v!==1)||size.some(v=>v!==1))fail('NATIVE_PHYSICS_COMPOUND_SELECTION',at);usedCompounds.add(at);}
    const heightfield=config.dimension==='3d'&&c.shape==='heightfield'&&!!terrain;
    if (
      (c.shape !== 'box' && !ball && !capsule && !heightfield && !compound) ||
      (ball && extent.some((v) => v !== extent[0])) ||
      (capsule && (extent[0] !== extent[2] || extent[1]! - extent[0]! < 0.001))
    )
      fail('NATIVE_PHYSICS_GEOMETRY', `${at}/${collider.id}/shape`);
    if (
      typeof c.isTrigger !== 'boolean' ||
      typeof c.layer !== 'string' ||
      !layers.has(c.layer)
    )
      fail('NATIVE_PHYSICS_LAYERS', `${at}/${collider.id}`);
    const layer = layers.get(c.layer)!;
    let motion: Body['motion'] = 'fixed';
    let velocity = axes.map(() => 0);
    let dynamics: Body['dynamics'];
    let mass: number | undefined;
    if (rigids.length) {
      const rigid = rigids[0]!;
      const r = record(
        rigid.data,
        ['bodyType', 'velocity', 'gravityScale', 'mass', 'linearDamping'],
        `${at}/${rigid.id}`,
      );
      if (!['static', 'dynamic', 'kinematic'].includes(String(r.bodyType)))
        fail('NATIVE_PHYSICS_MOTION', `${at}/${rigid.id}/bodyType`);
      motion =
        r.bodyType === 'static' ? 'fixed' : (r.bodyType as Body['motion']);
      velocity = vector(r.velocity, axes, 1000, `${at}/${rigid.id}/velocity`);
      mass = number(r.mass, 0.01, 1000, `${at}/${rigid.id}/mass`);
      const gravityScale = number(
        r.gravityScale,
        -1000,
        1000,
        `${at}/${rigid.id}/gravityScale`,
      );
      const damping = number(
        r.linearDamping,
        0,
        1000,
        `${at}/${rigid.id}/linearDamping`,
      );
      if (motion === 'dynamic')
        dynamics = { gravity_scale: gravityScale, linear_damping: damping };
      else {
        if (
          mass !== 1 ||
          gravityScale !== 0 ||
          damping !== 0 ||
          (motion === 'fixed' && velocity.some((v) => v !== 0))
        )
          fail('NATIVE_PHYSICS_MOTION', `${at}/${rigid.id}`);
        mass = undefined;
      }
    }
    const key = { object: at, component: transform.id };
    if(heightfield&&(motion!=='fixed'||c.isTrigger||offset.some(v=>v!==0)||mass!==undefined))fail('TERRAIN_PHYSICS_COMPOSITION',at);
    owned.push(key, ...physical.map((c) => ({ object: at, component: c.id })));
    bodies.push({
      id: at,
      transform: key,
      motion,
      velocity,
      shape: compound?{kind:'compound',parts:compounds.get(at)!}:heightfield ? {kind:'heightfield',...terrain!} : ball
        ? { kind: 'ball', radius: extent[0]! }
        : capsule
          ? {
              kind: 'capsule',
              radius: extent[0]!,
              half_height: extent[1]! - extent[0]!,
            }
          : { kind: 'box', half_extents: extent },
      density: 1,
      restitution:
        config.version !== 'native-scene-physics/1' ? layer.restitution! : 0,
      friction: 0.5,
      sensor: c.isTrigger,
      memberships: layer.bit,
      filter: layer.collidesWith.reduce(
        (mask, name) => (mask | layers.get(name)!.bit) >>> 0,
        0,
      ),
      collider: { offset, ...(mass === undefined ? {} : { mass }) },
      ...(dynamics ? { dynamics } : {}),
    });
  }
  if(usedCompounds.size!==compounds.size)fail('NATIVE_PHYSICS_COMPOUND_UNUSED','physics/compounds');
  const byId=new Map(bodies.map(b=>[b.id,b]));
  for(const j of config.joints??[]){const a=byId.get(j.body1),b=byId.get(j.body2);if(!a||!b||j.body1===j.body2)fail('NATIVE_PHYSICS_JOINT_ENDPOINT',j.id);if(a.motion!=='dynamic'&&b.motion!=='dynamic')fail('NATIVE_PHYSICS_JOINT_MOTION',j.id);}
  if(config.assemblies)validatePhysicsAssemblies(config.assemblies,bodies,config.joints!);
  if (bodies.length > config.capacity)
    fail('NATIVE_PHYSICS_CAPACITY', 'physics/capacity');
  return {
    physics: {
      version:
        config.version === 'native-scene-physics/4'?'native-physics/6':config.version === 'native-scene-physics/3'?'native-physics/5':config.version === 'native-scene-physics/2'
          ? 'native-physics/4'
          : 'native-physics/3',
      ...(['native-scene-physics/3','native-scene-physics/4'].includes(config.version)?{joints:config.joints!}:{}),
      ...(config.assemblies?{assemblies:config.assemblies}:{}),
      world: {
        dimension: config.dimension,
        gravity: config.gravity,
        capacity: config.capacity,
        bodies: bodies.sort((a, b) => order(a.id, b.id)),
      },
    },
    engine_write_policy: {
      version: 'native-engine-write-policy/2',
      components: owned.sort(
        (a, b) => order(a.object, b.object) || order(a.component, b.component),
      ),
      component_types: types,
    },
  };
}
