import { ModelDocumentError } from '../contracts/model-error.ts';

export type ImportCopyOrigin = {
  kind: 'independent-copy';
  importId: string;
  modelId: string;
  resourceId: string;
  descriptorHash: string;
};

/** Historical receipt only: never dereference the original import to open a copy. */
export function readImportCopyOrigin(
  value: unknown,
  currentImportId: string,
): ImportCopyOrigin | undefined {
  if (value === undefined) return undefined;
  const fail = (): never => {
    throw new ModelDocumentError(
      'MODEL_IMPORT_ORIGIN_INVALID',
      '/origin',
      'Invalid independent-copy origin receipt.',
    );
  };
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail();
  const record = value as Record<string, unknown>;
  const fields = [
    'kind',
    'importId',
    'modelId',
    'resourceId',
    'descriptorHash',
  ];
  if (
    Object.keys(record).length !== fields.length ||
    Object.keys(record).some((key) => !fields.includes(key)) ||
    record.kind !== 'independent-copy' ||
    record.importId === currentImportId ||
    typeof record.descriptorHash !== 'string' ||
    !/^[0-9a-f]{64}$/.test(record.descriptorHash)
  )
    return fail();
  for (const key of ['importId', 'modelId', 'resourceId']) {
    const id = record[key];
    if (
      typeof id !== 'string' ||
      id.length > 4096 ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(id)
    )
      return fail();
  }
  return {
    kind: 'independent-copy',
    importId: record.importId as string,
    modelId: record.modelId as string,
    resourceId: record.resourceId as string,
    descriptorHash: record.descriptorHash,
  };
}
