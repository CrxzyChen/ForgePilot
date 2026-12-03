import { open, realpath } from 'node:fs/promises';
import { relative, isAbsolute } from 'node:path';
import { webcrypto } from 'node:crypto';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import { nativeAudioWaveMetadata } from '../compiler/native-audio-wave.ts';

export type NativeAudioResource = {
  bytes: Uint8Array;
  metadata: {
    sampleRate: number;
    channels: number;
    frames: number;
    decodedBytes: number;
  };
};
const LIMIT = 25 * 1024 * 1024;
let active = 0;
/** Cold, bounded asynchronous resource read. No synchronous file read or hash on input dispatch. */
export async function readNativeAudioResource(
  root: string,
  path: string,
  expectedHash: string,
  current: () => boolean,
): Promise<NativeAudioResource> {
  if (
    typeof path !== 'string' ||
    typeof expectedHash !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(expectedHash)
  )
    throw Error('NATIVE_AUDIO_RESOURCE_REQUEST');
  if (active >= 2) throw Error('NATIVE_AUDIO_RESOURCE_BUSY');
  active++;
  try {
    const canonicalRoot = await realpath(root);
    const target = await realpath(resolveWorkspacePath(canonicalRoot, path));
    const rel = relative(canonicalRoot, target);
    if (rel.startsWith('..') || isAbsolute(rel))
      throw Error('NATIVE_AUDIO_RESOURCE_ESCAPE');
    if (!current()) throw Error('WORKSPACE_CHANGED');
    const file = await open(target, 'r');
    let bytes: Buffer;
    try {
      const stats = await file.stat();
      if (!stats.isFile() || stats.size < 12 || stats.size > LIMIT)
        throw Error('NATIVE_AUDIO_RESOURCE_SIZE');
      bytes = Buffer.alloc(stats.size + 1);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(
          bytes,
          offset,
          bytes.length - offset,
          offset,
        );
        if (!bytesRead) break;
        offset += bytesRead;
      }
      if (offset !== stats.size) throw Error('NATIVE_AUDIO_RESOURCE_CHANGED');
      bytes = bytes.subarray(0, offset);
    } finally {
      await file.close();
    }
    const digest = Buffer.from(
      await webcrypto.subtle.digest('SHA-256', bytes),
    ).toString('hex');
    if (digest !== expectedHash) throw Error('NATIVE_AUDIO_RESOURCE_HASH');
    const metadata = nativeAudioWaveMetadata(bytes);
    if (!current()) throw Error('WORKSPACE_CHANGED');
    return { bytes, metadata };
  } finally {
    active--;
  }
}
