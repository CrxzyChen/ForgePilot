import { closeSync, mkdirSync, openSync, renameSync, rmSync, writeSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname } from 'node:path';

/** Returns the digest of the bytes atomically installed, using caller-owned scratch. */
export function writeAtomicJsonParts(path: string, parts: Iterable<string>, scratch: Buffer): string {
  if (scratch.length !== 64 * 1024) throw Error('HISTORY_WRITE_BUFFER_SIZE');
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`, hash = createHash('sha256');
  let descriptor: number | undefined;
  let created = false;
  try {
    descriptor = openSync(temporary, 'wx');
    created = true;
    for (const part of parts) {
      for (let start = 0; start < part.length;) {
        let end = Math.min(start + 16 * 1024, part.length);
        if (end < part.length && part.charCodeAt(end - 1) >= 0xd800 && part.charCodeAt(end - 1) <= 0xdbff
          && part.charCodeAt(end) >= 0xdc00 && part.charCodeAt(end) <= 0xdfff) end--;
        const count = scratch.write(part.slice(start, end), 0, scratch.length, 'utf8');
        if (!count) throw Error('HISTORY_WRITE_ENCODING_PROGRESS');
        for (let offset = 0; offset < count;) {
          const written = writeSync(descriptor, scratch, offset, count - offset);
          if (!Number.isInteger(written) || written <= 0 || written > count - offset) throw Error('HISTORY_WRITE_NO_PROGRESS');
          offset += written;
        }
        hash.update(scratch.subarray(0, count)); start = end;
      }
    }
    closeSync(descriptor); descriptor = undefined;
    renameSync(temporary, path);
    return hash.digest('hex');
  } finally {
    try { if (descriptor !== undefined) closeSync(descriptor); }
    finally { if (created) rmSync(temporary, { force: true }); }
  }
}
