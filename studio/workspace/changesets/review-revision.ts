import { createHash } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import { ProjectError } from '../../contracts/project.ts';

/** Host-only durable byte binding; never a caller-selected approval grant. */
export type ReviewRevision = Readonly<{ bytes: number; sha256: string }>;
export const REVIEW_REVISION_CHUNK_BYTES = 64 * 1024;
export const reviewRevision = (bytes: Buffer): ReviewRevision => ({
  bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
});
export const staleReview = () => new ProjectError('CHANGESET_REVIEW_STALE', '提案内容或审批状态已改变，请重新审阅。');
export function assertReviewRevision(bytes: Buffer, expected: ReviewRevision) {
  if (bytes.length !== expected.bytes || reviewRevision(bytes).sha256 !== expected.sha256) throw staleReview();
}

/** Exact external-edit detection, not a timestamp cache. Hash only bounded chunks
 * between asynchronous reads; no DTO decoding, full buffer or serialization.
 * This still performs O(record bytes) I/O and hashing on each validation. */
export async function verifyReviewRevision(path: string, expected: ReviewRevision, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const file = await open(path, 'r').catch(error => {
    if (error?.code === 'ENOENT') throw staleReview();
    throw error;
  });
  let bytes = 0, chunks = 0;
  try {
    const before = await file.stat({ bigint: true });
    if (!before.isFile() || before.size !== BigInt(expected.bytes)) throw staleReview();
    const scratch = Buffer.allocUnsafe(REVIEW_REVISION_CHUNK_BYTES), hash = createHash('sha256');
    while (true) {
      signal?.throwIfAborted();
      const { bytesRead } = await file.read(scratch, 0, Math.min(scratch.length, expected.bytes - bytes + 1), null);
      signal?.throwIfAborted();
      if (!bytesRead) break;
      bytes += bytesRead; chunks++;
      if (bytes > expected.bytes) throw staleReview();
      hash.update(scratch.subarray(0, bytesRead));
    }
    if (bytes !== expected.bytes || hash.digest('hex') !== expected.sha256) throw staleReview();
    // Hashing an old open descriptor must not validate a newly replaced path.
    // These checks supplement the content digest; timestamps never substitute for it.
    const after = await file.stat({ bigint: true });
    const current = await stat(path, { bigint: true }).catch(error => {
      if (error?.code === 'ENOENT') throw staleReview();
      throw error;
    });
    signal?.throwIfAborted();
    for (const value of [after, current])
      if (value.dev !== before.dev || value.ino !== before.ino || value.size !== before.size ||
          value.mtimeNs !== before.mtimeNs || value.ctimeNs !== before.ctimeNs) throw staleReview();
    return { bytes, chunks, maxChunkBytes: REVIEW_REVISION_CHUNK_BYTES };
  } finally { await file.close(); }
}
