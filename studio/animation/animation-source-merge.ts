import { mergeSemanticRecords } from './animation-semantic-merge.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';

/** Three-way semantic merge. Numeric tuples are atomic; source tables use stable IDs. */
export function mergeAnimationSource(
  base: AnimationSource,
  local: AnimationSource,
  incoming: AnimationSource,
) {
  for (const source of [base, local, incoming])
    parseAnimationSource(JSON.stringify(source));
  const keyFields: Record<string, string> = {
    nodes: 'id',
    skeletons: 'id',
    bones: 'id',
    skins: 'id',
    meshes: 'id',
    clips: 'id',
    tracks: 'id',
    keys: 'id',
    bindings: 'boneId',
    vertices: 'vertexId',
    influences: 'boneId',
  };
  if (
    base.animationId !== local.animationId ||
    base.animationId !== incoming.animationId ||
    base.schemaVersion !== local.schemaVersion ||
    base.schemaVersion !== incoming.schemaVersion ||
    base.ticksPerSecond !== local.ticksPerSecond ||
    base.ticksPerSecond !== incoming.ticksPerSecond
  )
    return {
      source: null,
      conflicts: [
        {
          path: '/',
          reason:
            'Animation identity, version or timebase migration requires an explicit operation.',
        },
      ],
      diagnostics: [],
    };
  const { candidate, conflicts } = mergeSemanticRecords(
    base,
    local,
    incoming,
    keyFields,
  );
  if (conflicts.length) return { source: null, conflicts, diagnostics: [] };
  try {
    return {
      source: parseAnimationSource(JSON.stringify(candidate)),
      conflicts,
      diagnostics: [],
    };
  } catch (error) {
    if (!(error instanceof AnimationSourceError)) throw error;
    return { source: null, conflicts, diagnostics: error.diagnostics };
  }
}
