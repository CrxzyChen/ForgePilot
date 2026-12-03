import fs from 'node:fs';
import { resolve } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';

/** Forward real I/O, aggregating descriptor chunks as one logical file read. */
export function observePackageReads(paths, record) {
  const targets = new Set(paths.map(p => resolve(p)));
  const original = { readFileSync: fs.readFileSync, openSync: fs.openSync, readSync: fs.readSync, closeSync: fs.closeSync };
  const descriptors = new Map(); let wholeReadDepth = 0;
  fs.readFileSync = function (...args) {
    const path = typeof args[0] === 'string' ? resolve(args[0]) : null;
    wholeReadDepth++;
    try {
      const value = Reflect.apply(original.readFileSync, fs, args);
      if (targets.has(path)) record({ path, bytes: typeof value === 'string' ? Buffer.byteLength(value) : value.byteLength });
      return value;
    } finally { wholeReadDepth--; }
  };
  fs.openSync = function (...args) {
    const fd = Reflect.apply(original.openSync, fs, args);
    const path = typeof args[0] === 'string' ? resolve(args[0]) : null;
    if (!wholeReadDepth && targets.has(path) && args[1] === 'r') descriptors.set(fd, { path, bytes: 0 });
    return fd;
  };
  fs.readSync = function (...args) {
    const count = Reflect.apply(original.readSync, fs, args);
    const row = descriptors.get(args[0]); if (row) row.bytes += count;
    return count;
  };
  fs.closeSync = function (fd) {
    Reflect.apply(original.closeSync, fs, [fd]);
    const row = descriptors.get(fd);
    if (row) { descriptors.delete(fd); record(row); }
  };
  syncBuiltinESMExports();
  return () => { Object.assign(fs, original); syncBuiltinESMExports(); };
}
