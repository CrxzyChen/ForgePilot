import { createHash } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { parseStaticUploadSourceTarget } from '../contracts/native-player-static-upload-source.ts';

export const STATIC_UPLOAD_SOURCE_BYTES = 64 * 1024 * 1024;
export const STATIC_UPLOAD_SOURCE_CHUNK = 65536;
const fail = (suffix: string) => new ProjectError(`PLAYER_STATIC_UPLOAD_SOURCE_${suffix}`, '静态资源已改变、不可读取或无法精确定位。');
const inside = (root: string, file: string) => { const p = relative(root, file); return p !== '..' && !p.startsWith(`..${sep}`) && !isAbsolute(p); };

/** Bounded raw-byte verification; no decoder, catalog membership or referrer claim. */
async function verify(root: string, input: unknown, assertCurrent: () => void, collect?: (size: number) => (chunk: Uint8Array, offset: number) => void) {
  const target = parseStaticUploadSourceTarget(input);
  assertCurrent();
  const canonical = await realpath(root); assertCurrent();
  async function checkedPath() {
    let file = canonical;
    for (const part of target.resource.path.split('/')) {
      file = join(file, part);
      const stat = await lstat(file); assertCurrent();
      if (stat.isSymbolicLink()) throw fail('PATH');
      const resolved = await realpath(file); assertCurrent();
      if (!inside(canonical, resolved)) throw fail('PATH');
    }
    return file;
  }
  const file = await checkedPath(); assertCurrent();
  const before = await lstat(file, { bigint: true }); assertCurrent();
  if (!before.isFile() || before.isSymbolicLink()) throw fail('PATH');
  if (before.size > BigInt(STATIC_UPLOAD_SOURCE_BYTES)) throw fail('BUDGET');
  const matches = (s: typeof before) => s.isFile() && !s.isSymbolicLink() && s.dev === before.dev && s.ino === before.ino && s.size === before.size && s.mtimeNs === before.mtimeNs && s.ctimeNs === before.ctimeNs;
  const handle = await open(file, 'r');
  try {
    assertCurrent();
    const opened = await handle.stat({ bigint: true }); assertCurrent();
    if (!matches(opened)) throw fail('STALE');
    const digest = createHash('sha256'), chunk = Buffer.alloc(STATIC_UPLOAD_SOURCE_CHUNK);
    const size = Number(before.size);
    const copy = collect?.(size);
    let bytes = 0;
    while (bytes <= size) {
      const result = await handle.read(chunk, 0, Math.min(chunk.length, size + 1 - bytes), null); assertCurrent();
      if (!result.bytesRead) break;
      bytes += result.bytesRead;
      if (bytes > size) throw fail('STALE');
      digest.update(chunk.subarray(0, result.bytesRead));
      copy?.(chunk.subarray(0, result.bytesRead), bytes - result.bytesRead);
    }
    const afterHandle = await handle.stat({ bigint: true }); assertCurrent();
    await checkedPath(); assertCurrent();
    const afterPath = await lstat(file, { bigint: true }); assertCurrent();
    if (bytes !== size || !matches(afterHandle) || !matches(afterPath)) throw fail('STALE');
    const contentSha256 = digest.digest('hex');
    if (contentSha256 !== target.resource.contentSha256) throw fail('STALE');
    return { target, contentSha256, bytes, assetKind: target.category === 'static-texture' ? 'image' as const : 'mesh' as const };
  } finally { await handle.close(); }
}
export async function verifyPlayerStaticUploadSource(root: string, input: unknown, assertCurrent: () => void) {
  try { const result = await verify(root, input, assertCurrent); assertCurrent(); return result; }
  catch (cause) { if (cause instanceof ProjectError) throw cause; throw fail('READ'); }
}

/** Binary opening explicitly opts into one bounded full-file allocation. */
export async function readPlayerStaticUploadSource(root: string, input: unknown, assertCurrent: () => void) {
  let data: Buffer | undefined;
  try {
    const result = await verify(root, input, assertCurrent, size => {
      const output = Buffer.alloc(size); data = output;
      return (chunk, offset) => output.set(chunk, offset);
    });
    assertCurrent();
    if (!data) throw fail('READ');
    return { ...result, data };
  } catch (cause) { if (cause instanceof ProjectError) throw cause; throw fail('READ'); }
}
