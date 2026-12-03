import type { ImportedDocument } from './model-import-overrides.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { prepareModelTangents } from './model-tangent-frame.ts';

/** Private replay context, constructed only from verified owned image snapshots. */
export type ImportTextureBindings = ReadonlyMap<string, ReadonlySet<string>>;

function fail(message: string): never {
  throw new ModelDocumentError(
    'MODEL_IMPORT_OVERRIDE_INVALID',
    '/overrides',
    message,
  );
}

export function importTextureReference(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail('Expected an image resource identity and exact SHA-256.');
  const reference = value as Record<string, unknown>;
  if (
    Object.keys(reference).length !== 2 ||
    Object.keys(reference).some(
      (key) => key !== 'resourceId' && key !== 'sha256',
    ) ||
    typeof reference.resourceId !== 'string' ||
    reference.resourceId.length > 4096 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(reference.resourceId) ||
    typeof reference.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(reference.sha256)
  )
    return fail('Expected only a semantic resourceId and lowercase SHA-256.');
  return { resourceId: reference.resourceId, sha256: reference.sha256 };
}

/** Mutates only the disposable clone owned by applyImportOverrides. */
export function applyImportTexture(
  document: ImportedDocument,
  operation: Record<string, unknown>,
  bindings: ImportTextureBindings,
) {
  const material = document.materials.find(
    (entry) => entry.id === operation.id,
  );
  if (!material) fail('Unknown material identity.');
  const channel = Object.hasOwn(operation, 'channel')
    ? operation.channel
    : 'baseColorTexture';
  if (
    channel !== 'baseColorTexture' &&
    channel !== 'emissiveTexture' &&
    channel !== 'normalTexture' &&
    channel !== 'metallicRoughnessTexture' &&
    channel !== 'occlusionTexture'
  )
    return fail(
      'Expected baseColorTexture, emissiveTexture, normalTexture, metallicRoughnessTexture or occlusionTexture channel.',
    );
  if (operation.value === null) {
    if (channel === 'baseColorTexture') material.baseColorTexture = null;
    else delete material[channel];
    return;
  }
  const reference = importTextureReference(operation.value);
  if (channel === 'metallicRoughnessTexture' && !material.pbr)
    fail('Metallic/roughness texture requires PBR mode.');
  if (!bindings.get(reference.resourceId)?.has(reference.sha256))
    fail(
      'Texture must resolve to a verified owned snapshot at the requested hash.',
    );
  for (const mesh of document.meshes.filter(
    (entry) => entry.materialId === material.id,
  )) {
    const { positions, uvs } = mesh.geometry;
    if (
      !uvs ||
      uvs.length !== (positions.length / 3) * 2 ||
      uvs.some((value) => !Number.isFinite(value))
    )
      fail(
        `Texture assignment requires complete finite UV0 coordinates: ${mesh.partId}`,
      );
    if (channel === 'normalTexture' && !mesh.geometry.tangents) {
      if (!mesh.geometry.normals)
        fail(`Normal texture requires vertex normals: ${mesh.partId}`);
      const frame = prepareModelTangents({
        ...mesh.geometry,
        normals: mesh.geometry.normals!,
        uvs: uvs!,
      });
      mesh.geometry = {
        ...mesh.geometry,
        positions: [...frame.positions],
        normals: [...frame.normals],
        uvs: [...frame.uvs],
        tangents: [...frame.tangents],
        indices: Array.from(
          { length: frame.positions.length / 3 },
          (_, i) => i,
        ),
        conversions: [
          ...mesh.geometry.conversions,
          'GENERATED_MIKKTSPACE_TANGENTS',
        ],
      };
    }
  }
  const texture = {
    imageHash: reference.sha256,
    texCoord: 0,
    sampler: material[channel]
      ? { ...material[channel]!.sampler }
      : { wrapS: 10497, wrapT: 10497, minFilter: null, magFilter: null },
  };
  if (channel === 'normalTexture')
    material.normalTexture = {
      ...texture,
      scale: material.normalTexture?.scale ?? 1,
    };
  else if (channel === 'occlusionTexture')
    material.occlusionTexture = {
      ...texture,
      strength: material.occlusionTexture?.strength ?? 1,
    };
  else material[channel] = texture;
}
