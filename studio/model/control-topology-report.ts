import type { ModelRecipe } from './model-types.ts';
import type { ControlMesh } from './control-mesh.ts';

const bounded = <T>(items: T[]) => ({
  items: items.slice(0, 100),
  total: items.length,
  truncated: items.length > 100,
});
const kinds = ['vertices', 'edges', 'faces'] as const;

/** Final source-to-source identity changes, never generated triangle identities.
 * Unreported IDs retain identity only when the corresponding list is complete.
 */
export function controlTopologyReport(
  before: ModelRecipe | null,
  after: ModelRecipe,
  operations: unknown = [],
) {
  const previous = new Map(
    before?.parts
      .filter((p) => p.geometry.kind === 'controlMesh')
      .map((p) => [p.id, (p.geometry as { mesh: ControlMesh }).mesh]) ?? [],
  );
  const current = new Map(
    after.parts
      .filter((p) => p.geometry.kind === 'controlMesh')
      .map((p) => [p.id, (p.geometry as { mesh: ControlMesh }).mesh]),
  );
  const reports = [];
  for (const partId of [
    ...new Set([...previous.keys(), ...current.keys()]),
  ].sort()) {
    const a = previous.get(partId),
      b = current.get(partId);
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    const replacements = new Map<string, string[]>();
    // Inputs have already passed the shared reducer. Track chained splits to
    // final source IDs rather than exposing a short-lived intermediate edge.
    for (const operation of Array.isArray(operations) ? operations : []) {
      if (
        operation?.partId === partId &&
        (operation.kind === 'part.remove' ||
          (operation.kind === 'part.update' && operation.patch?.geometry))
      )
        replacements.clear();
      if (
        !operation ||
        operation.kind !== 'mesh.edge.split' ||
        operation.partId !== partId
      )
        continue;
      const next = [operation.firstEdgeId, operation.secondEdgeId] as string[];
      for (const [id, targets] of replacements)
        replacements.set(
          id,
          targets.flatMap((target) =>
            target === operation.edgeId ? next : [target],
          ),
        );
      replacements.set(operation.edgeId, next);
    }
    const changes = (kind: (typeof kinds)[number]) => {
      const old = new Map((a?.[kind] ?? []).map((item) => [item.id, item]));
      const now = new Map((b?.[kind] ?? []).map((item) => [item.id, item]));
      const removed = [...old.keys()].filter((id) => !now.has(id)).sort();
      return {
        created: bounded([...now.keys()].filter((id) => !old.has(id)).sort()),
        modified: bounded(
          [...now.keys()]
            .filter(
              (id) =>
                old.has(id) &&
                JSON.stringify(old.get(id)) !== JSON.stringify(now.get(id)),
            )
            .sort(),
        ),
        removed: bounded(removed),
        replacements: bounded(
          removed.map((id) => ({
            oldId: id,
            newIds:
              kind === 'edges'
                ? (replacements.get(id) ?? [])
                    .filter((target) => now.has(target))
                    .sort()
                : [],
          })),
        ),
      };
    };
    reports.push({
      partId,
      partRemoved: !b,
      vertices: changes('vertices'),
      edges: changes('edges'),
      faces: changes('faces'),
    });
  }
  return {
    schemaVersion: '1.0.0',
    parts: bounded(reports),
    semantics:
      'Retained IDs preserve source identity, not shape. Removed IDs invalidate references; replacement lists are explicit successors only, never automatic selection or approval. Empty newIds means no known successor. Lists are bounded; inspect truncated before assuming completeness.',
  };
}
