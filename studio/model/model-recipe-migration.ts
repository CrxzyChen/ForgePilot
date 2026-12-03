import { parseModelRecipe } from './model-recipe.ts';

/** Pure migration proposal. The caller must preview/apply it through the normal transaction. */
export function upgradeModelRecipeTo11(source: string): string {
  const recipe = parseModelRecipe(source);
  if (recipe.schemaVersion !== '1.0.0') return source;
  const next =
    JSON.stringify(
      {
        ...recipe,
        schemaVersion: '1.1.0',
        generatorVersion: 'forgepilot-static-2',
      },
      null,
      2,
    ) + '\n';
  parseModelRecipe(next);
  return next;
}
