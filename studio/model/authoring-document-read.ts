import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ProjectError } from '../contracts/project.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';
import { MODEL_SOURCE_SAFETY_BYTES, parseModelRecipe } from './model-recipe.ts';

export type AuthoringDocumentReadInput = { kind: 'authoring-document-read'; requestId: string; projectRoot: string; path: string };
export async function authoringDocumentReadProfile(input: AuthoringDocumentReadInput) {
  if (!/^models\/.+\.model\.json$/u.test(input.path)) return 'ordinary/1' as const;
  assertModelTransactionPaths(input.projectRoot, [input.path]);
  const stat = await lstat(join(input.projectRoot, input.path));
  return stat.isFile() && stat.size > 4 * 1024 * 1024 && stat.size <= MODEL_SOURCE_SAFETY_BYTES
    ? 'large-animation-authoring/1' as const : 'ordinary/1' as const;
}
/** Typed opens run in the disposable read worker. A model save uses the same
 * checks when reading the previous revision under its existing write lock. */
export function readAuthoringDocument(input: AuthoringDocumentReadInput) {
  const model = /^models\/.+\.model\.json$/u.test(input.path);
  const animation = /^animations\/.+\.animation\.json$/u.test(input.path);
  const fail = (): never => { throw new ProjectError('WORKSPACE_FILE_NOT_TEXT', 'Expected a bounded, valid saved model or animation source.'); };
  if (!model && !animation) return fail();
  assertModelTransactionPaths(input.projectRoot, [input.path]);
  const path = join(input.projectRoot, input.path), before = lstatSync(path);
  const maximum = model ? MODEL_SOURCE_SAFETY_BYTES : ANIMATION_RESOURCE_SAFETY.sourceBytes;
  if (!before.isFile() || before.size > maximum) return fail();
  const bytes = readFileSync(path);
  if (bytes.length !== before.size) return fail();
  const source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (model) parseModelRecipe(source); else parseAnimationSource(source);
  assertModelTransactionPaths(input.projectRoot, [input.path]);
  const after = lstatSync(path);
  if (before.ino !== after.ino || before.dev !== after.dev || before.size !== after.size || before.mtimeMs !== after.mtimeMs) return fail();
  return { kind: input.kind, requestId: input.requestId, path: input.path, source, hash: createHash('sha256').update(bytes).digest('hex') };
}
