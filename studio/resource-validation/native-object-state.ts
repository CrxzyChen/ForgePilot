import type { NativeAffine2D } from '../contracts/session-data.ts';
import { ProjectError } from '../contracts/project.ts';
export type StoredMetadata = {
  name: string;
  parent: string | null;
  enabled: boolean;
  visible: boolean;
  order: number;
  effectiveEnabled: boolean;
  effectiveVisible: boolean;
  version: number;
};
export function rejectObjectProjection(): never {
  throw new ProjectError(
    'NATIVE_PROJECTION_INVALID',
    'Invalid native object state or transform projection.',
  );
}
const reject: () => never = rejectObjectProjection;
const ROOT_FIELDS = ['local', 'effective', 'version'] as const;
const LOCAL_FIELDS = ['name', 'parent', 'enabled', 'visible', 'order'] as const;
const EFFECTIVE_FIELDS = ['enabled', 'visible'] as const;
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) reject();
  return value as Record<string, unknown>;
}
export function id(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 256 ||
    !/^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/u.test(value)
  )
    reject();
  return value;
}
function exact(value: Record<string, unknown>, names: readonly string[]) {
  let count = 0;
  for (const name in value) {
    if (Object.hasOwn(value, name) && ++count > names.length) reject();
  }
  if (count !== names.length) reject();
  for (const name of names) if (!Object.hasOwn(value, name)) reject();
}

export function metadata(value: unknown): StoredMetadata {
  const v = record(value),
    local = record(v.local),
    effective = record(v.effective);
  exact(v, ROOT_FIELDS);
  exact(local, LOCAL_FIELDS);
  exact(effective, EFFECTIVE_FIELDS);
  const { name, parent, enabled, visible, order } = local;
  const effectiveEnabled = effective.enabled,
    effectiveVisible = effective.visible;
  const version = v.version;
  if (
    typeof name !== 'string' ||
    name.length < 1 ||
    name.length > 240 ||
    typeof enabled !== 'boolean' ||
    typeof visible !== 'boolean' ||
    typeof order !== 'number' ||
    !Number.isSafeInteger(order) ||
    order < 0 ||
    typeof effectiveEnabled !== 'boolean' ||
    typeof effectiveVisible !== 'boolean' ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 0
  )
    reject();
  let points = 0;
  for (const _point of name) if (++points > 120) reject();
  const parentId = parent === null ? null : id(parent);
  // All fields are scalars after validation. Copy this fixed schema directly;
  // do not traverse it again through generic cloning or re-read input getters.
  return {
    name,
    parent: parentId,
    enabled,
    visible,
    order,
    effectiveEnabled,
    effectiveVisible,
    version,
  };
}
export function matrix(value: unknown): NativeAffine2D {
  if (
    !Array.isArray(value) ||
    value.length !== 6 ||
    value.some((v) => typeof v !== 'number' || !Number.isFinite(v))
  )
    reject();
  return [...value] as NativeAffine2D;
}
/** Validate a bounded native observation record without installing a graph. */
export function validateNativeObjectMetadata(value: unknown): void {
  metadata(value);
}
export function entries<T>(
  value: unknown,
  parse: (v: unknown) => T,
): Map<string, T | null> {
  if (!Array.isArray(value) || value.length > 65536) reject();
  const result = new Map<string, T | null>();
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length !== 2) reject();
    const key = id(pair[0]);
    if (result.has(key)) reject();
    result.set(key, pair[1] === null ? null : parse(pair[1]));
  }
  return result;
}
