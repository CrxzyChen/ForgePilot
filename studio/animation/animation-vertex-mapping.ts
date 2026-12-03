import { ModelDocumentError } from '../contracts/model-error.ts';
/** Optional private GLB metadata; vertex IDs retain authoring identity after render splits. */
export function readAnimationVertexMapping(
  value: unknown,
  vertexCount: number,
) {
  if (value === undefined) return null;
  const fail = (): never => {
    throw new ModelDocumentError(
      'ANIMATION_VERTEX_MAPPING_INVALID',
      '/extras/forgepilotVertexMapping',
      'Invalid semantic render-vertex mapping.',
    );
  };
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail();
  const v = value as Record<string, unknown>;
  const id = (value: unknown): value is string =>
    typeof value === 'string' &&
    value.length <= 160 &&
    /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(value);
  if (
    Object.keys(v).length !== 4 ||
    v.version !== 1 ||
    !id(v.partId) ||
    !id(v.sourcePartId) ||
    !Number.isSafeInteger(vertexCount) ||
    vertexCount < 1 ||
    vertexCount > 1_000_000 ||
    !Array.isArray(v.vertexIds) ||
    v.vertexIds.length !== vertexCount ||
    !v.vertexIds.every(id)
  )
    return fail();
  return {
    partId: v.partId,
    sourcePartId: v.sourcePartId,
    vertexIds: [...v.vertexIds] as string[],
  };
}
