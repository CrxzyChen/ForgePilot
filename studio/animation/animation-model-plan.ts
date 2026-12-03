import { controlFrameMeshHash, type ControlFrames } from '../model/control-mesh-frames.ts';
import { createHash } from 'node:crypto';
import { planAnimationImages } from './animation-image-plan.ts';
import type { importAnimationGlb } from './animation-glb-import.ts';
import { animationControlMesh } from './animation-control-mesh.ts';
import { linkAnimationModel } from './animation-mesh-link.ts';
import type { ModelRecipe } from '../model/model-types.ts';
import { validateMaterialSampler } from '../model/material-sampler.ts';

/** Prepare editable model source. Unsupported shading is reported, never silently discarded. */
export function planAnimationModel(input: {
  imported: ReturnType<typeof importAnimationGlb>;
  modelId: string;
  name: string;
}) {
  const { imported } = input;
  const images = planAnimationImages(imported);
  const limitations = new Set<string>();
  const materials: ModelRecipe['materials'] = [];
  const parts: ModelRecipe['parts'] = [];
  for (const skin of [
    ...imported.source.skins,
    ...(imported.source.meshes ?? []),
  ]) {
    const rendered = imported.renderMeshes.get(skin.id)!;
    const material = rendered.material;
    for (const limitation of material.limitations)
      if (
        limitation !== 'METALLIC_ROUGHNESS' ||
        material.toon ||
        rendered.unconvertedPbrTexture
      )
        limitations.add(limitation);
    const textures: Partial<ModelRecipe['materials'][number]> = {};
    for (const channel of [
      'baseColorTexture',
      'normalTexture',
      'emissiveTexture',
      'metallicRoughnessTexture',
      'occlusionTexture',
    ] as const) {
      const reference = material[channel];
      if (!reference) continue;
      const resourceId = images.imageIds.get(reference.adapterImageIndex);
      if (!resourceId) {
        limitations.add('TEXTURE_IMAGE_MISSING');
        continue;
      }
      const sampler = reference.sampler;
      if (reference.texCoord !== 0) limitations.add('AUTHORED_TEXTURE_UV_CHANNEL_UNSUPPORTED');
      validateMaterialSampler(sampler, `/materials/${skin.meshPartId}/${channel}/sampler`);
      if (channel === 'normalTexture')
        textures.normalTexture = {
          resourceId,
          sampler: { ...sampler },
          scale: material.normalTexture!.scale,
        };
      else if (channel === 'occlusionTexture')
        textures.occlusionTexture = {
          resourceId,
          sampler: { ...sampler },
          strength: material.occlusionTexture!.strength,
        };
      else textures[channel] = { resourceId, sampler: { ...sampler } };
    }
    const mesh = animationControlMesh(
      skin.meshPartId,
      imported.positions.get(skin.id)!,
      imported.triangles.get(skin.id)!,
    );
    const geometry = rendered.geometry;
    const vertexSlots = new Map(
      rendered.sourceVertexIds.map((id, index) => [id, index]),
    );
    const frames: ControlFrames | undefined = geometry.conversions.includes(
      'GENERATED_FLAT_NORMALS',
    )
      ? undefined
      : {
          schemaVersion: '1.0.0',
          meshHash: controlFrameMeshHash(mesh),
          faces: mesh.faces.map((face) => ({
            faceId: face.id,
            corners: face.vertices.map((vertexId) => {
              const index = vertexSlots.get(vertexId)!;
              return {
                vertexId,
                normal: geometry.normals!.slice(index * 3, index * 3 + 3) as [
                  number,
                  number,
                  number,
                ],
                ...(geometry.tangents
                  ? {
                      tangent: geometry.tangents.slice(
                        index * 4,
                        index * 4 + 4,
                      ) as [number, number, number, number],
                    }
                  : {}),
              };
            }),
          })),
        };
    const materialId = `material:${createHash('sha256').update(skin.meshPartId).digest('hex')}`;
    materials.push({
      ...textures,
      id: materialId,
      name: material.name || 'Imported material',
      baseColor: material.baseColor as [number, number, number, number],
      doubleSided: material.doubleSided,
      alphaMode: material.alphaMode,
      ...(material.alphaCutoff !== undefined
        ? { alphaCutoff: material.alphaCutoff }
        : {}),
      ...(!material.toon
        ? {
            pbr: material.pbr ?? {
              metallic: material.metallicFactor,
              roughness: material.roughnessFactor,
            },
          }
        : {}),
      ...(material.toon ? { toon: material.toon } : {}),
      ...(material.outline ? { outline: material.outline } : {}),
      ...(material.emissiveFactor
        ? { emissiveFactor: material.emissiveFactor }
        : {}),
    });
    const uvs = new Map<string, [number, number]>();
    if (geometry.uvs)
      rendered.sourceVertexIds.forEach((id, index) =>
        uvs.set(id, [geometry.uvs![index * 2], geometry.uvs![index * 2 + 1]]),
      );
    parts.push({
      id: skin.meshPartId,
      name: `Imported part ${parts.length + 1}`,
      parentId: null,
      materialId,
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      geometry: {
        kind: 'controlMesh',
        mesh,
        shading: 'flat',
        ...(frames ? { frames } : {}),
        ...(geometry.uvs
          ? {
              uv: mesh.faces.map((face) => ({
                faceId: face.id,
                corners: face.vertices.map((vertexId) => ({
                  vertexId,
                  uv: uvs.get(vertexId)!,
                })),
              })),
            }
          : {}),
      },
    });
  }
  if (limitations.size)
    return {
      model: null,
      limitations: [...limitations],
      imageResources: images.resources,
    };
  const resource = imported.source.skins[0] ?? imported.source.meshes?.[0];
  const { model } = linkAnimationModel(imported.source, {
    id: resource?.meshResourceId ?? input.modelId,
    source: JSON.stringify({
      schemaVersion: '1.2.0',
      generatorVersion: 'forgepilot-static-3',
      modelId: input.modelId,
      name: input.name,
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      parameters: [],
      materials,
      parts,
    }),
  });
  return { model, limitations: [], imageResources: images.resources };
}
