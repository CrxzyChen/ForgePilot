import { ProjectError } from '../contracts/project.ts';
import { chargeNativeComponentValue } from './native-component-value.ts';

export type NativeObservationKey = { object: string; component: string };
export type NativeObservationIdentity = {
  session: string;
  revision: string;
  tick: number;
};
export type NativeComponentObservation = NativeObservationIdentity & {
  version: 'native-component-observation/1';
  failed: boolean;
  components: Array<{
    key: NativeObservationKey;
    objectExists: boolean;
    component: {
      component_type: string | null;
      enabled?: boolean;
      value: unknown;
    } | null;
  }>;
};
const id = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 256 &&
  /^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/u.test(value);
function reject(code: string): never {
  throw new ProjectError(code, 'Invalid native component observation.');
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    reject('NATIVE_OBSERVATION_INPUT');
  return value as Record<string, unknown>;
}
export function copyNativeObservationKeys(
  value: unknown,
): NativeObservationKey[] {
  if (!Array.isArray(value) || value.length > 256)
    reject('NATIVE_OBSERVATION_INPUT');
  return Array.from(value, (raw) => {
    const key = record(raw);
    if (
      Object.keys(key).sort().join(',') !== 'component,object' ||
      !id(key.object) ||
      !id(key.component)
    )
      reject('NATIVE_OBSERVATION_INPUT');
    return { object: key.object, component: key.component };
  });
}
export function copyNativeObservationIdentity(
  value: unknown,
): NativeObservationIdentity | undefined {
  if (value === undefined) return undefined;
  const v = record(value);
  if (
    Object.keys(v).sort().join(',') !== 'revision,session,tick' ||
    !id(v.session) ||
    !v.session.startsWith('session:') ||
    typeof v.revision !== 'string' ||
    v.revision.length > 256 ||
    v.revision.length === 0 ||
    !Number.isSafeInteger(v.tick) ||
    Number(v.tick) < 0
  )
    reject('NATIVE_OBSERVATION_INPUT');
  return { session: v.session, revision: v.revision, tick: Number(v.tick) };
}
/** Takes ownership of a parsed native receipt; validates before exposing any value. */
export function validateNativeComponentObservation(
  value: unknown,
  keys: NativeObservationKey[],
  identity: NativeObservationIdentity,
  failed: boolean,
): NativeComponentObservation {
  try {
    const v = record(value);
    if (
      Object.keys(v).sort().join(',') !==
        'components,revision,session,tick,version' ||
      v.version !== 'native-component-observation/1' ||
      v.session !== identity.session ||
      v.revision !== identity.revision ||
      v.tick !== identity.tick ||
      !Array.isArray(v.components) ||
      v.components.length !== keys.length
    )
      reject('NATIVE_OBSERVATION_RESPONSE');
    let bytes = 0;
    for (let i = 0; i < keys.length; i++) {
      const row = record(v.components[i]);
      if (
        Object.keys(row).sort().join(',') !== 'component,key,objectExists' ||
        typeof row.objectExists !== 'boolean'
      )
        reject('NATIVE_OBSERVATION_RESPONSE');
      const key = copyNativeObservationKeys([row.key])[0]!;
      if (
        key.object !== keys[i]!.object ||
        key.component !== keys[i]!.component
      )
        reject('NATIVE_OBSERVATION_RESPONSE');
      if (row.component !== null) {
        const c = record(row.component);
        const fields = Object.keys(c).sort().join(',');
        if (
          !row.objectExists ||
          !['component_type,value', 'component_type,enabled,value'].includes(
            fields,
          ) ||
          (c.component_type !== null && !id(c.component_type)) ||
          (Object.hasOwn(c, 'enabled') && typeof c.enabled !== 'boolean')
        )
          reject('NATIVE_OBSERVATION_RESPONSE');
        bytes += chargeNativeComponentValue(c.value, true);
        if (bytes > 1024 * 1024) reject('NATIVE_OBSERVATION_RESPONSE');
      }
    }
    return { ...v, failed } as NativeComponentObservation;
  } catch {
    return reject('NATIVE_OBSERVATION_RESPONSE');
  }
}
