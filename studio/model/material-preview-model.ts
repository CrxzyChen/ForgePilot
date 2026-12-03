import { parseModelRecipe } from './model-recipe.ts';
import { parseMaterialSource } from './material-source.ts';

/** Disposable preview recipe: preserve geometry/UV/IDs; replace all material slots. */
export function materialPreviewModelSource(
  modelSource: string,
  materialSource: string,
): string {
  const recipe = parseModelRecipe(modelSource);
  const {
    materialId: _id,
    schemaVersion: _version,
    ...surface
  } = parseMaterialSource(materialSource);
  return JSON.stringify({
    ...recipe,
    schemaVersion: recipe.schemaVersion === '1.2.0' ? '1.2.0' : '1.1.0',
    generatorVersion: recipe.schemaVersion === '1.2.0' ? 'forgepilot-static-3' : 'forgepilot-static-2',
    materials: recipe.materials.map((slot) => ({ ...surface, id: slot.id })),
  });
}
