import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { WorkspaceHistory } from '../../studio/workspace/history/index.ts';
import { runEngineGate } from '../engine/evidence.ts';

const out = fs.mkdtempSync(resolve('artifacts/engine-product/N08/history-stream-work-'));
const path = join(out, 'project/.aigame/local/workspace-history.json');
fs.mkdirSync(dirname(path), { recursive: true });
const entry = id => ({ id, label: id, createdAt: '2026-10-18T00:00:00Z', before: [{ path: 'data.json', content: '前🙂'.repeat(8192) }], after: [{ path: 'data.json', content: '后🙂'.repeat(8192) }] });
fs.writeFileSync(path, JSON.stringify({ schemaVersion: '1.0.0', cursor: 16, entries: Array.from({ length: 16 }, (_, i) => entry(String(i))) }));
const owner = new WorkspaceHistory(join(out, 'project'));
await runEngineGate('N08', 'engine-product-development/1', 'history-stream-work', process.argv.includes('--baseline') ? 'BASELINE' : 'REGRESSION', [
  { id: 'owned-history-save-never-serializes-or-writes-the-whole-history-at-once', run() {
    const stringify = JSON.stringify, writeFile = fs.writeFileSync, open = fs.openSync, write = fs.writeSync, close = fs.closeSync;
    let wholeHistorySerializations = 0, maximumWriteBytes = 0, writes = 0; const descriptors = new Set();
    JSON.stringify = function (value, ...args) { if (value?.schemaVersion === '1.0.0' && Array.isArray(value.entries)) wholeHistorySerializations++; return Reflect.apply(stringify, this, [value, ...args]); };
    fs.openSync = function (name, ...args) { const fd = Reflect.apply(open, this, [name, ...args]); if (String(name).startsWith(path+'.')) descriptors.add(fd); return fd; };
    fs.writeFileSync = function (name, value, ...args) { if (String(name).startsWith(path+'.')) { writes++; maximumWriteBytes = Math.max(maximumWriteBytes, Buffer.byteLength(value)); } return Reflect.apply(writeFile, this, [name, value, ...args]); };
    fs.writeSync = function (fd, value, ...args) { if (descriptors.has(fd)) { writes++; maximumWriteBytes = Math.max(maximumWriteBytes, typeof value === 'string' ? Buffer.byteLength(value) : (args[1] ?? value.byteLength)); } return Reflect.apply(write, this, [fd, value, ...args]); };
    fs.closeSync = function (fd) { descriptors.delete(fd); return Reflect.apply(close, this, [fd]); };
    syncBuiltinESMExports();
    try { owner.append(entry('new')); owner.reload(); }
    finally { JSON.stringify = stringify; fs.writeFileSync = writeFile; fs.openSync = open; fs.writeSync = write; fs.closeSync = close; syncBuiltinESMExports(); }
    const result = { wholeHistorySerializations, maximumWriteBytes, writes, persistedBytes: fs.statSync(path).size, entries: owner.count };
    fs.writeFileSync(join(out, 'work.json'), JSON.stringify(result, null, 2));
    assert.equal(owner.count, 17); assert(result.persistedBytes > 1024*1024); assert(writes > 0);
    assert.equal(wholeHistorySerializations, 0); assert(maximumWriteBytes <= 65536);
    return result;
  } },
], [process.argv[1], 'studio/workspace/history/index.ts', 'studio/workspace/transactions/persistence.ts',
  'docs/development/contracts/N08-HISTORY-STREAMED-PERSISTENCE.md',
  ...['studio/workspace/history/serialize-history.ts', 'studio/workspace/transactions/atomic-json-parts.ts'].filter(fs.existsSync)], () => [join(out, 'work.json')]);
