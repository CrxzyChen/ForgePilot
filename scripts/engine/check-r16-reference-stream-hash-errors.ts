import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join, resolve } from 'node:path';
import { referenceSourceFileHash } from '../../studio/workspace/reference-source-hash.ts';
import { runEngineGate } from './evidence.ts';

const out = fs.mkdtempSync(resolve('artifacts/engine-functional/r16-reference-stream-hash/edges-'));
const file = join(out, 'source.txt');
const expected = () => createHash('sha256').update(fs.readFileSync(file, 'utf8')).digest('hex');
await runEngineGate('R16', 'r16-reference-stream-hash/1', 'reference-stream-hash-errors', 'DECODE_AND_DESCRIPTOR_PARITY_NOT_RSS', [
  { id: 'empty-malformed-and-split-UTF8-matches-original-decoded-text-hash', run() {
    const vectors = [Buffer.alloc(0), Buffer.from('中文😀\r\n\uFEFFé'),
      Buffer.from(Array.from({ length: 256 }, (_, i) => i)),
      Buffer.from([0xf0, 0x9f, 0x98]), Buffer.from([0xed, 0xa0, 0x80, 0xc0, 0xaf, 0xff, 0xe2, 0x82])];
    let comparisons = 0;
    for (const vector of vectors) {
      fs.writeFileSync(file, vector);
      for (const size of [1, 2, 3, 7, 65536]) {
        assert.equal(referenceSourceFileHash(file, new Uint8Array(size)), expected()); comparisons++;
      }
    }
    for (let offset = 0; offset < 8; offset++) {
      const vector = Buffer.concat([Buffer.alloc(65530 + offset, 0x61), Buffer.from('😀中文'),
        Buffer.from([0xf0, 0x9f, 0xff, 0xe2, 0x82])]);
      fs.writeFileSync(file, vector);
      assert.equal(referenceSourceFileHash(file, new Uint8Array(65536)), expected()); comparisons++;
    }
    return { comparisons, includesMalformedAndIncompleteSequences: true };
  } },
  { id: 'short-reads-consume-all-bytes-and-close-the-owned-descriptor', run() {
    fs.writeFileSync(file, '中文😀\r\n'.repeat(10000));
    const digest = expected(), read = fs.readSync, close = fs.closeSync;
    let bytes = 0, calls = 0; const descriptors = new Set<number>(), closed: number[] = [];
    fs.readSync = ((fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null) => {
      descriptors.add(fd); calls++;
      const count = read(fd, buffer, offset, Math.min(length, 7), position); bytes += count; return count;
    }) as typeof fs.readSync;
    fs.closeSync = fd => { closed.push(fd); close(fd); };
    syncBuiltinESMExports();
    try { assert.equal(referenceSourceFileHash(file, new Uint8Array(65536)), digest); }
    finally { fs.readSync = read; fs.closeSync = close; syncBuiltinESMExports(); }
    assert.equal(bytes, fs.statSync(file).size); assert(calls > 1000);
    assert.deepEqual(closed, [...descriptors]); assert.equal(closed.length, 1);
    return { bytes, calls, ownedDescriptorClosed: true };
  } },
  { id: 'mid-read-failure-propagates-and-closes-without-stale-digest', run() {
    fs.writeFileSync(file, 'a'.repeat(131072));
    const failure = Error('INJECTED_REFERENCE_READ_FAILURE'), read = fs.readSync, close = fs.closeSync;
    let calls = 0, owned: number | undefined; const closed: number[] = [];
    fs.readSync = ((fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null) => {
      owned = fd; if (++calls === 2) throw failure;
      return read(fd, buffer, offset, length, position);
    }) as typeof fs.readSync;
    fs.closeSync = fd => { closed.push(fd); close(fd); };
    syncBuiltinESMExports();
    try { assert.throws(() => referenceSourceFileHash(file, new Uint8Array(65536)), error => error === failure); }
    finally { fs.readSync = read; fs.closeSync = close; syncBuiltinESMExports(); }
    assert.equal(calls, 2); assert.deepEqual(closed, [owned]);
    assert.equal(referenceSourceFileHash(file, new Uint8Array(65536)), expected());
    assert.throws(() => referenceSourceFileHash(file, new Uint8Array()), /REFERENCE_HASH_EMPTY_SCRATCH/u);
    assert.throws(() => referenceSourceFileHash(join(out, 'missing'), new Uint8Array(65536)), { code: 'ENOENT' });
    return { injectedFailurePreserved: true, descriptorClosed: true, recoveryFresh: true };
  } },
], [process.argv[1]!, 'studio/workspace/reference-source-hash.ts', 'studio/workspace/studio-language-service.ts',
  'docs/testing/R16-REFERENCE-STREAM-HASH.json', 'scripts/engine/evidence.ts', 'package-lock.json'], () => []);
