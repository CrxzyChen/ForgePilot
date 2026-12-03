import type { Vector3 } from '../contracts/model-geometry.ts';
import { validateControlMesh, type ControlMesh } from './control-mesh.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';

/** Jacobi uniform Laplacian: explicit selection, fixed border/crease vertices.
 * This edits the cage, may shrink volume, and does not repair topology.
 */
export function relaxControlVertices(
  source: ControlMesh,
  vertexIds: unknown,
  strength: unknown,
  iterations: unknown,
  creaseEdges: readonly string[] = [],
): ControlMesh {
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError('MODEL_RELAX_ARGUMENT', path, message);
  };
  const mesh = validateControlMesh(source),
    vertices = new Map(mesh.vertices.map((v) => [v.id, v]));
  if (
    !Array.isArray(vertexIds) ||
    !vertexIds.length ||
    vertexIds.length > 50000 ||
    new Set(vertexIds).size !== vertexIds.length ||
    vertexIds.some((id) => typeof id !== 'string' || !vertices.has(id))
  )
    return fail('/vertexIds', 'Expected distinct existing vertex IDs.');
  if (
    typeof strength !== 'number' ||
    !Number.isFinite(strength) ||
    strength <= 0 ||
    strength > 1
  )
    return fail('/strength', 'Expected strength in (0,1].');
  if (
    typeof iterations !== 'number' ||
    !Number.isInteger(iterations) ||
    iterations < 1 ||
    iterations > 20
  )
    return fail('/iterations', 'Expected 1–20 iterations.');
  const uses = new Map<string, number>();
  for (const face of mesh.faces)
    for (const id of face.edges) uses.set(id, (uses.get(id) ?? 0) + 1);
  const creases = new Set(creaseEdges),
    pinned = new Set<string>(),
    neighbors = new Map(mesh.vertices.map((v) => [v.id, new Set<string>()]));
  for (const edge of mesh.edges) {
    const [a, b] = edge.vertices;
    neighbors.get(a)!.add(b);
    neighbors.get(b)!.add(a);
    if (uses.get(edge.id) !== 2 || creases.has(edge.id)) {
      pinned.add(a);
      pinned.add(b);
    }
  }
  const active = (vertexIds as string[]).filter((id) => !pinned.has(id));
  if (!active.length)
    return fail(
      '/vertexIds',
      'All selected vertices are fixed boundary or crease vertices.',
    );
  // Sort neighbor IDs so storage/selection order cannot change floating-point sums.
  const rings = new Map(
    active.map((id) => [id, [...neighbors.get(id)!].sort()]),
  );
  for (let step = 0; step < iterations; step++) {
    const updates = active.map((id) => {
      const current = vertices.get(id)!.position,
        ring = rings.get(id)!;
      const position = current.map((value, axis) => {
        const average =
          ring.reduce((sum, n) => sum + vertices.get(n)!.position[axis], 0) /
          ring.length;
        return value + (average - value) * strength;
      }) as Vector3;
      return { id, position };
    });
    for (const update of updates)
      vertices.get(update.id)!.position = update.position;
  }
  return validateControlMesh(mesh);
}
