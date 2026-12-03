import { createHash } from 'node:crypto';
import { open, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export async function verifyModelQueryReceipt(
  root: string,
  guards: { path: string; sha256: string | null; bytes: number | null }[],
  signal?: AbortSignal,
) {
  const fail = (): never => {
    throw new ModelDocumentError(
      'MODEL_RESOURCE_QUERY_STALE',
      '/resource',
      'Model dependencies changed during query; refresh current resource state.',
    );
  };
  if (guards.length > 263) fail();
  let total = 0;
  for (const guard of guards) {
    signal?.throwIfAborted();
    assertModelTransactionPaths(root, [guard.path]);
    const path = join(root, guard.path);
    const info = await lstat(path).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (guard.sha256 === null) {
      if (info) fail();
      continue;
    }
    if (
      !info?.isFile() ||
      info.size !== guard.bytes ||
      info.size > 128 * 1024 * 1024
    )
      fail();
    total += info!.size;
    if (total > 264 * 1024 * 1024) fail();
    const file = await open(path, 'r');
    try {
      const digest = createHash('sha256');
      const buffer = Buffer.alloc(1024 * 1024);
      let position = 0;
      while (position < info!.size) {
        signal?.throwIfAborted();
        const read = await file.read(
          buffer,
          0,
          Math.min(buffer.length, info!.size - position),
          position,
        );
        if (!read.bytesRead) fail();
        digest.update(buffer.subarray(0, read.bytesRead));
        position += read.bytesRead;
      }
      if (
        (await file.stat()).size !== info!.size ||
        digest.digest('hex') !== guard.sha256
      )
        fail();
      assertModelTransactionPaths(root, [guard.path]);
      const current = await lstat(path);
      if (
        current.ino !== info!.ino ||
        current.dev !== info!.dev ||
        current.size !== info!.size ||
        current.mtimeMs !== info!.mtimeMs
      )
        fail();
    } finally {
      await file.close();
    }
  }
  signal?.throwIfAborted();
}
