import type { MaterialSource } from '../contracts/material-source.ts';

import type { ModelRecipe } from './model-types.ts';

/** Copy all authored surface fields, never document or slot identities. */
export function materialChannels(
  source: MaterialSource | ModelRecipe['materials'][number],
) {
  const {
    id: _slot,
    sourceMaterialId: _binding,
    materialId: _material,
    schemaVersion: _schema,
    name: _name,
    ...channels
  } = source as MaterialSource & ModelRecipe['materials'][number];
  return structuredClone(channels);
}
