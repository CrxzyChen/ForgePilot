import type { RuntimeRenderSnapshot } from '../contracts/runtime-session-protocol.ts';
import type { NativeMeshLod } from '../resource-validation/native-mesh-lod-policy.ts';
type Payload = RuntimeRenderSnapshot['payload'];
/** Disposable primary-camera choices. No world access and no GPU handles. */
export class NativeMeshLodProjection {
  readonly bindings = new Map<string, NativeMeshLod>();
  #indices = new Map<string, number>();
  #base: Payload['drawables'] | undefined;
  #cached = new Map<string, { base: Payload['drawables'][number]; asset: NativeMeshLod['near']; draw: Payload['drawables'][number] }>();
  #last: Payload['drawables'] | undefined;
  project(base: Payload['drawables'], cameras: Payload['cameras']): Payload['drawables'] {
    if (!this.bindings.size) return base;
    if (base !== this.#base) {
      this.#base = base;
      this.#indices = new Map(base.flatMap((d, i) => d.space === '3d' && d.primitive === 'mesh3d' ? [[d.objectId, i] as const] : []));
      for (const key of this.#cached.keys()) if (!this.#indices.has(key) || !this.bindings.has(key)) this.#cached.delete(key);
    }
    const camera = cameras.find(c => c.space === '3d' && c.primary)?.worldMatrix;
    if (!camera) throw Error('NATIVE_MESH_LOD_INVALID: primary affine camera required');
    let result = base;
    for (const [object, binding] of this.bindings) {
      const index = this.#indices.get(object);
      if (index === undefined) continue;
      const draw = base[index]!, world = draw.worldMatrix;
      if (!world || draw.animation) throw Error('NATIVE_MESH_LOD_INVALID: static affine mesh required');
      const x = camera[12]! - world[12]!, y = camera[13]! - world[13]!, z = camera[14]! - world[14]!;
      const asset = binding.enabled && x * x + y * y + z * z >= binding.distance * binding.distance ? binding.far : binding.near;
      const prior = this.#cached.get(object);
      const selected = prior?.base === draw && prior.asset === asset && prior.draw.resourceLod?.resources[0] === binding.near && prior.draw.resourceLod?.resources[1] === binding.far ? prior.draw : Object.freeze({ ...draw, asset, resourceLod: Object.freeze({ version: 'native-static-mesh-lod/1' as const, resources: Object.freeze([binding.near, binding.far] as const) }) });
      this.#cached.set(object, { base: draw, asset, draw: selected });
      if (result === base) result = [...base];
      (result as Payload['drawables'][number][])[index] = selected;
    }
    if (this.#last && this.#last.length === result.length && this.#last.every((d, i) => d === result[i])) return this.#last;
    return this.#last = Object.freeze(result);
  }
}
