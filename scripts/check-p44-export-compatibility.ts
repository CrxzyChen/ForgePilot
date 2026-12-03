import assert from 'node:assert/strict';
import { modelExportCompatibility } from '../studio/model/model-export-compatibility.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import type { ModelRecipe } from '../studio/model/model-types.ts';

const materials: ModelRecipe['materials'] = [
  { id: 'material:diffuse', name: 'Diffuse', baseColor: [1, 1, 1, 1] },
  {
    id: 'material:toon',
    name: 'Toon',
    baseColor: [1, 1, 1, 1],
    toon: {
      threshold: 0.5,
      softness: 0.1,
      shadowColor: [0.2, 0.2, 0.2],
      lightDirection: [1, 0, 0],
    },
    outline: { width: 0.01, color: [0, 0, 0] },
  },
  {
    id: 'material:pbr',
    name: 'PBR',
    baseColor: [1, 1, 1, 0.5],
    pbr: { metallic: 0.3, roughness: 0.7 },
    alphaMode: 'BLEND',
  },
];
const recipe: ModelRecipe = {
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:compatibility',
  name: 'Compatibility',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials,
  parts: materials.map((material, index) => ({
    id: `part:box-${index}`,
    name: material.name,
    parentId: null,
    materialId: material.id,
    geometry: { kind: 'box', size: [1, 1, 1] },
    transform: {
      translation: [index * 2, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    },
  })),
};
const source = JSON.stringify(recipe);
const output = exportModelGlb(source);
const report = output.exportCompatibility;
assert.deepEqual(report, modelExportCompatibility(materials));
assert.equal(report.externalAppearanceGuaranteed, false);
assert.deepEqual(
  report.materials.map((row) => row.materialId),
  materials.map((row) => row.id),
);
assert.deepEqual(
  report.materials.map((row) => row.warnings.map((warning) => warning.code)),
  [
    ['DIFFUSE_SHADING_FALLBACK'],
    [
      'DIFFUSE_SHADING_FALLBACK',
      'TOON_IGNORED_BY_STANDARD_VIEWER',
      'OUTLINE_IGNORED_BY_STANDARD_VIEWER',
    ],
    ['BLEND_ORDERING_VIEWER_DEPENDENT'],
  ],
);
assert(report.excluded.includes('editable-control-cage'));
assert(report.excluded.includes('preview-settings'));
const document = readGlbContainer(output.bytes).document as {
  materials: Array<{
    extras: Record<string, unknown>;
    alphaMode: string;
    pbrMetallicRoughness: { metallicFactor: number; roughnessFactor: number };
  }>;
};
assert.deepEqual(document.materials[1].extras.forgepilotToon, {
  version: 1,
  ...materials[1].toon,
});
assert.deepEqual(document.materials[1].extras.forgepilotOutline, {
  version: 1,
  ...materials[1].outline,
});
assert.equal(document.materials[2].alphaMode, 'BLEND');
assert.equal(document.materials[2].pbrMetallicRoughness.metallicFactor, 0.3);
assert.equal(document.materials[2].pbrMetallicRoughness.roughnessFactor, 0.7);
assert.deepEqual(exportModelGlb(source), output);
assert.equal(JSON.stringify(recipe), source);
const channels = modelExportCompatibility([
  {
    ...materials[0],
    normalTexture: { resourceId: 'image:normal' },
    occlusionTexture: { resourceId: 'image:ao' },
  },
]);
assert.deepEqual(
  new Set(channels.materials[0].textureChannels),
  new Set(['normalTexture', 'occlusionTexture']),
);
assert(
  !modelExportCompatibility([
    { ...materials[0], outline: { width: 0, color: [0, 0, 0] } },
  ]).materials[0].warnings.some(
    (warning) => warning.code === 'OUTLINE_IGNORED_BY_STANDARD_VIEWER',
  ),
);
console.log(
  'P44 export compatibility: stable material IDs, explicit downgrade warnings, GLB extras/standard properties, determinism and no mutation passed.',
);
