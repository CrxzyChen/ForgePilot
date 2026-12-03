import { isPrivateRuntimeRenderData } from '../../workspace/native-runtime-publication.ts';
import { primitiveGroupSerialization } from './primitive-group-serialization.ts';

type Row = {
  asset: unknown; texture: unknown; material: unknown;
  roughness: unknown; mirror: boolean; key: string;
};
const scalar = (value: unknown) =>
  (value === null || value === undefined || typeof value === 'string' ||
    typeof value === 'number' || typeof value === 'boolean') && !Object.is(value, -0);
function privateScalarRecord(value: unknown): boolean {
  if (value === null) return true;
  if (!isPrivateRuntimeRenderData(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || 'toJSON' in value) return false;
  const keys = Object.keys(value);
  if (keys.length > 16) return false;
  return keys.every(key => {
    const property = Object.getOwnPropertyDescriptor(value, key);
    return property !== undefined && 'value' in property && scalar(property.value);
  });
}

// Pure derived strings only. Weak keys do not keep a drawable or project alive.
// Counts conservatively include collected keys until generation retirement.
let rows = new WeakMap<object, Row>(), entries = 0, bytes = 0;
export function presentationPrimitiveGroupSerialization(
  asset: unknown, texture: unknown, material: unknown, roughness: unknown,
  mirror: boolean, owner: object,
): string {
  const reusable = isPrivateRuntimeRenderData(owner) && !('toJSON' in Array.prototype);
  const prior = reusable ? rows.get(owner) : undefined;
  if (prior && prior.asset === asset && prior.texture === texture && prior.material === material &&
    Object.is(prior.roughness, roughness) && prior.mirror === mirror) return prior.key;

  const key = primitiveGroupSerialization(asset, texture, material, roughness, mirror);
  if (!reusable || !scalar(roughness) || !privateScalarRecord(asset) ||
    !privateScalarRecord(texture) || !privateScalarRecord(material)) return key;
  // Logical storage charge, not a physical heap/RSS allowance. Oversize values
  // still serialize normally, but cannot displace or enter the retained cache.
  const charge = 256 + key.length * 2;
  if (charge > 4 * 1024 * 1024) return key;
  if (entries >= 4096 || bytes + charge > 4 * 1024 * 1024) {
    rows = new WeakMap(); entries = 0; bytes = 0;
  }
  rows.set(owner, {asset, texture, material, roughness, mirror, key});
  entries++; bytes += charge;
  return key;
}
