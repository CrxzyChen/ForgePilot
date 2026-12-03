import { webcrypto } from 'node:crypto';
import { open, realpath } from 'node:fs/promises';
import { isAbsolute, relative } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { resolveWorkspacePath } from './project-path.ts';

/** Trusted host loader. Rust remains authoritative for document semantics.
 * Loading occurs at session creation, never during input or fixed ticks. */
export async function readNativeUiSource(
  root: string,
  source: string,
  signal?: AbortSignal,
) {
  const fail = (code: string): never => {
    throw new ProjectError(code, `UI source: ${source}`);
  };
  const current = () => {
    if (signal?.aborted) fail('NATIVE_UI_HOST_ABORTED');
  };
  current();
  if (
    typeof source !== 'string' ||
    source.length > 256 ||
    !source.endsWith('.json') ||
    /[\\:\p{Cc}]/u.test(source) ||
    source.split('/').some((part) => !part || part === '../runtime' || part === '..')
  )
    fail('NATIVE_UI_SOURCE_PATH');
  const canonicalRoot = await realpath(root);
  current();
  const target = await realpath(resolveWorkspacePath(canonicalRoot, source));
  current();
  const fromRoot = relative(canonicalRoot, target);
  if (
    isAbsolute(fromRoot) ||
    fromRoot === '..' ||
    fromRoot.startsWith('..') ||
    fromRoot.startsWith('..')
  )
    fail('NATIVE_UI_SOURCE_ESCAPE');
  const fd = await open(target, 'r');
  try {
    current();
    const stat = await fd.stat();
    current();
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024)
      fail('NATIVE_UI_SOURCE_LIMIT');
    const bytes = Buffer.alloc(stat.size + 1);
    let count = 0;
    while (count < bytes.length) {
      const { bytesRead: n } = await fd.read(
        bytes,
        count,
        Math.min(65536, bytes.length - count),
        count,
      );
      current();
      if (!n) break;
      count += n;
    }
    if (count !== stat.size) fail('NATIVE_UI_SOURCE_CHANGED');
    const content = bytes.subarray(0, count);
    const digest = await webcrypto.subtle.digest('SHA-256', content);
    current();
    let document: unknown;
    try {
      document = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(content),
      );
    } catch {
      fail('NATIVE_UI_SOURCE_JSON');
    }
    return {
      document,
      receipt: {
        version: 'native-ui-source/1' as const,
        source,
        sha256: Buffer.from(digest).toString('hex'),
        bytes: count,
      },
    };
  } finally {
    await fd.close();
    current();
  }
}
