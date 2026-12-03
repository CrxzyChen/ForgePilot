import {
  closeSync, existsSync, fstatSync, fsyncSync, ftruncateSync, mkdirSync, openSync,
  readdirSync, readSync, unlinkSync, writeSync,
} from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { assertWorkspaceFilePaths } from '../../compiler/resource-path.ts';
import type { HistoryEntry } from '../transactions/types.ts';
import { writeAtomicJsonParts } from '../transactions/atomic-json-parts.ts';

export type HistoryFile = { schemaVersion: '1.0.0'; cursor: number; entries: HistoryEntry[] };
export type HistoryHead = {
  schemaVersion: '2.0.0';
  archive: string;
  bytes: number;
  sha256: string;
  count: number;
  cursor: number;
  metadata: Record<string, unknown>;
};
const directory = '.aigame/local/workspace-history-payloads';
const archiveName = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jsonl$/u;
// The reproduced 132 KiB file stays in the original format. The 4 and 16 MiB
// workloads pay one conversion, then write only one record per ordinary edit.
export const incrementalHistoryThreshold = 1024 * 1024;

function invalid(): never {
  throw Error('WORKSPACE_HISTORY_INVALID');
}

export function hasHistoryArchives(root: string) {
  return existsSync(join(root, directory));
}

function payloadPath(root: string, archive: string) {
  if (!archiveName.test(archive)) invalid();
  const relative = `${directory}/${archive}`;
  assertWorkspaceFilePaths(root, [relative]);
  return join(root, relative);
}

function validateEntry(value: HistoryEntry) {
  if (!value || typeof value.id !== 'string' || typeof value.label !== 'string' ||
      typeof value.createdAt !== 'string') invalid();
  for (const states of [value.before, value.after]) {
    if (!Array.isArray(states)) invalid();
    for (const state of states) {
      if (!state || typeof state.path !== 'string' ||
          !(state.content === null || typeof state.content === 'string') ||
          !(state.encoding === undefined || state.encoding === 'utf8' || state.encoding === 'base64')) invalid();
    }
  }
}

export function validateHistoryEntries(entries: HistoryEntry[]) {
  for (const entry of entries) validateEntry(entry);
}

function validateHead(head: HistoryHead) {
  if (typeof head.archive !== 'string' || !archiveName.test(head.archive) ||
      !Number.isSafeInteger(head.bytes) || head.bytes < 0 ||
      typeof head.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(head.sha256) ||
      !Number.isSafeInteger(head.count) || head.count < 0 ||
      !Number.isSafeInteger(head.cursor) || head.cursor < 0 || head.cursor > head.count ||
      !head.metadata || typeof head.metadata !== 'object' || Array.isArray(head.metadata)) invalid();
}

// The live history must survive archive retirement by another writer. Keep a
// private, lossless copy of large file states, shared across identical edits.
// UTF-16LE also preserves individual surrogate code units in authoring strings.
function retainContent(state: HistoryEntry['before'][number], bytes: Buffer) {
  Object.defineProperty(state, 'content', {
    enumerable: true,
    configurable: true,
    get() { return inflateRawSync(bytes).toString('utf16le'); },
    set(value: string | null) {
      Object.defineProperty(this, 'content', { value, writable: true, enumerable: true, configurable: true });
    },
  });
}

function packHistoryEntry(entry: HistoryEntry, pool: Map<string, Buffer>) {
  for (const states of [entry.before, entry.after]) {
    for (const state of states) {
      if (state.content === null || state.content.length < 64 * 1024) continue;
      const raw = Buffer.from(state.content, 'utf16le');
      const key = createHash('sha256').update(raw).digest('hex');
      let packed = pool.get(key);
      if (!packed) {
        packed = deflateRawSync(raw, { level: 1 });
        pool.set(key, packed);
      }
      retainContent(state, packed);
    }
  }
}

/** Verify exactly the committed prefix. A killed writer may have left a tail. */
export function readArchive(root: string, head: HistoryHead, scratch: Buffer, entries?: HistoryEntry[]) {
  validateHead(head);
  const descriptor = openSync(payloadPath(root, head.archive), 'r');
  const hash = createHash('sha256');
  const pool = new Map<string, Buffer>();
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size < head.bytes) invalid();
    let parts: Buffer[] = [];
    for (let offset = 0; offset < head.bytes;) {
      const count = readSync(descriptor, scratch, 0, Math.min(head.bytes - offset, scratch.length), offset);
      if (!count) invalid();
      offset += count;
      const chunk = scratch.subarray(0, count);
      hash.update(chunk);
      if (!entries) continue;
      let start = 0;
      for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, start)) {
        const last = chunk.subarray(start, end);
        const line = parts.length ? Buffer.concat([...parts, last]) : last;
        const entry = JSON.parse(line.toString('utf8')) as HistoryEntry;
        validateEntry(entry);
        packHistoryEntry(entry, pool);
        entries.push(entry);
        parts = [];
        start = end + 1;
      }
      if (start < count) parts.push(Buffer.from(chunk.subarray(start)));
    }
    if (parts.length || (entries && entries.length !== head.count) ||
        hash.copy().digest('hex') !== head.sha256) invalid();
    return hash;
  } finally {
    closeSync(descriptor);
  }
}

