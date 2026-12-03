import { ProjectError } from '../contracts/project.ts';
import { preserveNativeJsonNumber } from './native-json-number.ts';

/** Trusted application composition only; never accept this from gameplay/MCP. */
export type NativeSaveConfiguration = { root: string; gameId: string };

export type NativePersistentSave = {
  version: 'native-persistent-save/1' | 'native-persistent-save/2';
  projectRevision: string;
  scene: string;
  /** JSON text preserves -0, which ordinary JSON.stringify would turn into 0. */
  checkpointJson: string;
};

export function encodeNativeCheckpoint(checkpoint: unknown): string {
  try {
    const text = JSON.stringify(checkpoint, (_key, value) => {
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw Error('Nonfinite value');
        if (Object.is(value, -0)) return preserveNativeJsonNumber(_key, value);
      }
      if (
        value === undefined ||
        typeof value === 'function' ||
        typeof value === 'symbol'
      )
        throw Error('Non-JSON value');
      return value;
    });
    if (typeof text !== 'string') throw Error('Missing checkpoint');
    return text;
  } catch {
    throw new ProjectError(
      'NATIVE_SAVE_DATA_INVALID',
      'Checkpoint must contain finite JSON.',
    );
  }
}

export function readNativePersistentSave(
  data: unknown,
  revision: string,
  scene: string,
  version: NativePersistentSave['version'] = 'native-persistent-save/1',
): NativePersistentSave {
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new ProjectError(
      'NATIVE_SAVE_FORMAT',
      'Expected a native save envelope.',
    );
  const value = data as Record<string, unknown>;
  if (
    value.version !== version ||
    Object.keys(value).sort().join(',') !==
      'checkpointJson,projectRevision,scene,version' ||
    typeof value.checkpointJson !== 'string'
  )
    throw new ProjectError(
      'NATIVE_SAVE_FORMAT',
      'Unsupported native save envelope.',
    );
  if (value.projectRevision !== revision || value.scene !== scene)
    throw new ProjectError(
      'NATIVE_SAVE_REVISION_CONFLICT',
      'Save requires the same project dependencies and scene.',
    );
  return value as NativePersistentSave;
}
