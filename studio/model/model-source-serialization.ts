import { ModelDocumentError } from '../contracts/model-error.ts';
import { modelSourceByteLimit, parseModelRecipe } from './model-recipe.ts';
import type { ModelRecipe } from './model-types.ts';

/** Formatting policy only; the model source/admission budget remains unchanged. */
export const MODEL_READABLE_SOURCE_BYTES = 1024 * 1024;

function bounded(source: string, version: ModelRecipe['schemaVersion']): string {
  if (
    source.length > modelSourceByteLimit(version) ||
    new TextEncoder().encode(source).length > modelSourceByteLimit(version)
  )
    throw new ModelDocumentError(
      'MODEL_SOURCE_BUDGET',
      '',
      'Model source is too large.',
    );
  return source;
}

/** Serialize an owned recipe; callers retain their existing schema/build checks.
 * Large candidates never create a second, indentation-expanded representation.
 */
export function serializeModelRecipe(recipe: ModelRecipe): string {
  const compact = bounded(JSON.stringify(recipe) + '\n', recipe.schemaVersion);
  if (new TextEncoder().encode(compact).length > MODEL_READABLE_SOURCE_BYTES)
    return compact;
  const readable = JSON.stringify(recipe, null, 2) + '\n';
  return new TextEncoder().encode(readable).length <=
    MODEL_READABLE_SOURCE_BYTES
    ? readable
    : compact;
}

/** Explicit formatting of existing source, preserving every non-whitespace token.
 * Validate BEFORE compaction: oversized or invalid input cannot evade admission.
 */
export function compactModelRecipeSource(source: string): string {
  const recipe = parseModelRecipe(source);
  let quoted = false,
    escaped = false,
    start = 0,
    result = '';
  for (let index = 0; index < source.length; index++) {
    const c = source[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') {
      quoted = true;
    } else if (c === ' ' || c === '\t' || c === '\r' || c === '\n') {
      result += source.slice(start, index);
      do {
        index++;
      } while (
        source[index] === ' ' ||
        source[index] === '\t' ||
        source[index] === '\r' ||
        source[index] === '\n'
      );
      start = index;
      index--;
    }
  }
  result += source.slice(start);
  // An already compact source may occupy the exact existing budget. Formatting
  // must not reject it merely to append an otherwise conventional final LF.
  return new TextEncoder().encode(result).length < modelSourceByteLimit(recipe.schemaVersion)
    ? result + '\n'
    : result;
}
