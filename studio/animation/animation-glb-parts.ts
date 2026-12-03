import { ModelDocumentError } from '../contracts/model-error.ts';
import type { AnimationGlbPartMapping } from './animation-glb-import.ts';

/** Bounded provisional addresses for the validation pass; never persisted. */
export function provisionalAnimationGlbParts(
  document: Record<string, unknown>,
  meshResourceId: string,
): AnimationGlbPartMapping[] {
  const fail = (): never => {
    throw new ModelDocumentError(
      'ANIMATION_GLB_PARTS_INVALID',
      '/partMapping',
      'Invalid source geometry references or aggregate vertex budget.',
    );
  };
  const table = (value: unknown, limit: number): Record<string, unknown>[] => {
    if (
      !Array.isArray(value) ||
      value.length > limit ||
      value.some(
        (item) => !item || typeof item !== 'object' || Array.isArray(item),
      )
    )
      return fail();
    return value;
  };
  const nodes = table(document.nodes, 4096);
  const meshes = table(
    document.meshes === undefined ? [] : document.meshes,
    256,
  );
  const accessors = table(
    document.accessors === undefined ? [] : document.accessors,
    4096,
  );
  const at = (value: unknown, entries: Record<string, unknown>[]) => {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value >= entries.length
    )
      return fail();
    return entries[value];
  };
  const parts: AnimationGlbPartMapping[] = [];
  let vertices = 0;
  nodes.forEach((node, nodeIndex) => {
    if (node.skin === undefined && node.mesh === undefined) return;
    const mesh = at(node.mesh, meshes);
    table(mesh.primitives, 256).forEach((primitive, primitiveIndex) => {
      if (
        !primitive.attributes ||
        typeof primitive.attributes !== 'object' ||
        Array.isArray(primitive.attributes)
      )
        fail();
      const count = at(
        (primitive.attributes as Record<string, unknown>).POSITION,
        accessors,
      ).count;
      if (
        typeof count !== 'number' ||
        !Number.isSafeInteger(count) ||
        count < 3 ||
        count > 300000
      )
        return fail();
      vertices += count;
      if (vertices > 1000000 || parts.length >= 256) fail();
      const key = `${nodeIndex}-${primitiveIndex}`;
      const targets =
        primitive.targets === undefined
          ? undefined
          : table(primitive.targets, 64);
      const extras = mesh.extras as { targetNames?: unknown } | undefined;
      const names =
        extras && typeof extras === 'object' ? extras.targetNames : undefined;
      if (
        names !== undefined &&
        (!Array.isArray(names) ||
          names.length !== targets?.length ||
          names.some(
            (name) => typeof name !== 'string' || !name || name.length > 160,
          ))
      )
        fail();
      parts.push({
        nodeIndex,
        primitiveIndex,
        meshResourceId,
        ...(node.skin === undefined
          ? { meshBindingId: `mesh-binding:import-temporary-${key}` }
          : { skinId: `skin:import-temporary-${key}` }),
        meshPartId: `part:import-temporary-${key}`,
        vertexIds: Array.from(
          { length: count },
          (_, index) => `vertex:import-temporary-${key}-${index}`,
        ),
        ...(targets
          ? {
              morphTargets: targets.map((_, index) => ({
                id: `morph-target:import-temporary-${key}-${index}`,
                name: Array.isArray(names)
                  ? (names[index] as string)
                  : 'Morph target',
              })),
            }
          : {}),
      });
    });
  });
  return parts;
}
