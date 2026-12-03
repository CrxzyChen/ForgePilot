import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { type ModelRecipe } from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseMaterialSource, resolveMaterialSources } from './material-source.ts';
import { readModelResourceBytes } from './model-resource-read.ts';
const hash = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
function fail(code: string, path: string, message: string): never {
  throw new ModelDocumentError(code, path, message);
}
/** Read-only material closure, independent of scene mutation and resource publication. */
export function readModelMaterialInputs(
  projectRoot: string,
  recipe: ModelRecipe,
  assets: Record<string, unknown>[],
) {
  const root = realpathSync(projectRoot);
  const ids = [
    ...new Set(
      recipe.materials.flatMap((m) =>
        m.sourceMaterialId ? [m.sourceMaterialId] : [],
      ),
    ),
  ].sort();
  let total = 0;
  const dependencies = ids.map((resourceId) => {
    const matches = assets.filter((a) => a.id === resourceId),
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
      fail(
        'MATERIAL_RESOURCE_INVALID',
        '/materials',
        'Expected a unique ready project material source.',
      );
    const path = asset.path as string;
    assertModelTransactionPaths(root, [path]);
    const bytes = readModelResourceBytes(root, path, 1_000_000);
    if (!bytes || bytes.length !== asset.bytes || hash(bytes) !== asset.sha256)
      fail(
        'MATERIAL_RESOURCE_INTEGRITY',
        path,
        'Material bytes differ from manifest.',
      );
    total += bytes.length;
    if (total > 16_000_000)
      fail(
        'MATERIAL_RESOURCE_BUDGET',
        path,
        'Material dependency budget exceeded.',
      );
    const source = bytes.toString('utf8');
    if (parseMaterialSource(source).materialId !== resourceId)
      fail('MATERIAL_RESOURCE_ID', path, 'Material identity mismatch.');
    return { resourceId, path, sha256: hash(bytes), bytes, source };
  });
  const sources = new Map(dependencies.map((d) => [d.resourceId, d.source]));
  return {
    sources,
    dependencies,
    recipe: resolveMaterialSources(recipe, sources),
  };
}
