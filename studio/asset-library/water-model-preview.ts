import type { SharedAssetRecord, SharedAssetRelease } from '../contracts/shared-assets.ts';
import { buildModelArtifact } from '../model/model-build.ts';
import { captureModelObservation } from '../model/model-observation-capture.ts';
import { modelObservationViews } from '../model/model-observation-views.ts';
import { readGlbContainer } from '../model/model-glb-container.ts';
import { fail, hash, safeRead } from './files.ts';

/** Recipe water is a native material. Observe its published mesh without converting the material. */
export async function previewWaterModel(
  root: string, release: SharedAssetRelease, asset: SharedAssetRecord,
  glb: Buffer, executable: string, signal?: AbortSignal,
) {
  const recipePath = asset.source?.path;
  if (asset.source?.type !== 'model-recipe' || typeof recipePath !== 'string') return;
  const { materials } = readGlbContainer(glb).document;
  if (!Array.isArray(materials) || !materials.some(m => m?.extras?.forgepilotWater)) return;

  function source(path: string) {
    const file = release.content.files.find(f => f.path === path);
    if (!file) fail('水面预览缺少已发布的制作源。');
    const bytes = safeRead(root, 'blobs/sha256/' + file.sha256, file.bytes);
    if (bytes.length !== file.bytes || hash(bytes) !== file.sha256) fail('水面制作源摘要不符。');
    return bytes.toString('utf8');
  }
  const materialSources = new Map(release.content.assets.filter(a => a.kind === 'material')
    .map(a => [a.id, source(a.path)] as const));
  const artifact = buildModelArtifact(source(recipePath), { materialSources });
  const water = artifact.geometry.materials.find(m => m.water)?.water;
  const bounds = artifact.geometry.bounds;
  if (!water || !bounds) fail('水面制作源与已发布网格不符。');
  const radius = Math.max(.1, Math.min(water.waveScale * 3,
    (bounds.max[0] - bounds.min[0]) / 4, (bounds.max[2] - bounds.min[2]) / 4));
  const centerAxis = (axis: 0 | 2) => Math.max(bounds.min[axis] + radius,
    Math.min(bounds.max[axis] - radius, 0));
  const views = modelObservationViews({
    artifact, expectedSourceHash: artifact.sourceHash, viewport: [640, 360], views: ['perspective'],
    asset: { id: 'mesh:library-water', kind: 'mesh', projectPath: 'model.glb', sourceHash: asset.sha256 },
    focus: { center: [centerAxis(0), water.surfaceY ?? bounds.max[1], centerAxis(2)], radius },
  });
  // All inputs are verified immutable release bytes. There is no live project revision to guard.
  const result = await captureModelObservation({ executable, glb, views, signal, verifyCurrent: () => {} });
  return { kind: 'native-water-model' as const, name: release.name,
    dataUrl: 'data:image/png;base64,' + result.images[0]!.data };
}
