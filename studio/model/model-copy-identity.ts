import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { MODEL_SOURCE_SAFETY_BYTES } from './model-recipe.ts';

/** Reserve identities against authored sources, unpublished imports and published assets. */
export function guardModelCopyIdentity(
  root: string,
  input: { importId: string; modelId: string; resourceId: string },
  read: (path: string, maximum: number) => Buffer,
  owned?: { paths: ReadonlySet<string>; resourceIds: ReadonlySet<string> },
) {
  const guards: { path: string; content: string; encoding: 'base64' }[] = [];
  let entries = 0;
  let bytes = 0;
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_COPY_IDENTITY_CONFLICT',
      '/duplicate',
      message,
    );
  };
  const inspect = (path: string, manifest = false) => {
    const content = read(
      path,
      path.endsWith('.model.json') ? MODEL_SOURCE_SAFETY_BYTES : 2 * 1024 * 1024,
    );
    bytes += content.length;
    if (bytes > 64 * 1024 * 1024)
      fail('Model identity metadata budget exceeded.');
    const value = JSON.parse(content.toString('utf8'));
    const records = manifest
      ? value.assets
      : owned?.paths.has(path)
        ? []
        : [value];
    if (!Array.isArray(records)) fail('Invalid asset identity catalog.');
    for (const record of records) {
      if (!record || typeof record !== 'object')
        fail('Invalid model identity record.');
      if (manifest && owned?.resourceIds.has(record.id)) continue;
      if (
        record.modelId === input.modelId ||
        record.source?.modelId === input.modelId ||
        record.importId === input.importId ||
        record.resourceId === input.resourceId ||
        (manifest && record.id === input.resourceId)
      )
        fail(`Copy identity is already owned by ${path}.`);
    }
    guards.push({
      path,
      content: content.toString('base64'),
      encoding: 'base64',
    });
  };
  const walk = (path: string, depth: number) => {
    assertModelTransactionPaths(root, [path]);
    if (!existsSync(join(root, path))) return;
    if (depth > 32) fail('Model identity directory depth exceeded.');
    for (const entry of readdirSync(join(root, path), {
      withFileTypes: true,
    }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (++entries > 8192) fail('Model identity entry budget exceeded.');
      const child = `${path}/${entry.name}`;
      assertModelTransactionPaths(root, [child]);
      if (entry.isDirectory()) walk(child, depth + 1);
      else if (
        entry.name.endsWith('.model.json') ||
        entry.name === 'model.import.json'
      )
        inspect(child);
    }
  };
  walk('models', 0);
  const manifest = 'assets/asset-manifest.json';
  assertModelTransactionPaths(root, [manifest]);
  if (existsSync(join(root, manifest))) inspect(manifest, true);
  return guards;
}
