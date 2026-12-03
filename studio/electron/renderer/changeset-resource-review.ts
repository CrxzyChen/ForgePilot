import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import {
  changeSetResourceMime,
  isImportedModelSourceReviewPath,
  type ChangeSetResourceReview,
} from '../../contracts/changeset-resource-review.ts';

/** Verify all immutable byte evidence before allocating a display URL. */
export async function validateChangeSetResourceReview(
  change: StudioChangeSet,
  path: string,
  review: ChangeSetResourceReview,
  signal: AbortSignal,
) {
  const file = change.files.find((file) => file.path === path),
    mime = changeSetResourceMime(path);
  if (
    !file ||
    !mime ||
    review.id !== change.id ||
    review.proposalHash !== change.proposalHash ||
    review.path !== path ||
    review.mime !== mime
  )
    throw Error('资源审阅版本不一致，请重新打开。');
  for (const side of ['before', 'after'] as const) {
    signal.throwIfAborted();
    const value = review[side],
      expected = side === 'before' ? file.beforeHash : file.afterHash;
    if (!value || value.side !== side || value.fileHash !== expected)
      throw Error('资源审阅内容与提案不一致。');
    if (expected === null) {
      if (value.bytes !== null || value.inspection !== null)
        throw Error('资源缺失状态不一致。');
      continue;
    }
    const maximum = (mime.startsWith('audio/') ? 25 : 32) * 1024 * 1024;
    if (
      !(value.bytes instanceof Uint8Array) ||
      !value.bytes.byteLength ||
      value.bytes.byteLength > maximum ||
      !value.inspection
    )
      throw Error('未取得完整资源内容。');
    const bytes = new Uint8Array(value.bytes);
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      (n) => n.toString(16).padStart(2, '0'),
    ).join('');
    signal.throwIfAborted();
    if (hash !== expected) throw Error('资源内容校验失败。');
    const inspection = value.inspection;
    if (mime.startsWith('image/')) {
      if (
        inspection.kind !== 'model-image' ||
        inspection.mimeType !== mime ||
        inspection.sha256 !== hash ||
        !Number.isInteger(inspection.width) ||
        !Number.isInteger(inspection.height) ||
        inspection.width < 1 ||
        inspection.height < 1 ||
        inspection.width > 4096 ||
        inspection.height > 4096 ||
        inspection.decodedBytes !== inspection.width * inspection.height * 4
      )
        throw Error('图片解码证据不一致。');
    } else if (mime.startsWith('audio/')) {
      if (
        inspection.kind !== 'audio' ||
        !Number.isInteger(inspection.durationMs) ||
        inspection.durationMs < 1 ||
        inspection.durationMs > 601000 ||
        !Number.isInteger(inspection.sampleRateHz) ||
        inspection.sampleRateHz < 8000 ||
        inspection.sampleRateHz > 192000 ||
        ![1, 2].includes(inspection.channels) ||
        !Number.isSafeInteger(inspection.decodedSamples) ||
        inspection.decodedSamples < 1 ||
        !Number.isFinite(inspection.peak) ||
        !Number.isFinite(inspection.rms) ||
        !(mime === 'audio/wav'
          ? inspection.codec.startsWith('pcm_')
          : mime === 'audio/mpeg'
            ? inspection.codec === 'mp3'
            : inspection.codec === 'vorbis')
      )
        throw Error('音频解码证据不一致。');
    } else if (
      inspection.kind !== 'static-glb' ||
      (inspection.admission !== undefined && (inspection.admission !== 'authoring-source' || !isImportedModelSourceReviewPath(path))) ||
      inspection.gpuRendered !== false ||
      !Number.isSafeInteger(inspection.parts) ||
      inspection.parts < 1 ||
      !Number.isSafeInteger(inspection.triangles) ||
      inspection.triangles < 1 ||
      !Number.isSafeInteger(inspection.images) ||
      inspection.images < 0
    )
      throw Error('模型解码证据不一致。');
  }
  return review;
}
