import { decodeNativeAudioWave } from '../compiler/native-audio-wave.ts';
import type { SharedAssetRecord } from '../contracts/shared-assets.ts';
import { fail, LIBRARY_LIMITS } from './files.ts';
import { resolveSharedMetadata, sharedMetadataReferences } from './metadata.ts';

export const SHARED_AUDIO_FILE_LIMIT = 25 * 1024 * 1024;

/** Cold admission fully decodes, but the library retains only original bytes. */
export function validateSharedAudio(bytes: Buffer) {
  const { sampleRate, channels, frames, decodedBytes } =
    decodeNativeAudioWave(bytes);
  return { sampleRate, channels, frames, decodedBytes };
}

/** Only explicitly owned metadata joins the clip; source paths are provenance,
 * never implicit file dependencies or instructions to collect a project. */
export function sharedAudioMetadata(
  asset: SharedAssetRecord,
  read?: (path: string) => Buffer,
) {
  const paths = sharedMetadataReferences(asset);
  for (const value of [
    asset.source,
    typeof asset.importSettings === 'string' ? undefined : asset.importSettings,
  ]) {
    if (
      value !== undefined &&
      (!value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Buffer.byteLength(JSON.stringify(value)) > LIBRARY_LIMITS.metadata)
    )
      fail('音频来源或导入元数据无效或超过预算。');
  }
  // A reader explicitly opts into the effect/release6 current-origin closure.
  // Legacy audio/release4 callers retain the original direct references.
  return read ? resolveSharedMetadata(asset, read, true) : paths;
}
