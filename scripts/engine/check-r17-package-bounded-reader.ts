import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { readPackageFileBounded } from '../../studio/workspace/package-bounded-read.ts';
import { observePackageReads } from './package-read-observation.mjs';
import { runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r17-package-bounded-reader'); fs.mkdirSync(base, { recursive: true });
const root = fs.mkdtempSync(join(base, 'run-')), path = join(root, 'owned.bin');
function observe(action: (state: { opens: number; closes: number; requests: number[]; returned: number }) => void,
  hooks: { beforeOpen?: () => void; beforeRead?: (fd: number, call: number) => void; short?: number; fstatError?: boolean } = {}) {
  const original = { openSync: fs.openSync, readSync: fs.readSync, closeSync: fs.closeSync, fstatSync: fs.fstatSync };
  const state = { opens: 0, closes: 0, requests: [] as number[], returned: 0 }; let owned = -1, call = 0;
  fs.openSync = ((...args: Parameters<typeof fs.openSync>) => {
    if (args[0] !== path || args[1] !== 'r') return Reflect.apply(original.openSync, fs, args);
    hooks.beforeOpen?.(); owned = Reflect.apply(original.openSync, fs, args); state.opens++; return owned;
  }) as typeof fs.openSync;
  fs.readSync = ((fd: number, buffer: Uint8Array, offset: number, length: number, position: number) => {
    assert.equal(fd, owned); state.requests.push(length); hooks.beforeRead?.(fd, call++);
    const n = original.readSync(fd, buffer, offset, Math.min(length, hooks.short ?? length), position); state.returned += n; return n;
  }) as typeof fs.readSync;
  fs.fstatSync = ((...args: Parameters<typeof fs.fstatSync>) => { if (hooks.fstatError) throw Error('injected fstat failure'); return Reflect.apply(original.fstatSync, fs, args); }) as typeof fs.fstatSync;
  fs.closeSync = ((fd: number) => { original.closeSync(fd); if (fd === owned) state.closes++; }) as typeof fs.closeSync;
  syncBuiltinESMExports();
  try { action(state); assert.equal(state.opens, state.closes); assert(state.requests.every(n => n > 0 && n <= 65536)); }
  finally { Object.assign(fs, original); syncBuiltinESMExports(); }
  return state;
}
const cases = [
  { id: 'stable-exact-boundaries-and-all-domain-limits', run() {
    let variants = 0;
    for (const length of [0, 1, 65535, 65536, 65537, 131073]) {
      const data = Buffer.alloc(length, 0x7a); fs.writeFileSync(path, data);
      for (const max of [length, 1048576, 8 * 1048576, 32 * 1048576, 256 * 1048576]) {
        const state = observe(() => assert.deepEqual(readPackageFileBounded(path, max), data));
        assert.equal(state.returned, length); assert.equal(state.opens, 1); variants++;
      }
    }
    return { variants, maxReadRequest: 65536, capacitiesUnchanged: true, fullDomainCapacityQualification: 'NOT_RUN' };
  } },
  { id: 'short-reads-complete-original-bytes', run() {
    const data = Buffer.alloc(65539, 0x6e); fs.writeFileSync(path, data);
    const state = observe(() => assert.deepEqual(readPackageFileBounded(path, data.length), data), { short: 7 });
    assert.equal(state.returned, data.length); assert(state.requests.length > 9000);
    return { returned: state.returned, calls: state.requests.length, opens: state.opens, closes: state.closes };
  } },
  { id: 'growth-below-budget-is-not-chased', run() {
    fs.writeFileSync(path, '1234567890');
    const state = observe(() => assert.throws(() => readPackageFileBounded(path, 1000), { code: 'PACKAGE_FILE_CHANGED' }),
      { beforeRead(_fd, call) { if (!call) fs.appendFileSync(path, 'x'.repeat(100)); } });
    assert.equal(state.returned, 11); return { returned: state.returned, limit: 1000, sentinelStopsGrowth: true };
  } },
  { id: 'truncate-during-short-read-rejected', run() {
    fs.writeFileSync(path, '1234567890');
    const state = observe(() => assert.throws(() => readPackageFileBounded(path, 10), { code: 'PACKAGE_FILE_CHANGED' }),
      { short: 3, beforeRead(fd, call) { if (call === 1) fs.truncateSync(path, 2); assert(fd >= 0); } });
    assert.equal(state.returned, 3); return { returned: state.returned, closed: state.closes === 1 };
  } },
  { id: 'replacement-before-open-rejected', run() {
    fs.writeFileSync(path, 'original');
    const state = observe(() => assert.throws(() => readPackageFileBounded(path, 100), { code: 'PACKAGE_FILE_CHANGED' }),
      { beforeOpen() { fs.renameSync(path, join(root, 'replaced.bin')); fs.writeFileSync(path, 'replaced'); } });
    assert.equal(state.returned, 0); return { noRead: true, closed: state.closes === 1 };
  } },
  { id: 'observable-metadata-change-rejected', run() {
    fs.writeFileSync(path, 'original');
    const state = observe(() => assert.throws(() => readPackageFileBounded(path, 8), { code: 'PACKAGE_FILE_CHANGED' }),
      { beforeRead(_fd, call) { if (!call) fs.utimesSync(path, new Date('2000-01-01'), new Date('2000-01-01')); } });
    return { closed: state.closes === 1 };
  } },
  { id: 'read-and-stat-errors-close-descriptor', run() {
    fs.writeFileSync(path, 'original');
    for (const mode of ['read', 'stat']) {
      const state = observe(() => assert.throws(() => readPackageFileBounded(path, 8), /injected/),
        mode === 'read' ? { beforeRead() { throw Error('injected read failure'); } } : { fstatError: true });
      assert.equal(state.opens, 1); assert.equal(state.closes, 1);
    }
    return { failureModes: 2, allClosed: true };
  } },
  { id: 'oversize-and-directory-rejected-before-open', run() {
    fs.writeFileSync(path, '123');
    const state = observe(() => {
      assert.throws(() => readPackageFileBounded(path, 2), { code: 'PACKAGE_FILE_BUDGET' });
      assert.throws(() => readPackageFileBounded(root, 100000), { code: 'PACKAGE_FILE_BUDGET' });
    });
    assert.equal(state.opens, 0); return { noOpen: true };
  } },
  { id: 'logical-read-observer-counts-both-apis-once', run() {
    const data = Buffer.alloc(131073, 0x55); fs.writeFileSync(path, data);
    const rows: { path: string; bytes: number }[] = [];
    const stop = observePackageReads([path], (row: { path: string; bytes: number }) => rows.push(row));
    try { assert.deepEqual(fs.readFileSync(path), data); assert.deepEqual(readPackageFileBounded(path, data.length), data); }
    finally { stop(); }
    assert.deepEqual(rows, [{ path, bytes: data.length }, { path, bytes: data.length }]);
    return { logicalReads: rows.length, eachBytes: data.length, internalCallsNotDoubleCounted: true };
  } },
];
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-package-bounded-reader', 'PACKAGE_DESCRIPTOR_BOUNDARIES_AND_FAILURES', cases,
  ['docs/design/R17-PACKAGE-BOUNDED-READ-v1.json', ...Object.keys(deps.metafile!.inputs)]);