// Only mutations under the workspace owner lock collect unpublished or retired
// generations. Readers never unlink another process's in-flight candidate.
function collectArchives(root: string, current: string) {
  assertWorkspaceFilePaths(root, [directory]);
  for (const file of readdirSync(join(root, directory), { withFileTypes: true })) {
    if (file.name !== current && file.isFile() && archiveName.test(file.name)) {
      try {
        unlinkSync(payloadPath(root, file.name));
      } catch (error) {
        // An open reader can temporarily hold a Windows file. Retry on the
        // next successful mutation; the committed root is already installed.
        if (!['ENOENT', 'EPERM', 'EBUSY', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      }
    }
  }
}

/** A committed prefix is immutable. Branches/changed aliases get a fresh generation. */
export function saveArchive(
  root: string, path: string, state: HistoryFile, scratch: Buffer, previous: HistoryHead | undefined,
  reuse: 'append' | 'cursor' | undefined, matchesHead: () => boolean,
) {
  if (!matchesHead()) throw Error('WORKSPACE_HISTORY_CONFLICT');
  const existing = reuse ? previous : undefined;
  const archive = existing?.archive ?? `${randomUUID()}.jsonl`;
  payloadPath(root, archive);
  const metadata = existing?.metadata ??
    Object.fromEntries(Object.entries(state).filter(([key]) => !['schemaVersion', 'cursor', 'entries'].includes(key)));
  if (!Number.isSafeInteger(state.cursor) || state.cursor < 0 || state.cursor > state.entries.length) invalid();
  // The caller checks the head under the owner lock. Verify the bound data too:
  // an external editor can change bytes through an open handle after reload.
  const verified = previous ? readArchive(root, previous, scratch) : undefined;
  if (existing && reuse === 'append') validateEntry(state.entries[state.entries.length - 1]);
  if (!existing) validateHistoryEntries(state.entries);
  const hash = existing ? verified! : createHash('sha256');
  let bytes = existing?.bytes ?? 0;
  mkdirSync(join(root, directory), { recursive: true });
  // Clean old generations while the old head is authoritative. Defer collecting
  // the previous generation until after a successful head swap.
  if (previous) collectArchives(root, previous.archive);
  let created = false, published = false;
  try {
    if (reuse !== 'cursor') {
      const fd = openSync(payloadPath(root, archive), existing ? 'r+' : 'wx');
      created = !existing;
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.nlink !== 1 || stat.size < bytes) invalid();
        if (stat.size > bytes) ftruncateSync(fd, bytes);
        const entries = existing ? [state.entries[state.entries.length - 1]] : state.entries;
        for (const entry of entries) {
          const row = Buffer.from(JSON.stringify(entry) + '\n');
          for (let start = 0; start < row.length;) {
            const length = Math.min(scratch.length, row.length - start);
            const written = writeSync(fd, row, start, length, bytes);
            if (!Number.isInteger(written) || written < 1 || written > length) throw Error('HISTORY_WRITE_NO_PROGRESS');
            start += written;
            bytes += written;
          }
          hash.update(row);
        }
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
    }
    const head: HistoryHead = { schemaVersion: '2.0.0', archive, bytes, sha256: hash.copy().digest('hex'),
      count: state.entries.length, cursor: state.cursor, metadata };
    if (!matchesHead()) throw Error('WORKSPACE_HISTORY_CONFLICT');
    const digest = writeAtomicJsonParts(path, [JSON.stringify(head) + '\n'], scratch);
    published = true;
    if (!existing) {
      // Publication cannot be undone by a later collection failure. Any
      // uncollected generation is retried before the next v2 mutation.
      try { collectArchives(root, archive); } catch { /* deferred collection */ }
    }
    return { digest, head };
  } finally {
    if (!published) {
      try {
        // A failed rename can have an uncertain outcome. Reclaim only if the
        // same previous head is still authoritative.
        if (matchesHead()) {
          if (created) unlinkSync(payloadPath(root, archive));
          else if (existing && reuse === 'append') {
            const fd = openSync(payloadPath(root, archive), 'r+');
            try {
              const stat = fstatSync(fd);
              if (stat.isFile() && stat.nlink === 1 && stat.size > existing.bytes) ftruncateSync(fd, existing.bytes);
            } finally { closeSync(fd); }
          }
        }
      } catch {
        // Preserve the primary write failure. The next writer can discard any
        // remaining tail or abandoned generation, as after a killed process.
      }
    }
  }
}
