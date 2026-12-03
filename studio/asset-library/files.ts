import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fstatSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ProjectError } from '../contracts/project.ts';

export const LIBRARY_LIMITS = {
  files: 256,
  bytes: 256 * 1024 * 1024,
  metadata: 2 * 1024 * 1024,
  releases: 4096,
} as const;
export const hash = (bytes: string | Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
export const json = (value: unknown) =>
  Buffer.from(JSON.stringify(value, null, 2) + '\n');
export function fail(message: string, code = 'ASSET_LIBRARY_INVALID'): never {
  throw new ProjectError(code, message);
}
export function digest(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))
    fail('素材摘要无效。');
}
export function semantic(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    value.length > 160 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(value)
  )
    fail('素材语义身份无效。');
}
export function safeRead(
  root: string,
  path: string,
  limit = LIBRARY_LIMITS.metadata,
): Buffer {
  assertModelTransactionPaths(root, [path]);
  const target = join(root, path),
    before = lstatSync(target);
  if (!before.isFile() || before.size > limit)
    fail('文件不存在或超过素材预算：' + path);
  const fd = openSync(target, 'r');
  try {
    assertModelTransactionPaths(root, [path]);
    const opened = fstatSync(fd);
    if (
      opened.ino !== before.ino ||
      opened.dev !== before.dev ||
      opened.size !== before.size
    )
      fail('读取期间文件已变化：' + path);
    const bytes = readFileSync(fd),
      after = fstatSync(fd);
    if (
      bytes.length !== before.size ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs
    )
      fail('读取期间文件已变化：' + path);
    return bytes;
  } finally {
    closeSync(fd);
  }
}
export function optionalRead(
  root: string,
  path: string,
  limit = LIBRARY_LIMITS.metadata,
): Buffer | null {
  assertModelTransactionPaths(root, [path]);
  return existsSync(join(root, path)) ? safeRead(root, path, limit) : null;
}
/** Atomic no-replace publication: readers see a complete object or no object. */
export function putImmutable(root: string, path: string, bytes: Buffer) {
  assertModelTransactionPaths(root, [path]);
  const target = join(realpathSync(root), path);
  mkdirSync(dirname(target), { recursive: true });
  if (existsSync(target)) {
    if (!safeRead(root, path, bytes.length).equals(bytes))
      fail('不可变素材已存在且内容不同：' + path, 'ASSET_LIBRARY_IMMUTABLE');
    return;
  }
  const temporary = target + '.pending-' + randomUUID();
  try {
    writeFileSync(temporary, bytes, { flag: 'wx' });
    assertModelTransactionPaths(root, [path]);
    try {
      linkSync(temporary, target);
    } catch (error) {
      if (
        !existsSync(target) ||
        !safeRead(root, path, bytes.length).equals(bytes)
      )
        throw error;
    }
  } finally {
    rmSync(temporary, { force: true });
  }
}
export function parseJson<T>(bytes: Buffer): T {
  try {
    return JSON.parse(bytes.toString('utf8')) as T;
  } catch {
    return fail('素材元数据不是有效 JSON。');
  }
}
