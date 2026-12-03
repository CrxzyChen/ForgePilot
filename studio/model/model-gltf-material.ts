import type {
  MaterialToon,
  MaterialOutline,
} from '../contracts/material-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { validateMaterialToon } from './material-toon.ts';
import { validateMaterialOutline } from './material-outline.ts';

/** Internal material inspection. Any limitations require an explicit supported conversion before publication. */
export function inspectStaticGltfMaterial(
  document: Record<string, unknown>,
  materialIndex?: unknown,
  options: { normalMaps?: boolean; standardPbr?: boolean } = {},
) {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_GLTF_MATERIAL_INVALID',
      '/materials',
      message,
    );
  };
  const object = (value: unknown): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return fail('Expected a material/texture object.');
    return value as Record<string, unknown>;
  };
  const index = (value: unknown, length: number): number => {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value >= length
    )
      return fail('Invalid material/texture/image reference.');
    return value;
  };
  const entry = (table: unknown, value: unknown, limit: number) => {
    if (!Array.isArray(table) || table.length > limit)
      return fail('Missing or oversized material/texture table.');
    return object(table[index(value, table.length)]);
  };
  const factor = (value: unknown, fallback: number): number => {
    if (value === undefined) return fallback;
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > 1
    )
      return fail('Expected a finite material factor in [0,1].');
    return value;
  };
  const color = (value: unknown, defaults: number[]): number[] => {
    if (value === undefined) return defaults;
    if (!Array.isArray(value) || value.length !== defaults.length)
      return fail('Invalid color vector.');
    return value.map((component) => factor(component, 0));
  };
  const required = document.extensionsRequired;
  if (
    required !== undefined &&
    (!Array.isArray(required) ||
      required.some((value) => typeof value !== 'string') ||
      required.length)
  )
    fail(
      'Required extensions are not supported by this static material adapter.',
    );
  const material =
    materialIndex === undefined
      ? {}
      : entry(document.materials, materialIndex, 16);
  const pbr =
    material.pbrMetallicRoughness === undefined
      ? {}
      : object(material.pbrMetallicRoughness);
  const name = material.name === undefined ? '' : material.name;
  if (typeof name !== 'string' || name.length > 4096)
    fail('Invalid material name.');
  const baseColor = color(pbr.baseColorFactor, [1, 1, 1, 1]);
  const metallicFactor = factor(pbr.metallicFactor, 1),
    roughnessFactor = factor(pbr.roughnessFactor, 1);
  const alphaMode =
    material.alphaMode === undefined ? 'OPAQUE' : material.alphaMode;
  if (!['OPAQUE', 'MASK', 'BLEND'].includes(alphaMode as string))
    fail('Invalid alphaMode.');
  const doubleSided =
    material.doubleSided === undefined ? false : material.doubleSided;
  if (typeof doubleSided !== 'boolean') fail('doubleSided must be boolean.');
  if (
    material.alphaCutoff !== undefined &&
    (typeof material.alphaCutoff !== 'number' ||
      !Number.isFinite(material.alphaCutoff) ||
      material.alphaCutoff < 0)
  )
    fail('Invalid alphaCutoff.');
  const emissive = color(material.emissiveFactor, [0, 0, 0]);
  const limitations: string[] = [];
  if (
    material.extras &&
    typeof material.extras === 'object' &&
    Object.hasOwn(material.extras, 'forgepilotMaterialGraph')
  )
    fail(
      'Material graph /1 must be edited through its recipe/material source; imported conversion would lose the graph.',
    );
  let toon: MaterialToon | undefined;
  let pbrFactors: { metallic: number; roughness: number } | undefined;
  let outline: MaterialOutline | undefined;
  if (
    material.extras &&
    typeof material.extras === 'object' &&
    Object.hasOwn(material.extras, 'forgepilotWater')
  )
    fail(
      'Water /1 must be edited through its recipe/material source; imported material conversion is not implemented.',
    );
  if (
    material.extras &&
    typeof material.extras === 'object' &&
    !Array.isArray(material.extras) &&
    Object.hasOwn(material.extras, 'forgepilotOutline')
  ) {
    const extension = object(
      (material.extras as Record<string, unknown>).forgepilotOutline,
    );
    if (extension.version !== 1)
      fail('Unsupported ForgePilot outline version.');
    const { version: _version, ...settings } = extension;
    validateMaterialOutline(settings);
    outline = settings;
  }
  if (
    material.extras &&
    typeof material.extras === 'object' &&
    !Array.isArray(material.extras) &&
    Object.hasOwn(material.extras, 'forgepilotToon')
  ) {
    const extension = object(
      (material.extras as Record<string, unknown>).forgepilotToon,
    );
    if (extension.version !== 1) fail('Unsupported ForgePilot Toon version.');
    const { version: _version, ...settings } = extension;
    validateMaterialToon(settings);
    toon = settings;
  }
  if (
    material.extras &&
    typeof material.extras === 'object' &&
    !Array.isArray(material.extras) &&
    Object.hasOwn(material.extras, 'forgepilotPbr')
  ) {
    const marker = object(
      (material.extras as Record<string, unknown>).forgepilotPbr,
    );
    if (marker.version !== 1 || Object.keys(marker).length !== 1 || toon)
      fail('Invalid or conflicting ForgePilot PBR mode.');
    pbrFactors = { metallic: metallicFactor, roughness: roughnessFactor };
  }
  // Native exports distinguish their legacy lighting from PBR explicitly.
  // External glTF materials, including the default material, use standard PBR.
  // Persisted importer /1 and OBJ conversions retain their original semantics.
  const legacyExport =
    document.asset &&
    typeof document.asset === 'object' &&
    ['forgepilot-glb/3', 'forgepilot-glb/4', 'forgepilot-glb/5'].includes(
      String((document.asset as Record<string, unknown>).generator)) &&
    material.extras &&
    typeof material.extras === 'object' &&
    typeof (material.extras as Record<string, unknown>).materialId === 'string';
  if (!pbrFactors && !toon && !legacyExport && options.standardPbr !== false)
    pbrFactors = { metallic: metallicFactor, roughness: roughnessFactor };
  if (
    !pbrFactors &&
    (metallicFactor !== 0 ||
      roughnessFactor !== 1 ||
      pbr.metallicRoughnessTexture !== undefined)
  )
    limitations.push('METALLIC_ROUGHNESS');
  if (
    alphaMode === 'MASK' &&
    typeof material.alphaCutoff === 'number' &&
    material.alphaCutoff > 1
  )
    limitations.push('ALPHA_MODE');
  if (alphaMode === 'BLEND' && (outline?.width ?? 0) > 0)
    limitations.push('BLEND_OUTLINE');
  if (material.normalTexture !== undefined && !options.normalMaps)
    limitations.push('NORMAL_TEXTURE');
  if (material.extensions !== undefined) {
    object(material.extensions);
    limitations.push('MATERIAL_EXTENSIONS');
  }
  const texture = (info: unknown) => {
    const reference = object(info);
    const texCoord = reference.texCoord === undefined ? 0 : reference.texCoord;
    if (
      typeof texCoord !== 'number' ||
      !Number.isSafeInteger(texCoord) ||
      texCoord < 0
    )
      fail('Invalid texture coordinate set.');
    const binding = entry(document.textures, reference.index, 256);
    const image = entry(document.images, binding.source, 256);
    if ((image.uri === undefined) === (image.bufferView === undefined))
      fail('An image must specify exactly one URI or bufferView.');
    if (
      image.uri !== undefined &&
      (typeof image.uri !== 'string' || !image.uri.length)
    )
      fail('Invalid image URI.');
    if (image.bufferView !== undefined)
      entry(document.bufferViews, image.bufferView, 4096);
    if (
      image.mimeType !== undefined &&
      !['image/png', 'image/jpeg'].includes(image.mimeType as string)
    )
      fail('Only PNG/JPEG images are supported.');
    if (image.bufferView !== undefined && image.mimeType === undefined)
      fail('Embedded image requires MIME type.');
    const sampler =
      binding.sampler === undefined
        ? {}
        : entry(document.samplers, binding.sampler, 256);
    for (const extensions of [
      reference.extensions,
      binding.extensions,
      sampler.extensions,
      image.extensions,
    ])
      if (extensions !== undefined) object(extensions);
    const wrap = (value: unknown): number => {
      if (value === undefined) return 10497;
      if (![33071, 33648, 10497].includes(value as number))
        return fail('Invalid texture wrapping.');
      return value as number;
    };
    const filter = (value: unknown, min: boolean): number | null => {
      if (value === undefined) return null;
      if (
        !(min ? [9728, 9729, 9984, 9985, 9986, 9987] : [9728, 9729]).includes(
          value as number,
        )
      )
        return fail('Invalid texture filter.');
      return value as number;
    };
    if (
      reference.extensions !== undefined ||
      binding.extensions !== undefined ||
      sampler.extensions !== undefined ||
      image.extensions !== undefined
    )
      limitations.push('TEXTURE_EXTENSIONS');
    return {
      adapterImageIndex: binding.source as number,
      texCoord: texCoord as number,
      sampler: {
        wrapS: wrap(sampler.wrapS),
        wrapT: wrap(sampler.wrapT),
        minFilter: filter(sampler.minFilter, true),
        magFilter: filter(sampler.magFilter, false),
      },
    };
  };
  const baseColorTexture =
    pbr.baseColorTexture === undefined ? null : texture(pbr.baseColorTexture);
  const emissiveTexture =
    material.emissiveTexture === undefined
      ? null
      : texture(material.emissiveTexture);
  const metallicRoughnessTexture =
    pbrFactors && pbr.metallicRoughnessTexture !== undefined
      ? texture(pbr.metallicRoughnessTexture)
      : null;
  const occlusionTexture =
    material.occlusionTexture === undefined
      ? null
      : {
          ...texture(material.occlusionTexture),
          strength: factor(object(material.occlusionTexture).strength, 1),
        };
  if (occlusionTexture && occlusionTexture.texCoord !== 0)
    fail('Occlusion texture requires UV0.');
  if (metallicRoughnessTexture && metallicRoughnessTexture.texCoord !== 0)
    fail('Metallic/roughness texture requires UV0.');
  const normalTexture =
    options.normalMaps && material.normalTexture !== undefined
      ? {
          ...texture(material.normalTexture),
          scale: object(material.normalTexture).scale ?? 1,
        }
      : null;
  if (
    normalTexture &&
    (normalTexture.texCoord !== 0 ||
      typeof normalTexture.scale !== 'number' ||
      !Number.isFinite(normalTexture.scale) ||
      normalTexture.scale < 0 ||
      normalTexture.scale > 4)
  )
    fail('Normal texture requires UV0 and scale 0–4.');
  if (emissiveTexture && emissiveTexture.texCoord !== 0)
    limitations.push('EMISSIVE_UV_SET');
  if (baseColorTexture && baseColorTexture.texCoord !== 0)
    limitations.push('BASE_COLOR_UV_SET');
  // Validate references even for channels that cannot yet be rendered faithfully.
  for (const info of [
    pbr.metallicRoughnessTexture,
    material.normalTexture,
    material.occlusionTexture,
    material.emissiveTexture,
  ])
    if (info !== undefined) texture(info);
  if (material.normalTexture !== undefined) {
    const scale = object(material.normalTexture).scale;
    if (
      scale !== undefined &&
      (typeof scale !== 'number' || !Number.isFinite(scale))
    )
      fail('Invalid normal texture scale.');
  }
  if (material.occlusionTexture !== undefined)
    factor(object(material.occlusionTexture).strength, 1);
  return {
    name: name as string,
    baseColor,
    ...(material.emissiveFactor !== undefined
      ? { emissiveFactor: emissive as [number, number, number] }
      : {}),
    ...(toon ? { toon } : {}),
    ...(pbrFactors ? { pbr: pbrFactors } : {}),
    ...(outline ? { outline } : {}),
    baseColorTexture,
    emissiveTexture,
    ...(metallicRoughnessTexture ? { metallicRoughnessTexture } : {}),
    ...(occlusionTexture ? { occlusionTexture } : {}),
    ...(normalTexture
      ? {
          normalTexture: {
            ...normalTexture,
            scale: normalTexture.scale as number,
          },
        }
      : {}),
    doubleSided: doubleSided as boolean,
    alphaMode: alphaMode as 'OPAQUE' | 'MASK' | 'BLEND',
    ...(alphaMode === 'MASK'
      ? { alphaCutoff: (material.alphaCutoff ?? 0.5) as number }
      : {}),
    metallicFactor,
    roughnessFactor,
    limitations: [...new Set(limitations)],
    requiresConversion: limitations.length > 0,
  };
}
