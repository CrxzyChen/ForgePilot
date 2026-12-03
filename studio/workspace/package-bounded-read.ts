import { closeSync, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { ProjectError } from '../contracts/project.ts';

/** Caller has checked its fixed package path. Own one descriptor and never
 * chase file growth. A one-byte EOF probe bounds both allocation and reads. */
export function readPackageFileBounded(path: string, max: number): Buffer {
  const budget = () => new ProjectError('PACKAGE_FILE_BUDGET', '包验证文件类型或大小不受支持。');
  const changed = () => new ProjectError('PACKAGE_FILE_CHANGED', '包验证文件在读取期间发生变化，请重新读取。');
  const check = (stat: ReturnType<typeof fstatSync>) => {
    if (!stat.isFile() || !Number.isSafeInteger(stat.size) || stat.size < 0 || stat.size > max) throw budget();
  };
  const before = lstatSync(path); check(before);
  const fd = openSync(path, 'r');
  try {
    const admitted = fstatSync(fd); check(admitted);
    if (before.dev !== admitted.dev || before.ino !== admitted.ino || before.size !== admitted.size ||
      before.mtimeMs !== admitted.mtimeMs || before.ctimeMs !== admitted.ctimeMs) throw changed();
    const bytes = Buffer.allocUnsafe(admitted.size + 1);
    let count = 0;
    while (count < bytes.length) {
      const n = readSync(fd, bytes, count, Math.min(65536, bytes.length - count), count);
      if (!n) break;
      count += n;
    }
    const after = fstatSync(fd); check(after);
    if (count > max) throw budget();
    if (count !== admitted.size || after.size !== admitted.size || after.dev !== admitted.dev || after.ino !== admitted.ino ||
      after.mtimeMs !== admitted.mtimeMs || after.ctimeMs !== admitted.ctimeMs) throw changed();
    return bytes.subarray(0, count);
  } finally { closeSync(fd); }
}
