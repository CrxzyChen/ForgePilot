import { spawn, spawnSync } from 'node:child_process';
import { createHash, webcrypto } from 'node:crypto';
import { ProjectError } from '../contracts/project.ts';

/** Internal, device-free inspection. Run from the model worker, never the UI thread. */
export function inspectModelImage(
  bytes: Buffer,
  mime: string,
  executable: string,
) {
  validateInput(bytes, mime);
  const result = spawnSync(executable, ['--inspect-model-image-stdin'], {
    input: bytes,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20_000,
    maxBuffer: 16 * 1024,
    env: inspectorEnvironment(),
  });
  if (result.error || result.status !== 0) throw decodeError();
  return parseInspection(result.stdout, bytes, mime);
}

const inspectorEnvironment = () => ({
  SystemRoot: process.env.SystemRoot,
  WINDIR: process.env.WINDIR,
  NODE_ENV: 'production' as const,
});
const decodeError = () =>
  new ProjectError('MODEL_IMAGE_DECODE_FAILED', '贴图解码失败或超出检查预算。');

/** Asynchronous counterpart for interactive preview. Supports caller cancellation. */
export async function inspectModelImageAsync(
  bytes: Buffer,
  mime: string,
  executable: string,
  signal?: AbortSignal,
) {
  validateInput(bytes, mime);
  if (signal?.aborted) throw decodeError();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(executable, ['--inspect-model-image-stdin'], {
      windowsHide: true,
      timeout: 20_000,
      env: inspectorEnvironment(),
      signal,
    });
    let size = 0;
    const chunks: Buffer[] = [];
    const collect = (chunk: Buffer, keep: boolean) => {
      size += chunk.length;
      if (size > 16 * 1024) {
        child.kill();
        reject(decodeError());
        return;
      }
      if (keep) chunks.push(chunk);
    };
    child.stdout.on('data', (chunk: Buffer) => collect(chunk, true));
    child.stderr.on('data', (chunk: Buffer) => collect(chunk, false));
    child.once('error', () => reject(decodeError()));
    child.stdin.on('error', () => {
      child.kill();
      reject(decodeError());
    });
    child.once('close', (code) =>
      code === 0 && size <= 16 * 1024
        ? resolve(Buffer.concat(chunks).toString('utf8'))
        : reject(decodeError()),
    );
    child.stdin.end(bytes);
  });
  const digest = Buffer.from(await webcrypto.subtle.digest('SHA-256', bytes)).toString('hex');
  return parseInspection(stdout, bytes, mime, digest);
}

function validateInput(bytes: Buffer, mime: string) {
  if (!bytes.length || bytes.length > 128 * 1024 * 1024)
    throw new ProjectError(
      'MODEL_IMAGE_SIZE_INVALID',
      '贴图输入超出字节预算。',
    );
  if (mime !== 'image/png' && mime !== 'image/jpeg')
    throw new ProjectError(
      'MODEL_IMAGE_MIME_INVALID',
      '模型贴图仅支持 PNG/JPEG。',
    );
}

export function parseInspection(stdout: string, bytes: Buffer, mime: string, asyncDigest?: string) {
  let data: unknown;
  try {
    data = JSON.parse(stdout);
  } catch {
    throw new ProjectError(
      'MODEL_IMAGE_INSPECTION_INVALID',
      '贴图检查器返回无效结果。',
    );
  }
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new ProjectError(
      'MODEL_IMAGE_INSPECTION_INVALID',
      '贴图检查器返回无效结果。',
    );
  const report = data as Record<string, unknown>;
  const { width, height, decodedBytes, hasTransparency, mimeType } = report;
  if (
    report.kind !== 'model-image' ||
    typeof width !== 'number' ||
    !Number.isInteger(width) ||
    width < 1 ||
    width > 4096 ||
    typeof height !== 'number' ||
    !Number.isInteger(height) ||
    height < 1 ||
    height > 4096 ||
    decodedBytes !== width * height * 4 ||
    typeof hasTransparency !== 'boolean' ||
    (mimeType !== 'image/png' && mimeType !== 'image/jpeg')
  )
    throw new ProjectError(
      'MODEL_IMAGE_INSPECTION_INVALID',
      '贴图检查器返回不支持的数据。',
    );
  if (mimeType !== mime)
    throw new ProjectError(
      'MODEL_IMAGE_MIME_MISMATCH',
      '贴图内容与声明的 MIME 不一致。',
    );
  return {
    mimeType,
    width,
    height,
    decodedBytes: width * height * 4,
    hasTransparency,
    sha256: asyncDigest ?? createHash('sha256').update(bytes).digest('hex'),
  };
}
