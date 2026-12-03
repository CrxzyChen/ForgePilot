import { createHash } from 'node:crypto';
import { ModelDocumentError } from '../contracts/model-error.ts';

export function modelImportSettings(
  sourcePath: string,
  input: Record<string, unknown>,
) {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_IMPORT_SETTINGS_INVALID',
      '/settings',
      message,
    );
  };
  const missingNormals = input.missingNormals ?? 'reject';
  if (
    input.materialPolicy !== undefined &&
    input.materialPolicy !== 'strict' &&
    input.materialPolicy !== 'base-color-only'
  )
    fail('Invalid material conversion policy.');
  if (missingNormals !== 'reject' && missingNormals !== 'generate-flat')
    fail('Invalid missing-normal policy.');
  let objSettings: { metersPerUnit: number; upAxis: 'Y' | 'Z' } | undefined;
  if (sourcePath.toLowerCase().endsWith('.obj')) {
    const value = input.objSettings as Record<string, unknown> | undefined;
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).some(
        (key) => !['metersPerUnit', 'upAxis'].includes(key),
      ) ||
      typeof value.metersPerUnit !== 'number' ||
      !Number.isFinite(value.metersPerUnit) ||
      value.metersPerUnit <= 0 ||
      value.metersPerUnit > 1e6 ||
      !['Y', 'Z'].includes(value.upAxis as string)
    )
      fail('OBJ requires explicit positive unit scale and Y/Z up axis.');
    objSettings = {
      metersPerUnit: value!.metersPerUnit as number,
      upAxis: value!.upAxis as 'Y' | 'Z',
    };
  } else if (input.objSettings !== undefined)
    fail('OBJ settings cannot be applied to another format.');
  const settings = {
    ...(input.materialPolicy !== undefined
      ? { materialPolicy: input.materialPolicy as 'strict' | 'base-color-only' }
      : {}),
    missingNormals: missingNormals as 'reject' | 'generate-flat',
    ...(objSettings ? { objSettings } : {}),
  };
  return {
    settings,
    settingsHash: createHash('sha256')
      .update(JSON.stringify(settings))
      .digest('hex'),
  };
}
