import { createHash } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { parseUploadSourceTarget, type UploadSourceTarget } from '../contracts/native-player-upload-source.ts';

export const UPLOAD_SOURCE_BYTES = 4 * 1024 * 1024;
const fail = (code: string) => new ProjectError(code, '上传来源已改变、不可读取或无法精确定位。');
const inside = (root: string, file: string) => { const p = relative(root, file); return p !== '..' && !p.startsWith(`..${sep}`) && !isAbsolute(p); };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function verifyUploadSourceMembership(value: unknown, target: UploadSourceTarget): void {
  if (!object(value) || value.schemaVersion !== '2.0.0-alpha.1' || value.id !== target.source.sceneId || !Array.isArray(value.objects)) throw fail('PLAYER_UPLOAD_SOURCE_MEMBERSHIP');
  const objects = value.objects.filter(o => object(o) && o.id === target.objectId);
  if (objects.length !== 1 || !Array.isArray(objects[0]!.components)) throw fail('PLAYER_UPLOAD_SOURCE_MEMBERSHIP');
  const components = (objects[0]!.components as unknown[]).filter(c => object(c) && c.id === target.componentId) as Record<string, unknown>[];
  if (components.length !== 1 || components[0]!.type !== 'render:sprite2d' || !object(components[0]!.data) ||
      (target.field !== null && !Object.hasOwn(components[0]!.data, target.field))) throw fail('PLAYER_UPLOAD_SOURCE_MEMBERSHIP');
}
/** One explicit bounded read. Source address is an input claim, never native-event authentication. */
async function readSource(root: string, input: unknown, assertCurrent: () => void) {
  const target = parseUploadSourceTarget(input);
  assertCurrent();
  const canonical = await realpath(root); assertCurrent();
  let file = canonical;
  for (const segment of target.source.path.split('/')) {
    file = join(file, segment);
    const stat = await lstat(file); assertCurrent();
    if (stat.isSymbolicLink() || !inside(canonical, await realpath(file))) throw fail('PLAYER_UPLOAD_SOURCE_PATH');
    assertCurrent();
  }
  const before = await lstat(file); assertCurrent();
  if (!before.isFile() || before.isSymbolicLink()) throw fail('PLAYER_UPLOAD_SOURCE_PATH');
  if (before.size > UPLOAD_SOURCE_BYTES) throw fail('PLAYER_UPLOAD_SOURCE_BUDGET');
  const handle = await open(file, 'r');
  try {
    assertCurrent();
    const matches = (s: typeof before) => s.isFile() && s.dev === before.dev && s.ino === before.ino && s.size === before.size && s.mtimeMs === before.mtimeMs && s.ctimeMs === before.ctimeMs;
    if (!matches(await handle.stat())) throw fail('PLAYER_UPLOAD_SOURCE_STALE');
    assertCurrent();
    const bytes = Buffer.alloc(before.size + 1); let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, Math.min(65536, bytes.length - offset), null); assertCurrent();
      if (!bytesRead) break; offset += bytesRead;
    }
    if (offset !== before.size || !matches(await handle.stat()) || !matches(await lstat(file)) || !inside(canonical, await realpath(file))) throw fail('PLAYER_UPLOAD_SOURCE_STALE');
    assertCurrent();
    const raw = bytes.subarray(0, offset), digest = createHash('sha256').update(raw).digest('hex');
    if (digest !== target.source.sourceSha256) throw fail('PLAYER_UPLOAD_SOURCE_STALE');
    let scene: unknown;
    try { scene = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)); }
    catch { throw fail('PLAYER_UPLOAD_SOURCE_FORMAT'); }
    verifyUploadSourceMembership(scene, target); assertCurrent();
    return { target, sourceSha256: digest };
  } finally { await handle.close(); }
}
export async function verifyPlayerUploadSource(root: string, input: unknown, assertCurrent: () => void) {
  try { return await readSource(root, input, assertCurrent); }
  catch (cause) { if (cause instanceof ProjectError) throw cause; throw fail('PLAYER_UPLOAD_SOURCE_READ'); }
}
