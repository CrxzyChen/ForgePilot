import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseMaterialSource } from './material-source.ts';
import { type ModelRecipe } from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
/** Capture immutable dependency bytes for both build input and transaction guards. */
export function loadProjectMaterialDependencies(
  root: string,
  recipes: ModelRecipe[],
  candidateFiles?: ReadonlyMap<string, Buffer | null>,
) {
  const ids = [
    ...new Set(
      recipes.flatMap((r) =>
        r.materials.flatMap((m) =>
          m.sourceMaterialId ? [m.sourceMaterialId] : [],
        ),
      ),
    ),
  ].sort();
  const sources = new Map<string, string>(),
    guards: Array<{ path: string; content: string }> = [];
  if (!ids.length) return { sources, guards };
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError('MATERIAL_DEPENDENCY_INVALID', path, message);
  };
  const read = (path: string, limit: number) => {
    assertModelTransactionPaths(root, [path]);
    if (candidateFiles?.has(path)) {
      const bytes = candidateFiles.get(path);
      if (!bytes)
        return fail(
          path,
          'Material dependency is deleted by this transaction.',
        );
      if (bytes.length > limit)
        fail(path, 'Dependency exceeds its byte budget.');
      return bytes;
    }
    let stat;
    try {
      stat = lstatSync(join(root, path));
    } catch {
      return fail(path, 'Material dependency is missing.');
    }
    if (!stat.isFile() || stat.size > limit)
      fail(path, 'Dependency is not a bounded regular file.');
    return readFileSync(join(root, path));
  };
  const manifestPath = 'assets/asset-manifest.json',
    manifestBytes = read(manifestPath, 16_000_000);
  let manifest;
  try {
    manifest = JSON.parse(manifestBytes.toString('utf8'));
  } catch {
    return fail(manifestPath, 'Invalid asset manifest.');
  }
  if (
    manifest?.schemaVersion !== '1.0.0' ||
    !Array.isArray(manifest.assets) ||
    manifest.assets.some((a: unknown) => !a || typeof a !== 'object')
  )
    fail(manifestPath, 'Invalid asset manifest.');
  guards.push({ path: manifestPath, content: manifestBytes.toString('utf8') });
  let total = 0;
  for (const id of ids) {
    const matches = manifest.assets.filter((a: { id: string }) => a.id === id),
      asset = matches[0];
    if (
      matches.length !== 1 ||
      asset.kind !== 'material' ||
      asset.status !== 'ready' ||
      asset.mime !== 'application/json' ||
      typeof asset.path !== 'string' ||
      !asset.path.startsWith('assets/materials/') ||
      !asset.path.endsWith('.material.json')
    )
      fail(manifestPath, 'Expected unique registered material source.');
    const bytes = read(asset.path, 1_000_000);
    total += bytes.length;
    if (total > 16_000_000) fail(asset.path, 'Material budget exceeded.');
    if (
      bytes.length !== asset.bytes ||
      createHash('sha256').update(bytes).digest('hex') !== asset.sha256
    )
      fail(asset.path, 'Material source hash mismatch.');
    const source = bytes.toString('utf8');
    if (parseMaterialSource(source).materialId !== id)
      fail(asset.path, 'Material ID mismatch.');
    sources.set(id, source);
    guards.push({ path: asset.path, content: source });
  }
  return { sources, guards };
}
