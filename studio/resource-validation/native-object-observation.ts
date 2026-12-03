import { ProjectError } from '../contracts/project.ts';
import { validateNativeObjectMetadata } from './native-object-state.ts';
import { type NativeObjectRecord, type NativeAffine2D } from '../contracts/session-data.ts';
import type { NativeAffine3D } from '../contracts/session-data.ts';
import type { NativeObservationIdentity } from './native-component-observation.ts';
export type NativeObjectObservation = NativeObservationIdentity & {
  version: 'native-object-observation/1';
  failed: boolean;
  object_state_model: boolean;
  transform3d_model: boolean;
  objects: Array<{
    object: string;
    exists: boolean;
    presentation: null | {
      metadata: NativeObjectRecord;
      matrix: NativeAffine2D;
      matrix3d?: NativeAffine3D;
    };
  }>;
};
function reject(code = 'NATIVE_OBSERVATION_RESPONSE'): never {
  throw new ProjectError(code, 'Invalid native object observation.');
}
function record(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) reject();
  return v as Record<string, unknown>;
}
const id = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length <= 256 &&
  /^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/u.test(v);
export function copyNativeObservationObjects(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 256)
    reject('NATIVE_OBSERVATION_INPUT');
  return Array.from(value, (v) => {
    if (!id(v)) reject('NATIVE_OBSERVATION_INPUT');
    return v;
  });
}
function matrix(value: unknown, length: number) {
  if (
    !Array.isArray(value) ||
    value.length !== length ||
    Array.from(value).some((v) => typeof v !== 'number' || !Number.isFinite(v))
  )
    reject();
}
/** Parsed reply ownership transfers to the caller only after bounded validation. */
export function validateNativeObjectObservation(
  value: unknown,
  ids: string[],
  identity: NativeObservationIdentity,
  failed: boolean,
): NativeObjectObservation {
  try {
    const v = record(value);
    if (
      Object.keys(v).sort().join(',') !==
        'object_state_model,objects,revision,session,tick,transform3d_model,version' ||
      v.version !== 'native-object-observation/1' ||
      v.session !== identity.session ||
      v.revision !== identity.revision ||
      v.tick !== identity.tick ||
      typeof v.object_state_model !== 'boolean' ||
      typeof v.transform3d_model !== 'boolean' ||
      (v.transform3d_model && !v.object_state_model) ||
      !Array.isArray(v.objects) ||
      v.objects.length !== ids.length
    )
      reject();
    for (let i = 0; i < ids.length; i++) {
      const row = record(v.objects[i]);
      if (
        Object.keys(row).sort().join(',') !== 'exists,object,presentation' ||
        row.object !== ids[i] ||
        typeof row.exists !== 'boolean'
      )
        reject();
      if (!row.exists || !v.object_state_model) {
        if (row.presentation !== null) reject();
        continue;
      }
      const p = record(row.presentation);
      if (
        Object.keys(p).sort().join(',') !==
        (v.transform3d_model ? 'matrix,matrix3d,metadata' : 'matrix,metadata')
      )
        reject();
      validateNativeObjectMetadata(p.metadata);
      matrix(p.matrix, 6);
      if (v.transform3d_model) matrix(p.matrix3d, 12);
      const m = p.metadata as NativeObjectRecord;
      if (
        m.local.parent === row.object ||
        (!m.local.enabled && m.effective.enabled) ||
        (m.effective.visible && (!m.local.visible || !m.effective.enabled))
      )
        reject();
      if (
        m.local.parent === null &&
        (m.effective.enabled !== m.local.enabled ||
          m.effective.visible !== (m.local.enabled && m.local.visible))
      )
        reject();
    }
    return { ...v, failed } as NativeObjectObservation;
  } catch {
    return reject();
  }
}
