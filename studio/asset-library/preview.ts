import type { SharedAssetPreview } from '../contracts/library-preview.ts';
import { planGltfImport } from '../model/model-gltf-import-plan.ts';
import { buildImportedGeometry } from '../model/model-import-geometry.ts';
import { parseMaterialSource } from '../model/material-source.ts';
import { inspectModelImage } from '../model/model-image-inspection.ts';
import type { SharedAssetRelease } from '../contracts/shared-assets.ts';
import { digest, fail, hash, safeRead } from './files.ts';
import { readEnvironmentRelease } from './environment.ts';
import { previewEnvironment } from '../environment/preview.ts';
import { SHARED_AUDIO_FILE_LIMIT, validateSharedAudio } from './audio.ts';
import { previewSharedAnimation } from './animation-preview.ts';
import { previewSharedEffect } from './effect-preview.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { previewWaterModel } from './water-model-preview.ts';

/** The existing static importer and editor renderer also own library previews. */
export async function previewSharedAsset(
  root: string,
  release: SharedAssetRelease,
  inspectorExecutable: string,
  signal?: AbortSignal,
  releaseHash?: string,
  options: { clipId?: string; effectRecipePath?: string } = {},
): Promise<SharedAssetPreview> {
  if (release.content.kind === 'effect')
    return previewSharedEffect(
      root,
      release,
      inspectorExecutable,
      signal,
      releaseHash,
      options,
    );
  if (release.content.kind === 'animation')
    return previewSharedAnimation(
      root,
      release,
      inspectorExecutable,
      signal,
      releaseHash,
      options,
    );
  if (release.content.kind === 'environment')
    return previewEnvironment(
      readEnvironmentRelease(root, release),
      inspectorExecutable,
      signal,
    );
  const asset = release.content.assets.find(
    (a) => a.id === release.content.resourceId,
  );
  if (!asset) fail('预览主资源不存在。');
  const bytes = safeRead(
    root,
    'blobs/sha256/' + asset.sha256,
    asset.kind === 'audio'
      ? Math.min(asset.bytes, SHARED_AUDIO_FILE_LIMIT)
      : asset.bytes,
  );
  if (hash(bytes) !== asset.sha256) fail('预览素材摘要不符。');
  if (asset.kind === 'audio') {
    if (
      release.version !== 'shared-asset-release/4' ||
      release.content.kind !== 'audio' ||
      bytes.length !== asset.bytes
    )
      fail('音频预览的发布版本或原文件长度不符。');
    digest(releaseHash);
    const metadata = validateSharedAudio(bytes);
    const encoded = bytes.toString('base64');
    if (encoded.length > 4 * Math.ceil(SHARED_AUDIO_FILE_LIMIT / 3))
      fail('音频预览载荷超过原文件预算。');
    return {
      kind: 'audio' as const,
      identity: {
        libraryId: release.libraryId,
        assetId: release.assetId,
        revision: release.revision,
        releaseHash,
        resourceId: asset.id,
        fileHash: asset.sha256,
      },
      name: release.name,
      mime: 'audio/wav' as const,
      bytes: bytes.length,
      metadata,
      dataUrl: 'data:audio/wav;base64,' + encoded,
    };
  }
  if (asset.kind === 'image') {
    const inspection = inspectModelImage(
      bytes,
      asset.mime,
      inspectorExecutable,
    );
    if (bytes.length > 32 * 1024 * 1024)
      fail('贴图过大，无法生成交互预览；源文件仍可引入。');
    return {
      kind: 'texture' as const,
      inspection,
      dataUrl: 'data:' + asset.mime + ';base64,' + bytes.toString('base64'),
    };
  }
  if (asset.kind === 'material')
    return {
      kind: 'material' as const,
      material: parseMaterialSource(bytes.toString('utf8')),
    };
  if (asset.kind !== 'mesh') fail('不支持的素材预览类型。');
  let prepared: ReturnType<typeof planGltfImport>;
  try {
    prepared = planGltfImport({
      importId: 'import:library-preview',
      sourcePath: asset.path,
      files: new Map([[asset.path, bytes]]),
      inspectorExecutable,
      normalMaps: true,
    });
  } catch (error) {
    if (error instanceof ModelDocumentError && error.diagnostic.code === 'MODEL_GLTF_MATERIAL_INVALID') {
      const native = await previewWaterModel(root, release, asset, bytes, inspectorExecutable, signal);
      if (native) return native;
    }
    throw error;
  }
  if (!prepared.document) fail('素材无法生成静态模型预览。');
  const draw = buildImportedGeometry(asset.id, prepared.document);
  const hashes = new Set(draw.textures.map((t) => t.imageHash));
  const images = prepared.imageSources
    .filter((i) => hashes.has(i.sha256))
    .map((i) => ({
      sha256: i.sha256,
      mimeType: i.mimeType,
      width: i.width,
      height: i.height,
      decodedBytes: i.decodedBytes,
      hasTransparency: i.hasTransparency,
      bytes: new Uint8Array(i.bytes),
    }));
  if (images.length !== hashes.size) fail('预览缺少已验证贴图。');
  return { kind: 'model' as const, draw, images };
}

