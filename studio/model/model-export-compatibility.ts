import type { ModelRecipe } from './model-types.ts';
import { ALL_MATERIAL_TEXTURE_CHANNELS } from './material-textures.ts';

/** Describes the validated static material source, never an external viewer guarantee. */
export function modelExportCompatibility(materials: ModelRecipe['materials']) {
  return {
    schemaVersion: '1.0.0' as const,
    target: 'gltf-2.0-static-mesh' as const,
    forgepilot: 'preserved-with-project-source-and-extras' as const,
    externalAppearanceGuaranteed: false,
    excluded: [
      'scene-lights',
      'scene-cameras',
      'preview-settings',
      'editable-control-cage',
    ],
    materials: materials.map((material) => ({
      materialId: material.id,
      alphaMode: material.alphaMode ?? 'OPAQUE',
      textureChannels: ALL_MATERIAL_TEXTURE_CHANNELS.filter(
        (channel) => material[channel] !== undefined,
      ),
      standardSurface: material.pbr
        ? 'metallic-roughness'
        : 'metallic-0-roughness-1-fallback',
      requiredForgepilotExtras: [
        ...(material.pbr ? ['forgepilotPbr'] : []),
        ...(material.water ? ['forgepilotWater'] : []),
        ...(material.graph ? ['forgepilotMaterialGraph'] : []),
        ...(material.toon ? ['forgepilotToon'] : []),
        ...(material.outline ? ['forgepilotOutline'] : []),
      ],
      warnings: [
        ...(material.graph ? [{ code: 'MATERIAL_GRAPH_NATIVE_RENDERER_REQUIRED', message: material.graph.version === 1 ? 'Graph /1 requires native Studio Run/Player; generic glTF and WebGL editing views do not execute it.' : 'Graph /2 requires a matching native Studio Run/Player; generic glTF and WebGL editing views do not execute it.' }] : []),
        ...(material.water
          ? [
              {
                code: 'WATER_NATIVE_RENDERER_REQUIRED',
                message:
                  'Dynamic water requires the native renderer. Generic glTF and authoring WebGL views do not reproduce it.',
              },
            ]
          : []),
        ...(!material.pbr
          ? [
              {
                code: 'DIFFUSE_SHADING_FALLBACK',
                message:
                  'External viewers shade the standard metallic=0/roughness=1 fallback, not ForgePilot diffuse lighting.',
              },
            ]
          : []),
        ...(material.toon
          ? [
              {
                code: 'TOON_IGNORED_BY_STANDARD_VIEWER',
                message:
                  'Toon bands, shadow tint and local light direction require ForgePilot extras support.',
              },
            ]
          : []),
        ...(material.outline && material.outline.width > 0
          ? [
              {
                code: 'OUTLINE_IGNORED_BY_STANDARD_VIEWER',
                message:
                  'Expanded outline rendering requires ForgePilot extras support.',
              },
            ]
          : []),
        ...(material.alphaMode === 'BLEND'
          ? [
              {
                code: 'BLEND_ORDERING_VIEWER_DEPENDENT',
                message:
                  'Transparent sorting is viewer-dependent; intersecting surfaces are not guaranteed correct.',
              },
            ]
          : []),
      ],
    })),
  };
}
