import type { NativeControllerMorphGpuInput } from '../contracts/native-controller-morph-gpu.ts';
import type { AnimationMatrix } from '../contracts/animation-bindings.ts';
import { invertAnimationMatrix } from '../engine-math/animation-math.ts';
function fail(): never { throw Error('NATIVE_CONTROLLER_MORPH_GPU_INVALID'); }
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);
const id = (v: unknown, prefix: string): v is string => typeof v === 'string' && v.length <= 160
  && v.startsWith(prefix) && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
function record(value: unknown, fields: string[], optional: string[] = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  const r = value as Record<string, unknown>;
  if (Object.keys(r).some(k => !fields.includes(k) && !optional.includes(k)) || fields.some(f => !Object.hasOwn(r,f))) fail();
  return r;
}
function vector(value: unknown, n: number) {
  if (!Array.isArray(value) || value.length !== n) fail();
  return Array.from(value, v => { if (typeof v !== 'number' || !Number.isFinite(v) || !Number.isFinite(Math.fround(v))) fail(); return v; });
}
const weight = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= -1 && v <= 1;
const ownedInputs = new WeakSet<NativeControllerMorphGpuInput>();
export function isOwnedNativeControllerMorphGpuInput(input: NativeControllerMorphGpuInput) { return ownedInputs.has(input); }
function own(input: NativeControllerMorphGpuInput): NativeControllerMorphGpuInput {
  const result=Object.freeze({...input,targetIds:Object.freeze([...input.targetIds]) as readonly [string,string],
    defaultWeights:Object.freeze([...input.defaultWeights]) as readonly [number,number],
    partTransform:input.partTransform===null?null:Object.freeze([...input.partTransform]),
    inverseTransform:input.inverseTransform===null?null:Object.freeze([...input.inverseTransform])});
  ownedInputs.add(result);return result;
}
/** Caller has verified the actual profile/base bytes. Cold packing is not hash verification. */
export function compileNativeControllerMorphGpuInput(value: unknown, verifiedProfileHash: string, verifiedBaseHash: string): NativeControllerMorphGpuInput {
  const r = record(value,['version','baseSourceHash','cornerIds','targets'],['partTransform']);
  if (r.version !== 'native-controller-morph/1' || !hash(verifiedProfileHash) || !hash(verifiedBaseHash)
    || r.baseSourceHash !== verifiedBaseHash || !Array.isArray(r.cornerIds) || r.cornerIds.length !== 1536
    || !Array.isArray(r.targets) || r.targets.length !== 2) fail();
  const corners = Array.from(r.cornerIds,v => {if(!id(v,'vertex:')) fail(); return v;});
  const known = new Set(corners), names = new Set<string>(), ids = new Set<string>();
  let count = 0;
  const targets = r.targets.map(t => {
    const row = record(t,['id','name','defaultWeight','deltas']);
    if (!id(row.id,'morph:') || ids.has(row.id) || typeof row.name !== 'string' || row.name.length > 160 || !row.name.trim()
      || names.has(row.name) || !weight(row.defaultWeight) || !Array.isArray(row.deltas)) fail();
    ids.add(row.id); names.add(row.name); count += row.deltas.length; if(count>3072)fail();
    const deltas = new Map<string, number[][]>();
    for (const d of row.deltas) {
      const delta = record(d,['vertexId','position'],['normal','tangent']);
      if (!id(delta.vertexId,'vertex:') || !known.has(delta.vertexId) || deltas.has(delta.vertexId)) fail();
      const p = vector(delta.position,3), n = delta.normal == null ? [0,0,0] : vector(delta.normal,3),
        t = delta.tangent == null ? [0,0,0] : vector(delta.tangent,3);
      deltas.set(delta.vertexId,[[...p,0],[...n,delta.normal==null?0:1],[...t,delta.tangent==null?0:1]]);
    }
    return {id:row.id,weight:row.defaultWeight,deltas};
  }).sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const packed = new Float32Array(1536*24);
  corners.forEach((corner,i) => targets.forEach((target,j) => {
    const delta = target.deltas.get(corner); if(delta)packed.set(delta.flat(),i*24+j*12);
  }));
  let partTransform: number[] | null = null, inverseTransform: number[] | null = null;
  if (r.partTransform != null) {
    partTransform = vector(r.partTransform,16);
    inverseTransform = invertAnimationMatrix(partTransform as AnimationMatrix);
    vector(inverseTransform,16);
  }
  // Validate bounded shape/counts before serialization, including sparse delta count.
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength > 256*1024) fail();
  return own({profileHash:verifiedProfileHash,baseHash:verifiedBaseHash,targetIds:[targets[0]!.id,targets[1]!.id],
    defaultWeights:[targets[0]!.weight,targets[1]!.weight],deltas:packed,partTransform,inverseTransform});
}
export function nativeControllerMorphGpuWeights(input: NativeControllerMorphGpuInput, value: Readonly<Record<string, number>>): [number,number] {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 2
    || Object.entries(value).some(([id,w]) => !input.targetIds.includes(id) || !weight(w))) fail();
  return [value[input.targetIds[0]] ?? input.defaultWeights[0],value[input.targetIds[1]] ?? input.defaultWeights[1]];
}
/** Cold contiguous renderer partition; source semantic order was admitted above. */
export function nativeControllerMorphGpuPart(input: NativeControllerMorphGpuInput, first: number, count: number): NativeControllerMorphGpuInput {
  if (!Number.isSafeInteger(first) || first < 0 || !Number.isSafeInteger(count) || count < 1 || count > 1536
    || first+count > input.deltas.length/24) fail();
  return own({...input,targetIds:[...input.targetIds],defaultWeights:[...input.defaultWeights],
    partTransform:input.partTransform?.slice() ?? null,inverseTransform:input.inverseTransform?.slice() ?? null,
    deltas:input.deltas.slice(first*24,(first+count)*24)});
}
