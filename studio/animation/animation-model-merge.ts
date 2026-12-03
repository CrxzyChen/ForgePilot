import { parseModelRecipe } from '../model/model-recipe.ts';
import { type ModelRecipe } from '../model/model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { mergeSemanticRecords } from './animation-semantic-merge.ts';

/** Preserve independent material and part edits. Coupled geometry payloads stay atomic. */
export function mergeAnimationModel(
  base: ModelRecipe,
  local: ModelRecipe,
  incoming: ModelRecipe,
) {
  for (const model of [base, local, incoming])
    parseModelRecipe(JSON.stringify(model));
  if (
    base.modelId !== local.modelId ||
    base.modelId !== incoming.modelId ||
    base.schemaVersion !== local.schemaVersion ||
    base.schemaVersion !== incoming.schemaVersion ||
    base.generatorVersion !== local.generatorVersion ||
    base.generatorVersion !== incoming.generatorVersion
  )
    return {
      model: null,
      conflicts: [
        {
          path: '/',
          reason:
            'Model identity or version migration requires an explicit operation.',
        },
      ],
      diagnostics: [],
    };
  const { candidate, conflicts } = mergeSemanticRecords(
    base,
    local,
    incoming,
    { parts: 'id', materials: 'id' },
    ['geometry', 'parameters'],
  );
  if (conflicts.length) return { model: null, conflicts, diagnostics: [] };
  try {
    return {
      model: parseModelRecipe(JSON.stringify(candidate)),
      conflicts,
      diagnostics: [],
    };
  } catch (error) {
    if (!(error instanceof ModelDocumentError)) throw error;
    return {
      model: null,
      conflicts,
      diagnostics: [{ message: error.message }],
    };
  }
}
