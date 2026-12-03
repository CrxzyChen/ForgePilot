import { createHash } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { parseMeshUploadSourceTarget, type MeshUploadSourceTarget } from '../contracts/native-player-mesh-upload-source.ts';

export const MESH_UPLOAD_COMPONENT_BYTES = 4 * 1024 * 1024;
export const MESH_UPLOAD_RESOURCE_BYTES = 64 * 1024 * 1024;
export const MESH_UPLOAD_SOURCE_CHUNK = 65536;
const fail = (suffix: string) => new ProjectError(`PLAYER_MESH_UPLOAD_SOURCE_${suffix}`, '网格来源已改变、不可读取或无法精确定位。');
const inside = (root: string, file: string) => { const p = relative(root, file); return p !== '..' && !p.startsWith(`..${sep}`) && !isAbsolute(p); };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function verifyMeshUploadSourceMembership(value: unknown, target: Extract<MeshUploadSourceTarget, {kind:'component'}>): void {
  if (!object(value) || value.schemaVersion !== '2.0.0-alpha.1' || value.id !== target.source.sceneId || !Array.isArray(value.objects)) throw fail('MEMBERSHIP');
  const objects = value.objects.filter(o => object(o) && o.id === target.objectId);
  if (objects.length !== 1 || !Array.isArray(objects[0]!.components)) throw fail('MEMBERSHIP');
  const components = (objects[0]!.components as unknown[]).filter(c => object(c) && c.id === target.componentId) as Record<string, unknown>[];
  if (components.length !== 1 || components[0]!.type !== target.componentType || !object(components[0]!.data)) throw fail('MEMBERSHIP');
}
/** Verify a supplied claim only. Resource bytes stay streamed; scene bytes are bounded. */
async function verify(root: string, input: unknown, assertCurrent: () => void, collect?: (size: number) => (chunk: Uint8Array, offset: number) => void) {
  const target = parseMeshUploadSourceTarget(input);
  const component = target.kind === 'component';
  const path = component ? target.source.path : target.resource.path;
  const expected = component ? target.source.sourceSha256 : target.resource.contentSha256;
  const limit = component ? MESH_UPLOAD_COMPONENT_BYTES : MESH_UPLOAD_RESOURCE_BYTES;
  assertCurrent();
  const canonical = await realpath(root); assertCurrent();
  async function checkedPath() {
    let file = canonical;
    for (const part of path.split('/')) {
      file = join(file, part);
      const stat = await lstat(file); assertCurrent();
      if (stat.isSymbolicLink()) throw fail('PATH');
      const resolved = await realpath(file); assertCurrent();
      if (!inside(canonical, resolved)) throw fail('PATH');
    }
    return file;
  }
  const file = await checkedPath(); assertCurrent();
  const before = await lstat(file, { bigint:true }); assertCurrent();
  if (!before.isFile() || before.isSymbolicLink()) throw fail('PATH');
  if (before.size > BigInt(limit)) throw fail('BUDGET');
  const matches = (s: typeof before) => s.isFile() && !s.isSymbolicLink() && s.dev === before.dev && s.ino === before.ino && s.size === before.size && s.mtimeNs === before.mtimeNs && s.ctimeNs === before.ctimeNs;
  const handle = await open(file, 'r');
  try {
    assertCurrent();
    const opened = await handle.stat({ bigint:true }); assertCurrent();
    if (!matches(opened)) throw fail('STALE');
    const size = Number(before.size), digest = createHash('sha256'), chunk = Buffer.alloc(MESH_UPLOAD_SOURCE_CHUNK);
    const copy = collect?.(size);
    const sourceBytes = component ? Buffer.alloc(size) : undefined;
    let bytes = 0;
    while (bytes <= size) {
      const result = await handle.read(chunk, 0, Math.min(chunk.length, size + 1 - bytes), null); assertCurrent();
      if (!result.bytesRead) break;
      bytes += result.bytesRead;
      if (bytes > size) throw fail('STALE');
      const slice = chunk.subarray(0, result.bytesRead);
      digest.update(slice); sourceBytes?.set(slice, bytes - result.bytesRead); copy?.(slice, bytes - result.bytesRead);
    }
    const afterHandle = await handle.stat({ bigint:true }); assertCurrent();
    await checkedPath(); assertCurrent();
    const afterPath = await lstat(file, { bigint:true }); assertCurrent();
    if (bytes !== size || !matches(afterHandle) || !matches(afterPath)) throw fail('STALE');
    const contentSha256 = digest.digest('hex');
    if (contentSha256 !== expected) throw fail('STALE');
    if (target.kind === 'component') {
      let scene: unknown;
      try { scene = JSON.parse(new TextDecoder('utf-8', { fatal:true, ignoreBOM:true }).decode(sourceBytes)); }
      catch { throw fail('FORMAT'); }
      verifyMeshUploadSourceMembership(scene, target); assertCurrent();
      return { target, contentSha256, bytes, assetKind:'scene' as const, scope:'CURRENT_RAW_SOURCE_AND_SEMANTIC_MEMBERSHIP_NOT_CAUSAL_PROOF' as const };
    }
    return { target, contentSha256, bytes, assetKind:target.role === 'mesh' ? 'mesh' as const : 'image' as const, scope:'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF' as const };
  } finally { await handle.close(); }
}
export async function verifyPlayerMeshUploadSource(root: string, input: unknown, assertCurrent: () => void) {
  try { const result = await verify(root, input, assertCurrent); assertCurrent(); return result; }
  catch (cause) { if (cause instanceof ProjectError) throw cause; throw fail('READ'); }
}

/** Explicit binary opening only; streamed verification does not collect a file. */
export async function readPlayerMeshUploadResource(root: string, input: unknown, assertCurrent: () => void) {
  const target = parseMeshUploadSourceTarget(input);
  if (target.kind !== 'resource') throw fail('ARGUMENT');
  let data: Buffer | undefined;
  try {
    const result = await verify(root, target, assertCurrent, size => {
      const buffer = Buffer.alloc(size); data = buffer;
      return (chunk, offset) => buffer.set(chunk, offset);
    });
    assertCurrent();
    if (!data || result.target.kind !== 'resource' || result.assetKind === 'scene') throw fail('READ');
    return { ...result, target: result.target, assetKind: result.assetKind, data };
  } catch (cause) { if (cause instanceof ProjectError) throw cause; throw fail('READ'); }
}
