import type { RuntimeSnapshotPage, RuntimeSnapshotPages } from '../contracts/runtime-test-data.ts';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { ProjectError } from '../contracts/project.ts';
const pageLimit = 16 * 1024 * 1024;
const totalLimit = 256 * 1024 * 1024;
const wireLimit = 16 * 1024 * 1024;
const digest = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const fail = (): never => {
  throw new ProjectError(
    'RUNTIME_SNAPSHOT_PAGE_INVALID',
    'Runtime snapshot page is missing, corrupt, or exceeds its budget.',
  );
};

/** Lossless internal report storage; pages never become simulation state. */
export function packRuntimeSnapshots(
  snapshots: readonly unknown[],
): RuntimeSnapshotPages {
  const pages: RuntimeSnapshotPage[] = [];
  let group: string[] = [],
    bytes = 2,
    total = 0,
    wire = 0;
  const flush = () => {
    if (!group.length) return;
    const raw = Buffer.from(`[${group.join(',')}]`);
    const data = gzipSync(raw).toString('base64');
    total += raw.length;
    wire += data.length;
    if (total > totalLimit || wire > wireLimit) fail();
    pages.push({
      count: group.length,
      bytes: raw.length,
      sha256: digest(raw),
      data,
    });
    group = [];
    bytes = 2;
  };
  for (const snapshot of snapshots) {
    const encoded = JSON.stringify(snapshot);
    if (encoded === undefined) fail();
    const size = Buffer.byteLength(encoded);
    if (size + 2 > pageLimit) fail();
    if (bytes + size + (group.length ? 1 : 0) > pageLimit) flush();
    bytes += size + (group.length ? 1 : 0);
    group.push(encoded);
  }
  flush();
  return { codec: 'gzip-json-v1', count: snapshots.length, pages };
}

export function validateRuntimeSnapshotPages(
  archive: RuntimeSnapshotPages,
): void {
  if (
    !archive ||
    archive.codec !== 'gzip-json-v1' ||
    !Array.isArray(archive.pages) ||
    archive.pages.length > 256 ||
    !Number.isSafeInteger(archive.count) ||
    archive.count < 0
  )
    fail();
  let count = 0,
    total = 0,
    wire = 0;
  for (const page of archive.pages) {
    if (
      !page ||
      !Number.isSafeInteger(page.count) ||
      page.count < 1 ||
      !Number.isSafeInteger(page.bytes) ||
      page.bytes < 2 ||
      page.bytes > pageLimit ||
      typeof page.data !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(page.sha256)
    )
      fail();
    count += page.count;
    total += page.bytes;
    wire += page.data.length;
  }
  if (count !== archive.count || total > totalLimit || wire > wireLimit) fail();
}

/** Decode only pages overlapping an unfiltered index range. */
export function readRuntimeSnapshots(
  archive: RuntimeSnapshotPages,
  offset: number,
  limit: number,
): unknown[] {
  validateRuntimeSnapshotPages(archive);
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 0 ||
    limit > 100
  )
    fail();
  const items: unknown[] = [];
  let first = 0;
  for (const page of archive.pages) {
    const end = first + page.count;
    if (first < offset + limit && end > offset) {
      let raw: Buffer;
      try {
        raw = gunzipSync(Buffer.from(page.data, 'base64'), {
          maxOutputLength: pageLimit,
        });
      } catch {
        return fail();
      }
      if (raw.length !== page.bytes || digest(raw) !== page.sha256) fail();
      let decoded: unknown;
      try {
        decoded = JSON.parse(raw.toString('utf8'));
      } catch {
        return fail();
      }
      if (!Array.isArray(decoded)) return fail();
      if (decoded.length !== page.count) return fail();
      items.push(
        ...decoded.slice(
          Math.max(0, offset - first),
          Math.min(page.count, offset + limit - first),
        ),
      );
    }
    first = end;
    if (first >= offset + limit) break;
  }
  return items;
}
