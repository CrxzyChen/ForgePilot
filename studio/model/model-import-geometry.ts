import type {
  ModelGeometryResult,
  ModelMesh,
  Vector3,
  ImportedModelGeometry,
} from '../contracts/model-geometry.ts';

import type { ImportedDocument } from './model-import-overrides.ts';
import { validateMaterialToon } from './material-toon.ts';
import { validateMaterialPbr } from './material-pbr.ts';
import { validateMaterialOutline } from './material-outline.ts';
import { validateMaterialEmissive } from './material-emissive.ts';
import { validateMaterialAlpha } from './material-alpha.ts';
import { transformModelPoint } from './model-geometry.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';

/** Derived draw/export data. Texture keys below are local bindings, not registered project assets. */
export function buildImportedGeometry(
  modelId: string,
  document: ImportedDocument,
): ImportedModelGeometry {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_IMPORT_GEOMETRY_INVALID',
      '/geometry',
      message,
    );
  };
  if (!/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(modelId))
    fail('Invalid model identity.');
  const textureKey = (
    texture: NonNullable<
      ImportedDocument['materials'][number]['baseColorTexture']
    >,
  ) => {
    if (texture.texCoord !== 0 || !/^[a-f0-9]{64}$/u.test(texture.imageHash))
      fail('Invalid base-color texture binding.');
    const sampler = texture.sampler;
    if (
      !sampler ||
      ![33071, 33648, 10497].includes(sampler.wrapS) ||
      ![33071, 33648, 10497].includes(sampler.wrapT) ||
      (sampler.minFilter !== null &&
        ![9728, 9729, 9984, 9985, 9986, 9987].includes(sampler.minFilter)) ||
      (sampler.magFilter !== null && ![9728, 9729].includes(sampler.magFilter))
    )
      fail('Invalid texture sampler wrap/filter values.');
    return `image:sha256/${texture.imageHash}/${sampler.wrapS}-${sampler.wrapT}-${sampler.minFilter ?? 'default'}-${sampler.magFilter ?? 'default'}`;
  };
  const materialTextures = document.materials.flatMap((material) =>
    [
      material.baseColorTexture,
      material.emissiveTexture,
      material.normalTexture,
      material.metallicRoughnessTexture,
      material.occlusionTexture,
    ].flatMap((texture) =>
      texture ? [{ resourceId: textureKey(texture), ...texture }] : [],
    ),
  );
  // Materials may share an image and sampler. Keep one derived binding per
  // semantic key; different samplers still require distinct GPU bindings.
  const textures = [
    ...new Map(
      materialTextures.map((texture) => [texture.resourceId, texture]),
    ).values(),
  ];
  for (const material of document.materials) {
    if (material.toon !== undefined) validateMaterialToon(material.toon);
    if (material.pbr !== undefined) {
      validateMaterialPbr(material.pbr);
      if (material.toon) fail('PBR and Toon are mutually exclusive.');
    }
    if (material.metallicRoughnessTexture && !material.pbr)
      fail('Metallic/roughness texture requires PBR mode.');
    if (
      material.occlusionTexture &&
      (!Number.isFinite(material.occlusionTexture.strength) ||
        material.occlusionTexture.strength < 0 ||
        material.occlusionTexture.strength > 1)
    )
      fail('Occlusion strength must be in [0,1].');
    if (material.outline !== undefined)
      validateMaterialOutline(material.outline);
    if (material.emissiveFactor !== undefined)
      validateMaterialEmissive(material.emissiveFactor);
    validateMaterialAlpha(material, '/materials');
  }
  const materials = document.materials.map((material) => ({
    id: material.id,
    name: material.name,
    // OPAQUE ignores factor alpha; MASK/BLEND preserve it through preview/export.
    baseColor: [
      ...material.baseColor.slice(0, 3),
      material.alphaMode !== 'OPAQUE' ? material.baseColor[3] : 1,
    ] as [number, number, number, number],
    doubleSided: material.doubleSided,
    ...(material.toon ? { toon: structuredClone(material.toon) } : {}),
    ...(material.pbr ? { pbr: { ...material.pbr } } : {}),
    ...(material.metallicRoughnessTexture
      ? {
          metallicRoughnessTexture: {
            resourceId: textureKey(material.metallicRoughnessTexture),
          },
        }
      : {}),
    ...(material.occlusionTexture
      ? {
          occlusionTexture: {
            resourceId: textureKey(material.occlusionTexture),
            strength: material.occlusionTexture.strength,
          },
        }
      : {}),
    ...(material.outline ? { outline: structuredClone(material.outline) } : {}),
    ...(material.emissiveFactor
      ? {
          emissiveFactor: [...material.emissiveFactor] as [
            number,
            number,
            number,
          ],
        }
      : {}),
    ...(material.emissiveTexture
      ? {
          emissiveTexture: { resourceId: textureKey(material.emissiveTexture) },
        }
      : {}),
    ...(material.normalTexture
      ? {
          normalTexture: {
            resourceId: textureKey(material.normalTexture),
            scale: material.normalTexture.scale,
          },
        }
      : {}),
    ...(material.alphaMode === 'MASK'
      ? { alphaMode: 'MASK' as const, alphaCutoff: material.alphaCutoff ?? 0.5 }
      : {}),
    ...(material.alphaMode === 'BLEND' ? { alphaMode: 'BLEND' as const } : {}),
    ...(material.baseColorTexture
      ? {
          baseColorTexture: {
            resourceId: textureKey(material.baseColorTexture),
          },
        }
      : {}),
  }));
  const meshes: ModelMesh[] = [];
  const mirroredParts: string[] = [];
  let triangleCount = 0;
  const overall = {
    min: [Infinity, Infinity, Infinity] as Vector3,
    max: [-Infinity, -Infinity, -Infinity] as Vector3,
  };
  for (const part of document.meshes) {
    const node = document.nodes.find((node) => node.id === part.nodeId);
    const material = document.materials.find(
      (material) => material.id === part.materialId,
    );
    if (!node || !material) fail('Missing semantic node or material.');
    const m = node!.worldMatrix;
    if (m.length !== 16 || m.some((value) => !Number.isFinite(value)))
      fail('Invalid world matrix.');
    const [a, b, c, d, e, f, g, h, i] = [
      m[0],
      m[4],
      m[8],
      m[1],
      m[5],
      m[9],
      m[2],
      m[6],
      m[10],
    ];
    const cofactor = [
      e * i - f * h,
      f * g - d * i,
      d * h - e * g,
      c * h - b * i,
      a * i - c * g,
      b * g - a * h,
      b * f - c * e,
      c * d - a * f,
      a * e - b * d,
    ];
    const determinant = a * cofactor[0] + b * cofactor[1] + c * cofactor[2];
    const scaleProduct =
      Math.hypot(a, d, g) * Math.hypot(b, e, h) * Math.hypot(c, f, i);
    if (
      !Number.isFinite(determinant) ||
      !Number.isFinite(scaleProduct) ||
      !scaleProduct ||
      Math.abs(determinant / scaleProduct) < 1e-12
    )
      fail('Singular or unstable transform cannot produce reliable normals.');
    const source = part.geometry;
    if (!source.normals || source.normals.length !== source.positions.length)
      fail('Missing vertex normals.');
    if (
      !source.uvs &&
      (material!.baseColorTexture ||
        material!.emissiveTexture ||
        material!.metallicRoughnessTexture ||
        material!.occlusionTexture)
    )
      fail('Textured geometry has no UV0.');
    if (material!.normalTexture && (!source.uvs || !source.tangents))
      fail('Normal maps require prepared tangent frames.');
    const positions: number[] = [],
      normals: number[] = [];
    const bounds = {
      min: [Infinity, Infinity, Infinity] as Vector3,
      max: [-Infinity, -Infinity, -Infinity] as Vector3,
    };
    for (let vertex = 0; vertex < source.positions.length; vertex += 3) {
      const p = transformModelPoint(
        m,
        source.positions.slice(vertex, vertex + 3) as Vector3,
      );
      for (let axis = 0; axis < 3; axis++) {
        if (!Number.isFinite(p[axis]) || Math.abs(p[axis]) > 1e6)
          fail('Transformed coordinates exceed model bounds.');
        bounds.min[axis] = Math.min(bounds.min[axis], p[axis]);
        bounds.max[axis] = Math.max(bounds.max[axis], p[axis]);
        overall.min[axis] = Math.min(overall.min[axis], p[axis]);
        overall.max[axis] = Math.max(overall.max[axis], p[axis]);
      }
      positions.push(...p);
      const n = source.normals!.slice(vertex, vertex + 3);
      const transformed = [0, 1, 2].map(
        (row) =>
          (cofactor[row * 3] * n[0] +
            cofactor[row * 3 + 1] * n[1] +
            cofactor[row * 3 + 2] * n[2]) /
          determinant,
      );
      const length = Math.hypot(...transformed);
      if (!Number.isFinite(length) || !length)
        fail('Invalid transformed normal.');
      normals.push(...transformed.map((value) => value / length));
    }
    const indices = [...source.indices];
    const tangents: number[] = [];
    if (source.tangents) {
      if (source.tangents.length !== (source.positions.length / 3) * 4)
        fail('Invalid tangent count.');
      for (let vertex = 0; vertex < positions.length / 3; vertex++) {
        const t = source.tangents.slice(vertex * 4, vertex * 4 + 4),
          n = normals.slice(vertex * 3, vertex * 3 + 3);
        const transformed = [0, 1, 2].map(
          (axis) => m[axis] * t[0] + m[axis + 4] * t[1] + m[axis + 8] * t[2],
        );
        const dot = transformed.reduce((sum, v, axis) => sum + v * n[axis], 0),
          orthogonal = transformed.map((v, axis) => v - dot * n[axis]),
          length = Math.hypot(...orthogonal);
        if (
          !Number.isFinite(length) ||
          length < 1e-12 ||
          ![1, -1].includes(t[3])
        )
          fail('Invalid transformed tangent.');
        tangents.push(
          ...orthogonal.map((v) => v / length),
          t[3] * Math.sign(determinant),
        );
      }
    }
    if (determinant < 0) {
      mirroredParts.push(part.partId);
      for (let index = 0; index < indices.length; index += 3)
        [indices[index + 1], indices[index + 2]] = [
          indices[index + 2],
          indices[index + 1],
        ];
    }
    triangleCount += indices.length / 3;
    if (meshes.length >= 250 || triangleCount > 100000)
      fail('Expanded geometry exceeds budget.');
    meshes.push({
      partId: part.partId,
      sourcePartId: part.partId,
      materialId: part.materialId,
      positions,
      normals,
      ...(source.tangents ? { tangents } : {}),
      indices,
      uvs: source.uvs
        ? [...source.uvs]
        : Array((positions.length / 3) * 2).fill(0),
      bounds,
    });
  }
  const geometry: ModelGeometryResult = {
    modelId,
    generatorVersion: 'forgepilot-import-draw/1',
    materials,
    meshes,
    triangleCount,
    bounds: meshes.length ? overall : null,
  };
  return {
    geometry,
    textures,
    materialSettings: document.materials.map((material) => ({
      id: material.id,
      doubleSided: material.doubleSided,
    })),
    mirroredParts,
  };
}
