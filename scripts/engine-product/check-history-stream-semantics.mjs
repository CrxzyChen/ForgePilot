import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { serializeHistoryJson } from '../../studio/workspace/history/serialize-history.ts';
import { writeAtomicJsonParts } from '../../studio/workspace/transactions/atomic-json-parts.ts';
import { runEngineGate } from '../engine/evidence.ts';

const out = fs.mkdtempSync(resolve('artifacts/engine-product/N08/history-stream-semantics-'));
const scratch = Buffer.allocUnsafe(65536), digest = b => createHash('sha256').update(b).digest('hex');
const fixtures = [
  { schemaVersion: '1.0.0', cursor: 0, entries: [] },
  { extension: { '10': 'ten', '2': 'two', z: '未知🙂' }, entries: [{ x: null, omit: undefined, a: [undefined, null, NaN, Infinity, -0] }], cursor: 1, schemaVersion: '1.0.0' },
  { entries: [undefined, null, null, false, 12, 'a\n"\\\t\u0000', { toJSON(key) { return { key, text: '中文🙂' }; } }], cursor: 7, schemaVersion: '1.0.0', omitted: undefined },
  { schemaVersion: '1.0.0', cursor: 2, entries: [{ toJSON() { return undefined; } }, { toJSON(key) { return key; } }], unknown: { toJSON(key) { return key; } } },
];
// Real holes must remain distinct from explicit undefined in the input fixture.
Reflect.deleteProperty(fixtures[1].entries[0].a, '1');
Reflect.deleteProperty(fixtures[2].entries, '1');
for (const length of [16382, 16383, 16384, 16385, 32767, 65535]) fixtures.push({ schemaVersion: '1.0.0', cursor: 1,
  entries: [{ id: String(length), content: 'x'.repeat(length)+'🙂中\ud800a\udfff\n', nested: { n: '后'.repeat(length) } }] });
await runEngineGate('N08', 'engine-product-development/1', 'history-stream-semantics', 'REGRESSION', [
  { id: 'exact-json-bytes-extensions-order-tojson-and-unicode-boundaries', run() {
    for (const [index, value] of fixtures.entries()) {
      const expected = JSON.stringify(value, null, 2)+'\n', parts = [...serializeHistoryJson(value)];
      assert.equal(parts.join(''), expected, String(index));
      const path = join(out, index+'.json'), hash = writeAtomicJsonParts(path, parts, scratch);
      assert.deepEqual(fs.readFileSync(path), Buffer.from(expected)); assert.equal(hash, digest(Buffer.from(expected)));
      assert.deepEqual(JSON.parse(fs.readFileSync(path, 'utf8')), JSON.parse(expected));
    }
    return { fixtures: fixtures.length, exactBytes: true, maximumScratchBytes: scratch.length };
  } },
  { id: 'partial-native-writes-complete-before-digest-and-rename', run() {
    const path = join(out, 'partial.json'), original = fs.writeSync; let writes = 0;
    fs.writeSync = (fd, buffer, offset, length) => { writes++; return original(fd, buffer, offset, Math.min(length, 7)); }; syncBuiltinESMExports();
    let hash;
    try { hash = writeAtomicJsonParts(path, serializeHistoryJson(fixtures[2]), scratch); }
    finally { fs.writeSync = original; syncBuiltinESMExports(); }
    const expected = Buffer.from(JSON.stringify(fixtures[2], null, 2)+'\n');
    assert.deepEqual(fs.readFileSync(path), expected); assert.equal(hash, digest(expected)); assert(writes > 10);
    return { writes, bytes: expected.length };
  } },
  { id: 'serialization-write-zero-progress-and-rename-failures-preserve-durable-target', run() {
    const path = join(out, 'failure.json'), originalBytes = Buffer.from('{"durable":true}\n');
    const originalWrite = fs.writeSync, originalRename = fs.renameSync, originalClose = fs.closeSync;
    for (const kind of ['bigint', 'cycle', 'write', 'zero', 'rename', 'close']) {
      fs.writeFileSync(path, originalBytes); let closes = 0;
      const value = { schemaVersion: '1.0.0', cursor: 1, entries: [{ content: 'same' }] };
      if (kind === 'bigint') value.entries.push({ bad: 1n });
      if (kind === 'cycle') value.entries.push(value.entries);
      fs.writeSync = (...args) => { if (kind === 'write') throw Error('controlled write'); if (kind === 'zero') return 0; return originalWrite(...args); };
      fs.renameSync = (...args) => { if (kind === 'rename') throw Error('controlled rename'); return originalRename(...args); };
      fs.closeSync = (...args) => { if (kind === 'close' && closes++ === 0) throw Error('controlled close'); return originalClose(...args); };
      syncBuiltinESMExports();
      try { assert.throws(() => writeAtomicJsonParts(path, serializeHistoryJson(value), scratch)); }
      finally { fs.writeSync = originalWrite; fs.renameSync = originalRename; fs.closeSync = originalClose; syncBuiltinESMExports(); }
      assert.deepEqual(fs.readFileSync(path), originalBytes, kind);
      assert.deepEqual(fs.readdirSync(out).filter(n => n.startsWith('failure.json.') && n.endsWith('.tmp')), [], kind);
    }
    return { failureModes: 6, unchangedDurableTarget: true, temporaryFilesRetired: true };
  } },
  { id: 'exclusive-open-collision-never-removes-unowned-file', run() {
    const path = join(out, 'collision.json'), open = fs.openSync; let collision;
    fs.writeFileSync(path, 'durable');
    fs.openSync = function (name, ...args) {
      if (String(name).startsWith(path+'.')) {
        collision = String(name); fs.writeFileSync(collision, 'other-owner');
        const error = Error('controlled exclusive collision'); error.code = 'EEXIST'; throw error;
      }
      return Reflect.apply(open, this, [name, ...args]);
    };
    syncBuiltinESMExports();
    try { assert.throws(() => writeAtomicJsonParts(path, serializeHistoryJson(fixtures[0]), scratch), /controlled exclusive collision/u); }
    finally { fs.openSync = open; syncBuiltinESMExports(); }
    assert.equal(fs.readFileSync(path, 'utf8'), 'durable');
    assert.equal(fs.readFileSync(collision, 'utf8'), 'other-owner');
    return { durableTargetPreserved: true, unownedCollisionPreserved: true };
  } },
], [process.argv[1], 'studio/workspace/history/serialize-history.ts', 'studio/workspace/transactions/atomic-json-parts.ts',
  'studio/workspace/history/index.ts', 'docs/development/contracts/N08-HISTORY-STREAMED-PERSISTENCE.md'], () => fs.readdirSync(out).map(n => join(out, n)));
