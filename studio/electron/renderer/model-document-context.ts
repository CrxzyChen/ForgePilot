import { parseModelRecipe } from '../../model/model-recipe.ts';

/** A read-only prompt snapshot, never a write authorization or live disk view. */
export async function modelDocumentContext(input: {
  path: string;
  source: string;
  savedSource: string;
  baseHash: string;
  externalConflict?: boolean;
  selectedPartIds: readonly string[];
  /** From the shared import preview, never inferred from arbitrary descriptor JSON. */
  importedModel?: {
    descriptorHash: string;
    modelId: string;
    partIds: readonly string[];
  };
}) {
  const snapshot = {
    ...input,
    selectedPartIds: [...input.selectedPartIds],
    importedModel: input.importedModel
      ? { ...input.importedModel, partIds: [...input.importedModel.partIds] }
      : undefined,
  };
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(snapshot.source),
  );
  const sourceHash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  let modelId: string | null = null;
  let selectedPartIds: string[] = [];
  let valid = false;
  const documentType = snapshot.path.endsWith('.import.json')
    ? 'imported-mesh'
    : 'recipe';
  let selectionStatus: 'current' | 'unavailable' | 'stale-preview' =
    'unavailable';
  try {
    let ids: Set<string>;
    if (documentType === 'imported-mesh') {
      const imported = snapshot.importedModel;
      if (!imported) throw new Error('Import preview is not available.');
      if (
        imported.descriptorHash !== sourceHash ||
        imported.descriptorHash !== snapshot.baseHash
      ) {
        selectionStatus = 'stale-preview';
        throw new Error('Import preview belongs to another source revision.');
      }
      modelId = imported.modelId;
      ids = new Set(imported.partIds);
    } else {
      const recipe = parseModelRecipe(snapshot.source);
      modelId = recipe.modelId;
      ids = new Set(recipe.parts.map((part) => part.id));
    }
    selectedPartIds = [...new Set(snapshot.selectedPartIds)].filter((id) =>
      ids.has(id),
    );
    valid = true;
    selectionStatus = 'current';
  } catch {
    // Invalid source must remain addressable so Copilot can help repair it.
  }
  return {
    kind: 'model-document-snapshot',
    path: snapshot.path,
    modelId,
    documentType,
    selectionStatus,
    selectedPartIds,
    sourceHash,
    lastKnownDiskHash: snapshot.baseHash,
    unsaved: snapshot.source !== snapshot.savedSource,
    externalConflict: snapshot.externalConflict === true,
    valid,
    referencingScenes: 'not-resolved',
    revisionPolicy:
      'Snapshot only. Re-read disk before edits; unsaved editor content is not disk content. Use normal validation and change authorization.',
  };
}
