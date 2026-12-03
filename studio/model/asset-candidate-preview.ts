import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import type { AssetCandidateModelPreview, AssetCandidateModelPreviewRequest } from '../contracts/asset-candidate-preview.ts';
import { ProjectError } from '../contracts/project.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { modelDependencyPath } from './model-gltf-image.ts';
import { readGlbContainer } from './model-glb-container.ts';
import { planGltfImport } from './model-gltf-import-plan.ts';
import { buildImportedGeometry } from './model-import-geometry.ts';
import { inspectModelImage } from './model-image-inspection.ts';
import { prepareAssetCandidateAnimation } from './asset-candidate-animation-preview.ts';
import { assertAssetCandidateAnimationBudget } from './asset-candidate-preview-budget.ts';

/** Host-owned metadata only; callers cannot supply arbitrary renderer paths. */
export type AssetCandidateModelPreviewSource = {
  path: string;
  bytes: number;
  sha256: string;
  reference?: { path: string; sha256: string };
  referenceError?: string;
};
export type AssetCandidateModelPreviewInput = AssetCandidateModelPreviewRequest & {
  kind: 'asset-candidate-model-preview';
  projectRoot: string;
  inspectorExecutable: string;
  source: AssetCandidateModelPreviewSource;
};
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const digest = /^[a-f0-9]{64}$/u;
function fail(code: string, message: string): never {
  throw new ProjectError(code, message);
}

/** Existing model worker: exact local bytes, shared model/animation admission and no writes. */
export function buildAssetCandidateModelPreview(input: AssetCandidateModelPreviewInput): AssetCandidateModelPreview & { kind: 'asset-candidate-model-preview' } {
  const root = realpathSync(input.projectRoot);
  const source = input.source;
  if (!source || typeof source.path !== 'string' || !source.path.startsWith('.aigame/local/asset-candidates/') || !source.path.endsWith('.glb') || !digest.test(source.sha256) || source.sha256 !== input.expectedSha256)
    fail('ASSET_CANDIDATE_MODEL_SOURCE_INVALID', '模型候选来源或版本无效。');
  if (!Number.isSafeInteger(source.bytes) || source.bytes < 1 || source.bytes > 32 * 1024 * 1024)
    fail('ASSET_CANDIDATE_MODEL_SIZE_INVALID', '模型候选超出已有 32 MiB 读取预算。');
  const read = (path: string, expectedHash: string, maximum: number, expectedBytes?: number) => {
    if (typeof path !== 'string' || !path.isWellFormed() || modelDependencyPath(path.split('/').map(encodeURIComponent).join('/')) !== path || !digest.test(expectedHash))
      fail('ASSET_CANDIDATE_MODEL_SOURCE_INVALID', '候选依赖路径或摘要无效。');
    assertModelTransactionPaths(root, [path]);
    const target = join(root, path);
    const fd = openSync(target, 'r');
    try {
      const before = fstatSync(fd);
      if (!before.isFile() || before.size < 1 || before.size > maximum || (expectedBytes !== undefined && before.size !== expectedBytes))
        fail('ASSET_CANDIDATE_MODEL_SIZE_INVALID', '候选文件不完整或超出读取预算。');
      const bytes = Buffer.alloc(before.size + 1);
      let offset = 0;
      while (offset < bytes.length) {
        const count = readSync(fd, bytes, offset, bytes.length - offset, null);
        if (!count) break;
        offset += count;
      }
      const after = fstatSync(fd);
      assertModelTransactionPaths(root, [path]);
      if (offset !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || hash(bytes.subarray(0, offset)) !== expectedHash)
        fail('ASSET_CANDIDATE_HASH_MISMATCH', '候选内容已变化，请刷新后重新打开。');
      return bytes.subarray(0, offset);
    } finally {
      closeSync(fd);
    }
  };
  process.send?.({ type: 'progress', phase: 'reading' });
  const bytes = read(source.path, source.sha256, 32 * 1024 * 1024, source.bytes);
  const { document } = readGlbContainer(bytes);
  process.send?.({ type: 'progress', phase: 'building' });
  const animated = ['skins', 'animations'].some(key => Array.isArray(document[key]) && (document[key] as unknown[]).length > 0);
  const preparedAnimation = animated ? prepareAssetCandidateAnimation({ bytes, document, inspectorExecutable: input.inspectorExecutable }) : undefined;
  const prepared = preparedAnimation ? undefined : planGltfImport({
    importId: 'import:asset-candidate-preview', sourcePath: source.path,
    files: new Map([[source.path, bytes]]), inspectorExecutable: input.inspectorExecutable,
    normalMaps: true,
    inspectSurface: true,
  });
  if (prepared && !prepared.document)
    fail('ASSET_CANDIDATE_MODEL_UNSUPPORTED', `候选不能生成保持原始材质的静态预览：${prepared.report.blockingLimitations.join('、') || '模型身份不完整'}。`);
  const draw = preparedAnimation?.draw ?? buildImportedGeometry('model:asset-candidate-preview', prepared!.document!);
  const hashes = new Set(draw.textures.map(texture => texture.imageHash));
  const images = [...hashes].sort().map(sha256 => {
    const image = (preparedAnimation?.imageSources ?? prepared!.imageSources).find(image => image.sha256 === sha256);
    if (!image) return fail('ASSET_CANDIDATE_MODEL_IMAGE_MISSING', '候选缺少已核验的内嵌贴图。');
    return { sha256, mimeType: image.mimeType, width: image.width, height: image.height, decodedBytes: image.decodedBytes, hasTransparency: image.hasTransparency, bytes: new Uint8Array(image.bytes) };
  });
  const model = { draw, images, ...(preparedAnimation ? { animation: preparedAnimation.animation } : {}) };
  assertAssetCandidateAnimationBudget(model);
  let reference: AssetCandidateModelPreview['reference'];
  let referenceError = source.referenceError;
  if (source.reference) {
    try {
      const selected = source.reference;
      if (!/\.(png|jpe?g)$/iu.test(selected.path))
        fail('ASSET_CANDIDATE_REFERENCE_INVALID', '模型参考图必须是已核验的 PNG/JPEG。');
      const data = read(selected.path, selected.sha256, 20 * 1024 * 1024);
      const mime = /\.png$/iu.test(selected.path) ? 'image/png' : 'image/jpeg';
      inspectModelImage(data, mime, input.inspectorExecutable);
      read(selected.path, selected.sha256, 20 * 1024 * 1024);
      reference = { ...selected, dataUrl: `data:${mime};base64,${data.toString('base64')}` };
    } catch (error) {
      referenceError = `参考图未能通过核验，未显示：${error instanceof Error ? error.message : String(error)}`;
    }
  }
  // Retain the exact source version throughout preparation, including image decode.
  read(source.path, source.sha256, 32 * 1024 * 1024, source.bytes);
  return { kind: input.kind, requestId: input.requestId, jobId: input.jobId, candidateId: input.candidateId, sha256: source.sha256, model, surface: preparedAnimation?.surface ?? prepared?.surface, ...(reference ? { reference } : {}), ...(referenceError ? { referenceError } : {}) };
}
