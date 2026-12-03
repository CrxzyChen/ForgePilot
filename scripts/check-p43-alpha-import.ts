import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';
import { exportImportedModelGlb } from '../studio/model/model-glb.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
const root = resolve('artifacts/p43-alpha-package-v3QprG/project');
const manifest = JSON.parse(
  readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
);
const asset = manifest.assets.find(
  (row: { id: string }) => row.id === 'mesh:mask-depth',
);
const bytes = readFileSync(join(root, asset.path));
const inspectorExecutable = resolve('target/debug/ai-game-player.exe');
const plan = planGltfImport({
  importId: 'model:mask-import',
  sourcePath: 'mask.glb',
  files: new Map([['mask.glb', bytes]]),
  inspectorExecutable,
  materialPolicy: 'strict',
});
assert(plan.document, JSON.stringify(plan.report));
const draw = buildImportedGeometry('model:mask-import', plan.document);
assert(
  draw.geometry.materials.some(
    (row) =>
      row.alphaMode === 'MASK' && row.alphaCutoff === 0.5 && row.doubleSided,
  ),
);
const images = new Map(
  plan.imageSources!.map((image) => [
    image.sha256,
    {
      bytes: Buffer.from(image.bytes),
      mimeType: image.mimeType as 'image/png' | 'image/jpeg',
    },
  ]),
);
const exported = exportImportedModelGlb({
  modelId: 'model:mask-import',
  name: 'Imported mask',
  sourceHash: createHash('sha256').update(bytes).digest('hex'),
  document: plan.document,
  images,
  inspectorExecutable,
});
const materials = readGlbContainer(exported.bytes).document.materials as Array<{
  alphaMode?: string;
  alphaCutoff?: number;
  doubleSided?: boolean;
}>;
assert(
  materials.some(
    (row) =>
      row.alphaMode === 'MASK' && row.alphaCutoff === 0.5 && row.doubleSided,
  ),
);
console.log(
  'PASS strict textured MASK GLB import, derived draw and re-export preserve cutoff and double-sided material.',
);
