import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { parseModelRecipe } from './model-recipe.ts';
import { queryModelResourceReferencesForIds } from './model-resource-references.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

const sha = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const identity = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]{0,180}$/u.test(value);
function fail(code: string, path: string, message: string): never {
  throw new ModelDocumentError(code, path, message);
}

/** Saved source/manifest context, never authorization to edit or proof of published geometry. */
export function queryModelContextReferences(
  root: string,
  input: Record<string, unknown>,
) {
  if (
    Object.keys(input).length !== 2 ||
    typeof input.path !== 'string' ||
    typeof input.expectedSourceHash !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(input.expectedSourceHash)
  )
    fail(
      'MODEL_CONTEXT_ARGUMENT',
      '',
      'Expected model path and exact saved source hash.',
    );
  const path = input.path as string;
  const imported = /^models\/imports\/[a-f0-9]{64}\/model\.import\.json$/u.test(
    path,
  );
  if (
    !imported &&
    !(path.startsWith('models/') && path.endsWith('.model.json'))
  )
    fail(
      'MODEL_CONTEXT_PATH',
      '/path',
      'Expected a recipe or canonical import descriptor.',
    );
  root = realpathSync(root);
  const read = (relative: string, maxBytes: number) => {
    assertModelTransactionPaths(root, [relative]);
    const info = lstatSync(join(root, relative));
    if (!info.isFile() || info.size > maxBytes)
      fail(
        'MODEL_CONTEXT_BUDGET',
        relative,
        'Context input exceeds file budget.',
      );
    const bytes = readFileSync(join(root, relative));
    if (bytes.length > maxBytes)
      fail(
        'MODEL_CONTEXT_BUDGET',
        relative,
        'Context input grew beyond file budget.',
      );
    return bytes;
  };
  const source = read(path, 2 * 1024 * 1024);
  const parse = (bytes: Buffer, documentPath: string) => {
    try {
      return record(JSON.parse(bytes.toString('utf8')));
    } catch {
      return fail(
        'MODEL_CONTEXT_DOCUMENT',
        documentPath,
        'Malformed context document.',
      );
    }
  };
  const sourceHash = sha(source);
  if (sourceHash !== input.expectedSourceHash)
    fail(
      'MODEL_CONTEXT_SOURCE_CONFLICT',
      path,
      'Saved model changed before context query.',
    );
  let modelId: string;
  if (imported) {
    const descriptor = parse(source, path);
    if (
      descriptor?.schemaVersion !== '1.0.0' ||
      descriptor.kind !== 'imported-mesh' ||
      !identity(descriptor.importId) ||
      !identity(descriptor.modelId) ||
      path !== `models/imports/${sha(descriptor.importId)}/model.import.json`
    )
      fail(
        'MODEL_CONTEXT_DESCRIPTOR',
        path,
        'Invalid import identity or canonical path.',
      );
    modelId = descriptor.modelId as string;
  } else modelId = parseModelRecipe(source.toString('utf8')).modelId;
  const manifestPath = 'assets/asset-manifest.json';
  const manifestBytes = read(manifestPath, 4 * 1024 * 1024);
  const manifest = parse(manifestBytes, manifestPath);
  if (
    manifest?.schemaVersion !== '1.0.0' ||
    !Array.isArray(manifest.assets) ||
    manifest.assets.length > 4096
  )
    fail(
      'MODEL_CONTEXT_MANIFEST',
      manifestPath,
      'Invalid or oversized resource manifest.',
    );
  const resourceIds: string[] = [];
  const seen = new Set<string>();
  for (const value of manifest.assets as unknown[]) {
    const asset = record(value);
    if (!asset || !identity(asset.id) || seen.has(asset.id))
      fail(
        'MODEL_CONTEXT_MANIFEST',
        manifestPath,
        'Missing or duplicate resource identity.',
      );
    seen.add(asset.id as string);
    const origin = record(asset.source);
    if (
      origin?.path === path &&
      (asset.kind !== 'mesh' ||
        origin.modelId !== modelId ||
        origin.type !== (imported ? 'imported-mesh' : 'model-recipe'))
    )
      fail(
        'MODEL_CONTEXT_MANIFEST',
        manifestPath,
        'Resource source identity is inconsistent with this model.',
      );
    if (
      asset.kind === 'mesh' &&
      origin?.path === path &&
      origin.modelId === modelId &&
      origin.type === (imported ? 'imported-mesh' : 'model-recipe')
    )
      resourceIds.push(asset.id as string);
  }
  resourceIds.sort();
  const result = queryModelResourceReferencesForIds(root, resourceIds);
  const manifestHash = sha(manifestBytes);
  if (
    sha(read(path, 2 * 1024 * 1024)) !== sourceHash ||
    sha(read(manifestPath, 4 * 1024 * 1024)) !== manifestHash
  )
    fail(
      'MODEL_CONTEXT_SOURCE_CONFLICT',
      path,
      'Model or manifest changed during context query.',
    );
  return {
    path,
    modelId,
    sourceHash,
    manifestHash,
    resourceIds,
    ...result,
    revision: sha(
      JSON.stringify({
        sourceHash,
        manifestHash,
        scanRevision: result.revision,
      }),
    ),
    authority:
      'Saved files only; unsaved editor content and runtime references are excluded. Re-query before changes.',
  };
}
