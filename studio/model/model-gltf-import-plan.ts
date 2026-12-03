import { readAnimationVertexMapping } from '../animation/animation-vertex-mapping.ts';
import { readStaticGltfAccessor } from './model-gltf-accessor.ts';
import { resolveGltfSource } from './model-gltf-source.ts';
import { normalizeObjSource } from './model-obj-normalize.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { modelImportSettings } from './model-import-settings.ts';
import { readStaticGltfDocument } from './model-gltf-document.ts';
import { composeModelMatrix } from './model-geometry.ts';
import { createHash } from 'node:crypto';
import { inspectModelSurface } from './model-surface-inspection.ts';
import {
  importIdentityCandidate,
  reconcileImportIdentities,
  type ImportIdentityMapping,
} from './model-import-identity.ts';

export const GLTF_IMPORTER_VERSION = 'forgepilot-gltf/2';

/** Pure import preparation. No disk writes; pending conflicts cannot produce an editable document. */
export function planGltfImport(input: {
  importId: string;
  sourcePath: string;
  files: ReadonlyMap<string, Uint8Array>;
  inspectorExecutable: string;
  previous?: ImportIdentityMapping;
  editedIds?: string[];
  resolutions?: { previousId: string; sourceKey: string }[];
  missingNormals?: 'reject' | 'generate-flat';
  objSettings?: { metersPerUnit: number; upAxis: 'Y' | 'Z' };
  materialPolicy?: 'strict' | 'base-color-only';
  /** Internal compatibility override; normal maps are retained by strict imports. */
  normalMaps?: boolean;
  /** Reconstruction of a persisted /1 descriptor only; new imports use /2. */
  standardPbr?: boolean;
  /** Private runtime preview correspondence, not part of the authoring document. */
  includeSourceVertexIds?: boolean;
  /** Read-only authoring inspection, excluded from manifests and import identity. */
  inspectSurface?: boolean;
  /** Private pure-worker path over image evidence already decoded by its owner. */
  inspectImage?: NonNullable<
    Parameters<typeof readStaticGltfDocument>[4]
  >['inspectImage'];
}) {
  const { settings, settingsHash } = modelImportSettings(
    input.sourcePath,
    input,
  );
  const isObj = input.sourcePath.toLowerCase().endsWith('.obj');
  if (isObj && !input.objSettings)
    throw new ModelDocumentError(
      'MODEL_OBJ_SETTINGS_INVALID',
      '/settings',
      'OBJ requires explicit units and up axis.',
    );
  const obj = isObj
    ? normalizeObjSource(input.sourcePath, input.files, {
        ...input.objSettings!,
        missingNormals: input.missingNormals ?? 'reject',
      })
    : null;
  const source = obj ?? resolveGltfSource(input.sourcePath, input.files);
  const model = readStaticGltfDocument(
    source.document,
    source.buffers,
    source.dependencies,
    input.inspectorExecutable,
    {
      missingNormals: input.missingNormals ?? 'reject',
      standardPbr: !isObj && input.standardPbr !== false,
      dropTangents: settings.materialPolicy === 'base-color-only',
      preserveTangents:
        settings.materialPolicy !== 'base-color-only' &&
        (input.normalMaps ?? true),
      normalMaps:
        settings.materialPolicy !== 'base-color-only' &&
        (input.normalMaps ?? true),
      inspectImage: input.inspectImage,
    },
  );
  const simplify = settings.materialPolicy === 'base-color-only';
  const supportedLosses = new Set([
    'METALLIC_ROUGHNESS',
    'NORMAL_TEXTURE',
    'OCCLUSION_TEXTURE',
    'EMISSIVE',
  ]);
  const materialLosses = simplify
    ? [
        ...new Set([
          ...model.limitations.filter((code) => supportedLosses.has(code)),
          ...(model.materials.some((material) => material.pbr)
            ? ['METALLIC_ROUGHNESS']
            : []),
          ...(model.materials.some((material) => material.occlusionTexture)
            ? ['OCCLUSION_TEXTURE']
            : []),
        ]),
      ]
    : [];
  const objLosses = simplify
    ? (obj?.limitations.filter((item) =>
        ['Ka', 'Ks', 'Ns', 'Ni', 'illum'].includes(item.field),
      ) ?? [])
    : [];
  if (simplify)
    for (const material of model.materials) {
      material.metallicFactor = 0;
      material.roughnessFactor = 1;
      delete material.pbr;
      delete material.metallicRoughnessTexture;
      delete material.occlusionTexture;
    }
  const meshContent = (geometry: (typeof model.parts)[number]['geometry']) => ({
    positions: geometry.positions,
    normals: geometry.normals,
    uvs: geometry.uvs,
    indices: geometry.indices,
    ...(geometry.tangents ? { tangents: geometry.tangents } : {}),
  });
  const fingerprints = new Map<number, string>();
  const nodeFingerprint = (index: number): string => {
    const cached = fingerprints.get(index);
    if (cached) return cached;
    const own = model.parts
      .filter((part) => part.adapterNodeIndex === index)
      .map(
        (part) =>
          importIdentityCandidate('part', null, meshContent(part.geometry), '')
            .fingerprint,
      )
      .sort();
    const children = model.hierarchy.nodes
      .filter((node) => node.adapterParentIndex === index)
      .map((node) => nodeFingerprint(node.adapterNodeIndex))
      .sort();
    const result = importIdentityCandidate(
      'part',
      null,
      { own, children },
      '',
    ).fingerprint;
    fingerprints.set(index, result);
    return result;
  };
  const nodeCandidates = model.hierarchy.nodes.map((node) => ({
    ...importIdentityCandidate(
      'part',
      ['node', node.adapterNodeIndex],
      null,
      node.name,
    ),
    fingerprint: nodeFingerprint(node.adapterNodeIndex),
  }));
  const primitiveCandidates = model.parts.map((part) => {
    const siblings = model.parts.filter(
      (other) => other.adapterNodeIndex === part.adapterNodeIndex,
    );
    if (siblings.length === 1)
      return nodeCandidates.find(
        (candidate) =>
          candidate.sourceKey ===
          importIdentityCandidate(
            'part',
            ['node', part.adapterNodeIndex],
            null,
            '',
          ).sourceKey,
      )!;
    const name = model.hierarchy.nodes.find(
      (node) => node.adapterNodeIndex === part.adapterNodeIndex,
    )!.name;
    return importIdentityCandidate(
      'part',
      ['primitive', part.adapterNodeIndex, part.adapterPrimitiveIndex],
      meshContent(part.geometry),
      name,
    );
  });
  const materialCandidates = model.materials.map((material) => {
    const texture = material.baseColorTexture;
    return importIdentityCandidate(
      'material',
      ['material', material.adapterMaterialIndex],
      {
        baseColor: material.baseColor,
        doubleSided: material.doubleSided,
        alphaMode: material.alphaMode,
        ...(material.alphaMode === 'MASK'
          ? { alphaCutoff: material.alphaCutoff }
          : {}),
        ...(material.toon ? { toon: material.toon } : {}),
        ...(material.pbr ? { pbr: material.pbr } : {}),
        ...(material.outline ? { outline: material.outline } : {}),
        ...(material.emissiveFactor
          ? { emissiveFactor: material.emissiveFactor }
          : {}),
        ...(material.emissiveTexture
          ? {
              emissiveTexture: {
                sha256:
                  model.images[material.emissiveTexture.adapterImageIndex]
                    .sha256,
                texCoord: material.emissiveTexture.texCoord,
                sampler: material.emissiveTexture.sampler,
              },
            }
          : {}),
        ...(material.normalTexture
          ? {
              normalTexture: {
                sha256:
                  model.images[material.normalTexture.adapterImageIndex].sha256,
                texCoord: material.normalTexture.texCoord,
                sampler: material.normalTexture.sampler,
                scale: material.normalTexture.scale,
              },
            }
          : {}),
        metallicFactor: material.metallicFactor,
        ...(material.metallicRoughnessTexture
          ? {
              metallicRoughnessTexture: {
                sha256:
                  model.images[
                    material.metallicRoughnessTexture.adapterImageIndex
                  ].sha256,
                texCoord: material.metallicRoughnessTexture.texCoord,
                sampler: material.metallicRoughnessTexture.sampler,
              },
            }
          : {}),
        ...(material.occlusionTexture
          ? {
              occlusionTexture: {
                sha256:
                  model.images[material.occlusionTexture.adapterImageIndex]
                    .sha256,
                texCoord: material.occlusionTexture.texCoord,
                sampler: material.occlusionTexture.sampler,
                strength: material.occlusionTexture.strength,
              },
            }
          : {}),
        roughnessFactor: material.roughnessFactor,
        limitations: material.limitations,
        texture: texture
          ? {
              sha256: model.images[texture.adapterImageIndex].sha256,
              texCoord: texture.texCoord,
              sampler: texture.sampler,
            }
          : null,
      },
      material.name,
    );
  });
  const candidates = [
    ...new Map(
      [...nodeCandidates, ...primitiveCandidates, ...materialCandidates].map(
        (candidate) => [candidate.sourceKey, candidate],
      ),
    ).values(),
  ];
  // Import settings change normalized geometry/material fingerprints even when
  // external source bytes remain identical. Both belong to the revision key.
  const revisionHash = createHash('sha256')
    .update(
      JSON.stringify([
        !isObj && input.standardPbr !== false
          ? 'forgepilot-static-import/2'
          : 'forgepilot-static-import/1',
        source.snapshotHash,
        settingsHash,
      ]),
    )
    .digest('hex');
  let previous = input.previous;
  // Preserve legacy IDs, including indistinguishable siblings, only after an
  // exact source-key/content match; changed content still requires reconciliation.
  if (
    previous?.revisionHash === source.snapshotHash &&
    previous.entries.length === candidates.length &&
    candidates.every((candidate) =>
      previous!.entries.some(
        (entry) =>
          entry.sourceKey === candidate.sourceKey &&
          entry.kind === candidate.kind &&
          entry.fingerprint === candidate.fingerprint,
      ),
    )
  ) {
    previous = { ...previous, revisionHash };
  }
  const identity = reconcileImportIdentities({
    importId: input.importId,
    revisionHash,
    candidates,
    previous,
    editedIds: input.editedIds,
    resolutions: input.resolutions,
  });
  const report = {
    compatibility: 'supported' as
      | 'supported'
      | 'converted_with_warnings'
      | 'blocked',
    settings,
    settingsHash,
    sourceHash: source.sourceHash,
    snapshotHash: source.snapshotHash,
    dependencies: source.snapshot,
    format: source.format,
    limitations: [
      ...model.limitations,
      ...(obj?.limitations.map(
        (item) =>
          `OBJ_MATERIAL:${item.sourcePath}:${item.material}:${item.field}`,
      ) ?? []),
    ],
    materialDiagnostics: obj?.limitations ?? [],
    conversions: [
      ...model.conversions,
      ...(obj?.conversions ?? []),
      ...materialLosses.map((code) => `BASE_COLOR_ONLY:${code}`),
      ...objLosses.map(
        (item) =>
          `BASE_COLOR_ONLY:${item.sourcePath}:${item.material}:${item.field}`,
      ),
    ],
    blockingLimitations: [
      ...model.limitations.filter((code) => !materialLosses.includes(code)),
      ...(obj?.limitations
        .filter((item) => !objLosses.includes(item))
        .map(
          (item) =>
            `OBJ_MATERIAL:${item.sourcePath}:${item.material}:${item.field}`,
        ) ?? []),
    ],
    requiresConversion:
      model.requiresConversion ||
      (obj?.requiresConversion ?? false) ||
      !!obj?.conversions.length,
    triangleCount: model.triangleCount,
    identityCandidates: candidates,
  };
  report.compatibility = report.blockingLimitations.length
    ? 'blocked'
    : report.conversions.length
      ? 'converted_with_warnings'
      : 'supported';
  if (!identity.mapping || report.blockingLimitations.length)
    return { identity, report, surface: undefined, document: null, imageSources: model.images };
  const idByKey = new Map(
    identity.mapping.entries.map((entry) => [entry.sourceKey, entry.id]),
  );
  const nodeIds = new Map(
    model.hierarchy.nodes.map((node, index) => [
      node.adapterNodeIndex,
      idByKey.get(nodeCandidates[index].sourceKey)!,
    ]),
  );
  const names = new Map(model.hierarchy.nodes.map(node => [node.adapterNodeIndex, node.name]));
  const surface = input.inspectSurface ? inspectModelSurface(model.parts.map(part => ({
    nodeId: nodeIds.get(part.adapterNodeIndex)!, name: names.get(part.adapterNodeIndex)!,
    geometry: part.geometry,
  }))) : undefined;
  const materialIds = new Map(
    model.materials.map((material, index) => [
      material.adapterMaterialIndex,
      idByKey.get(materialCandidates[index].sourceKey)!,
    ]),
  );
  const nodes = model.hierarchy.nodes.map((node) => ({
    id: nodeIds.get(node.adapterNodeIndex)!,
    name: node.name,
    parentId:
      node.adapterParentIndex === null
        ? null
        : nodeIds.get(node.adapterParentIndex)!,
    localMatrix: node.localMatrix,
    worldMatrix: node.worldMatrix,
  }));
  for (const [index, part] of model.parts.entries()) {
    const partId = idByKey.get(primitiveCandidates[index].sourceKey)!;
    if (nodes.some((node) => node.id === partId)) continue;
    const parent = nodes.find(
      (node) => node.id === nodeIds.get(part.adapterNodeIndex),
    )!;
    nodes.push({
      id: partId,
      parentId: parent.id,
      name: primitiveCandidates[index].name,
      localMatrix: composeModelMatrix([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]),
      worldMatrix: [...parent.worldMatrix],
    });
  }
  const meshes = model.parts.map((part, index) => ({
    partId: idByKey.get(primitiveCandidates[index].sourceKey)!,
    parentId:
      model.parts.filter(
        (other) => other.adapterNodeIndex === part.adapterNodeIndex,
      ).length > 1
        ? nodeIds.get(part.adapterNodeIndex)!
        : nodes.find((node) => node.id === nodeIds.get(part.adapterNodeIndex))!
            .parentId,
    nodeId: idByKey.get(primitiveCandidates[index].sourceKey)!,
    materialId: materialIds.get(part.adapterMaterialIndex)!,
    geometry: part.geometry,
  }));
  return {
    identity,
    report,
    surface,
    imageSources: model.images,
    ...(input.includeSourceVertexIds
      ? {
          vertexMappings: model.parts.map((part, index) => {
            const node = model.hierarchy.nodes.find(
              (node) => node.adapterNodeIndex === part.adapterNodeIndex,
            )!;
            const primitive = (
              source.document.meshes as {
                primitives: {
                  extras?: { forgepilotVertexMapping?: unknown };
                  attributes: { POSITION: number };
                  indices?: number;
                }[];
              }[]
            )[node.adapterMeshIndex!].primitives[part.adapterPrimitiveIndex];
            const count = (source.document.accessors as { count: number }[])[
              primitive.attributes.POSITION
            ].count;
            const mapping = readAnimationVertexMapping(
              primitive.extras?.forgepilotVertexMapping,
              count,
            );
            // Both conversions expand in original index order, even if counts match.
            if (
              mapping &&
              part.geometry.conversions.some(
                (code) =>
                  code === 'GENERATED_FLAT_NORMALS' ||
                  code === 'GENERATED_MIKKTSPACE_TANGENTS',
              )
            ) {
              const indices =
                primitive.indices === undefined
                  ? Array.from({ length: count }, (_, i) => i)
                  : readStaticGltfAccessor(
                      source.document,
                      source.buffers,
                      primitive.indices,
                      'indices',
                    ).values;
              mapping.vertexIds = indices.map(
                (index) => mapping.vertexIds[index],
              );
            }
            return { partId: meshes[index].partId, mapping };
          }),
        }
      : {}),
    document: {
      nodes,
      meshes,
      materials: model.materials.map((material, index) => ({
        id: idByKey.get(materialCandidates[index].sourceKey)!,
        name: material.name,
        baseColor: material.baseColor,
        doubleSided: material.doubleSided,
        alphaMode: material.alphaMode,
        ...(material.alphaMode === 'MASK'
          ? { alphaCutoff: material.alphaCutoff }
          : {}),
        ...(material.toon ? { toon: material.toon } : {}),
        ...(material.pbr ? { pbr: material.pbr } : {}),
        ...(material.outline ? { outline: material.outline } : {}),
        ...(material.emissiveFactor
          ? { emissiveFactor: material.emissiveFactor }
          : {}),
        ...(material.emissiveTexture
          ? {
              emissiveTexture: {
                imageHash:
                  model.images[material.emissiveTexture.adapterImageIndex]
                    .sha256,
                texCoord: material.emissiveTexture.texCoord,
                sampler: material.emissiveTexture.sampler,
              },
            }
          : {}),
        ...(material.normalTexture
          ? {
              normalTexture: {
                imageHash:
                  model.images[material.normalTexture.adapterImageIndex].sha256,
                texCoord: material.normalTexture.texCoord,
                sampler: material.normalTexture.sampler,
                scale: material.normalTexture.scale,
              },
            }
          : {}),
        metallicFactor: material.metallicFactor,
        roughnessFactor: material.roughnessFactor,
        baseColorTexture: material.baseColorTexture
          ? // Texture identity includes sampling settings, not only image bytes.
            {
              imageHash:
                model.images[material.baseColorTexture.adapterImageIndex]
                  .sha256,
              sampler: material.baseColorTexture.sampler,
              texCoord: material.baseColorTexture.texCoord,
            }
          : null,
        ...(material.metallicRoughnessTexture
          ? {
              metallicRoughnessTexture: {
                imageHash:
                  model.images[
                    material.metallicRoughnessTexture.adapterImageIndex
                  ].sha256,
                texCoord: material.metallicRoughnessTexture.texCoord,
                sampler: material.metallicRoughnessTexture.sampler,
              },
            }
          : {}),
        ...(material.occlusionTexture
          ? {
              occlusionTexture: {
                imageHash:
                  model.images[material.occlusionTexture.adapterImageIndex]
                    .sha256,
                texCoord: material.occlusionTexture.texCoord,
                sampler: material.occlusionTexture.sampler,
                strength: material.occlusionTexture.strength,
              },
            }
          : {}),
      })),
    },
  };
}
