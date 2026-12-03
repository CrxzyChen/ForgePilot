import { spawn } from 'node:child_process';
import { extname, isAbsolute } from 'node:path';
import { reviewedSourcePath } from '../contracts/project-trash.ts';
import { ProjectError } from '../contracts/project.ts';
import { MOBILE_CONTENT_LIMITS } from '../contracts/mobile-package.ts';
import { parseInspection } from '../model/model-image-inspection.ts';
import { parseAudioCandidateInspection } from './audio-candidate-inspection.ts';
import type { ChangeSetResourceInspection } from '../contracts/changeset-resource-review.ts';

const formats: Record<string, { mime: string; flag: string; maximum: number }> =
  {
    '.png': {
      mime: 'image/png',
      flag: '--inspect-model-image-stdin',
      maximum: 32 * 1024 * 1024,
    },
    '.jpg': {
      mime: 'image/jpeg',
      flag: '--inspect-model-image-stdin',
      maximum: 32 * 1024 * 1024,
    },
    '.jpeg': {
      mime: 'image/jpeg',
      flag: '--inspect-model-image-stdin',
      maximum: 32 * 1024 * 1024,
    },
    '.wav': {
      mime: 'audio/wav',
      flag: '--inspect-audio-stdin',
      maximum: 25 * 1024 * 1024,
    },
    '.mp3': {
      mime: 'audio/mpeg',
      flag: '--inspect-audio-stdin',
      maximum: 25 * 1024 * 1024,
    },
    '.ogg': {
      mime: 'audio/ogg',
      flag: '--inspect-audio-stdin',
      maximum: 25 * 1024 * 1024,
    },
    '.glb': {
      mime: 'model/gltf-binary',
      flag: '--inspect-static-glb-stdin',
      maximum: 32 * 1024 * 1024,
    },
  };

export function isBinaryReviewPath(path: string): boolean {
  return Object.hasOwn(formats, extname(reviewedSourcePath(path)).toLowerCase());
}

/** No public executable/flag selection. Resolve only after the host admits an open. */
export async function inspectBinaryReview(
  path: string,
  bytes: Buffer,
  executable: string,
  signal: AbortSignal,
): Promise<ChangeSetResourceInspection> {
  signal.throwIfAborted();
  const format = formats[extname(reviewedSourcePath(path)).toLowerCase()];
  if (!format)
    throw new ProjectError(
      'CHANGESET_REVIEW_BINARY',
      'No structured decoder is available for this binary format.',
    );
  return inspectFormat(format, bytes, executable, signal);
}

/** Packaging consumes the same native GLB decoder, with the mobile file limit. */
export function inspectEmbeddedModel(bytes: Buffer, executable: string, signal: AbortSignal) {
  return inspectFormat({...formats['.glb']!, maximum: MOBILE_CONTENT_LIMITS.fileBytes}, bytes, executable, signal);
}

async function inspectFormat(
  format: {mime: string; flag: string; maximum: number}, bytes: Buffer,
  executable: string, signal: AbortSignal,
): Promise<ChangeSetResourceInspection> {
  signal.throwIfAborted();
  if (!bytes.length || bytes.length > format.maximum)
    throw new ProjectError(
      'CHANGESET_REVIEW_BINARY_SIZE',
      'Asset exceeds the selected decoder input budget.',
    );
  if (!isAbsolute(executable))
    throw new ProjectError(
      'CHANGESET_REVIEW_INSPECTOR_UNAVAILABLE',
      'A trusted absolute inspector executable is required.',
    );
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(executable, [format.flag], {
      windowsHide: true,
      env: {
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        NODE_ENV: 'production',
      },
    });
    let size = 0,
      failed = false;
    const chunks: Buffer[] = [];
    const stop = () => {
      failed = true;
      child.kill();
    };
    const timer = setTimeout(stop, 20_000);
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
    const collect = (chunk: Buffer, keep: boolean) => {
      size += chunk.length;
      if (size > 16 * 1024) {
        stop();
        return;
      }
      if (!failed && keep) chunks.push(chunk);
    };
    child.stdout.on('data', (chunk: Buffer) => collect(chunk, true));
    child.stderr.on('data', (chunk: Buffer) => collect(chunk, false));
    child.once('error', stop);
    child.stdin.on('error', stop);
    // Await close even on abort/error: an opening slot never outlives its child.
    child.once('close', (code) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (failed || code !== 0 || signal.aborted)
        reject(
          new ProjectError(
            'CHANGESET_REVIEW_DECODE_FAILED',
            'Native asset inspection failed, was canceled or exceeded its budget.',
          ),
        );
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });
    child.stdin.end(bytes);
  });
  signal.throwIfAborted();
  if (format.mime.startsWith('image/'))
    return {
      kind: 'model-image',
      ...parseInspection(stdout, bytes, format.mime),
    };
  if (format.mime.startsWith('audio/'))
    return parseAudioCandidateInspection(stdout, format.mime);
  let result: Record<string, unknown>;
  try {
    result = JSON.parse(stdout);
  } catch {
    throw new ProjectError(
      'CHANGESET_REVIEW_INSPECTION_INVALID',
      'Invalid native static GLB report.',
    );
  }
  if (
    !result ||
    result.kind !== 'static-glb' ||
    result.gpuRendered !== false ||
    !Number.isSafeInteger(result.parts) ||
    Number(result.parts) < 1 ||
    !Number.isSafeInteger(result.triangles) ||
    Number(result.triangles) < 1 ||
    !Number.isSafeInteger(result.images) ||
    Number(result.images) < 0
  )
    throw new ProjectError(
      'CHANGESET_REVIEW_INSPECTION_INVALID',
      'Unsupported native static GLB report.',
    );
  return {
    kind: 'static-glb',
    parts: Number(result.parts),
    triangles: Number(result.triangles),
    images: Number(result.images),
    gpuRendered: false,
  };
}
