import { ProjectError } from '../contracts/project.ts';
import { frozenData } from './native-immutable-data.ts';
const LIMIT = 65_536;
const immutableCharges = new WeakMap<object, number>();
let valueNodeVisits = 0;
let immutableHits = 0;
export const nativeComponentChargeWork = () => ({
  valueNodeVisits,
  immutableHits,
});
function reject(): never {
  throw new ProjectError(
    'NATIVE_PROJECTION_INVALID',
    'Invalid or oversized native world projection.',
  );
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) reject();
  return value as Record<string, unknown>;
}

/** Same conservative component charge as native storage; no JSON text round trip. */
export function chargeNativeComponentValue(
  value: unknown,
  owned = false,
): number {
  let nodes = 0;
  const walk = (v: unknown, depth: number): number => {
    valueNodeVisits++;
    if (++nodes > 4096 || depth > 32) reject();
    let bytes: number;
    if (v === null || typeof v === 'boolean') bytes = 5;
    else if (typeof v === 'number') {
      if (
        !Number.isFinite(v) ||
        (Number.isInteger(v) && !Number.isSafeInteger(v))
      )
        reject();
      bytes = 32;
    } else if (typeof v === 'string') bytes = Buffer.byteLength(v) * 6 + 2;
    else if (Array.isArray(v)) {
      bytes = 2;
      for (const item of v) bytes += walk(item, depth + 1) + 1;
    } else {
      const object = record(v);
      bytes = 2;
      if (owned) {
        // Exclusively transferred parsed/cloned data has no caller accessors or
        // concurrent mutation. Enumerate its own fields without a temporary list.
        for (const name in object) {
          if (!Object.hasOwn(object, name)) continue;
          bytes +=
            Buffer.byteLength(name) * 6 + 4 + walk(object[name], depth + 1);
          if (bytes > LIMIT) reject();
        }
      } else {
        // Public inputs keep the existing snapshot of enumerable keys, including
        // its behavior if reading a caller-owned field changes another field.
        for (const name of Object.keys(object)) {
          bytes +=
            Buffer.byteLength(name) * 6 + 4 + walk(object[name], depth + 1);
          if (bytes > LIMIT) reject();
        }
      }
    }
    if (bytes > LIMIT) reject();
    return bytes;
  };
  return walk(value, 0);
}

/** Internal prepared-definition path; never substitute for caller-owned input validation. */
export function chargePreparedNativeComponentValue(value: unknown): number {
  if (value !== null && typeof value === 'object') {
    const cached = immutableCharges.get(value);
    if (cached !== undefined) {
      immutableHits++;
      return cached;
    }
  }
  const bytes = chargeNativeComponentValue(value);
  // Only cache completely validated, immutable plain data. Weak keys retain no
  // project revision; mutable/public-accessor and transferred data keep full walks.
  if (value !== null && typeof value === 'object' && frozenData(value))
    immutableCharges.set(value, bytes);
  return bytes;
}
