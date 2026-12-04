import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { ProjectError } from '../contracts/project.ts';

export type TexturePreparation = { version: 'native-texture-delivery/1' | 'native-texture-delivery/2' | 'native-texture-delivery/3'; algorithm: string; models: number; bytes: number; preparationMs: number };

/** The staging owner keeps this child until exit, including cancellation. */
export function prepareNativeTextures(executable: string, packagePath: string, signal?: AbortSignal): Promise<TexturePreparation> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['--prepare-model-textures', packagePath], {
      cwd: dirname(packagePath), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '', failure: string | undefined;
    const stop = (code: string) => { failure ??= code; child.kill(); };
    const abort = () => stop('NATIVE_PREVIEW_CANCELLED');
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const timeout = setTimeout(() => stop('TEXTURE_PREPARATION_TIMEOUT'), 120_000);
    child.on('error', () => { failure ??= 'TEXTURE_PREPARATION_PROCESS'; });
    child.stdout.on('data', (data: Buffer) => {
      if (Buffer.byteLength(stdout) + data.length > 128 * 1024) stop('TEXTURE_PREPARATION_OUTPUT_LIMIT');
      else stdout += data.toString('utf8');
    });
    child.stderr.on('data', (data: Buffer) => {
      if (Buffer.byteLength(stderr) + data.length > 128 * 1024) stop('TEXTURE_PREPARATION_OUTPUT_LIMIT');
      else stderr += data.toString('utf8');
    });
    child.once('close', (code) => {
      clearTimeout(timeout); signal?.removeEventListener('abort', abort);
      if (failure || code !== 0) {
        reject(new ProjectError(failure ?? 'TEXTURE_PREPARATION_FAILED', stderr.slice(0, 1024))); return;
      }
      try {
        const value = JSON.parse(stdout) as TexturePreparation;
        if ((value.version !== 'native-texture-delivery/1' && value.version !== 'native-texture-delivery/2' && value.version !== 'native-texture-delivery/3') || value.algorithm !== 'rgba8-image0.25.8-mip-f32/1' ||
            !Number.isInteger(value.models) || value.models < 0 || value.models > 1024 ||
            !Number.isInteger(value.bytes) || value.bytes < 0 || value.bytes > (value.version === 'native-texture-delivery/3' ? 2048 : 768) * 1024 * 1024 ||
            !Number.isFinite(value.preparationMs) || value.preparationMs < 0) throw Error('Invalid preparation receipt');
        resolve(value);
      } catch { reject(new ProjectError('TEXTURE_PREPARATION_RECEIPT', 'Invalid resource preparation receipt.')); }
    });
  });
}
