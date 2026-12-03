import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { StringDecoder } from 'node:string_decoder';
import { hashFile, runEngineGate } from './evidence.ts';

const contract = 'docs/testing/R16-REFERENCE-UTF8-FAST-HASH.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.snapshot), spec.sha256);
const baseline = process.argv.includes('--baseline');
const source = baseline ? spec.snapshot : spec.source;
const { referenceSourceFileHash: hash } = await import(pathToFileURL(resolve(source)).href);
const out = mkdtempSync(resolve('artifacts/engine-functional/r16-reference-utf8-fast-hash/check-'));
const file = join(out, 'source.bin');
const oracle = (bytes: Buffer) => createHash('sha256').update(bytes.toString('utf8')).digest('hex');
await runEngineGate('R16', spec.identity, 'reference-utf8-fast-hash' + (baseline ? '-baseline' : ''), baseline ? 'BASELINE' : 'UTF8_NORMALIZATION_AND_ALLOCATION_WORK_NOT_RSS', [
  { id: 'valid-multibyte-split-content-hashes-without-decoded-strings', run() {
    const bytes = Buffer.from('A中文😀é\uFEFF\r\n'.repeat(10000)); writeFileSync(file, bytes);
    // oxlint-disable-next-line typescript/unbound-method -- Called with the decoder receiver below.
    const expected = oracle(bytes), original = StringDecoder.prototype.write;
    let decodedBytes = 0, calls = 0;
    StringDecoder.prototype.write = function (buffer) { decodedBytes += typeof buffer === 'string' ? Buffer.byteLength(buffer) : buffer.byteLength; calls++; return original.call(this, buffer); };
    try { for (const size of [1, 2, 3, 4, 7, 65536]) assert.equal(hash(file, new Uint8Array(size)), expected); }
    finally { StringDecoder.prototype.write = original; }
    const path = join(out, 'work.json'); writeFileSync(path, JSON.stringify({ decodedBytes, calls, fileBytes: bytes.length, scratchSizes: [1, 2, 3, 4, 7, 65536] }));
    assert.equal(decodedBytes, 0, 'Valid UTF8 still constructs decoded strings');
    return { decodedBytes, calls, fileBytes: bytes.length, path };
  } },
  { id: 'all-two-byte-combinations-and-boundary-errors-match-native-decoding', run() {
    const pairs = Buffer.alloc(65536 * 3);
    for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) {
      const i = (a * 256 + b) * 3; pairs[i] = a; pairs[i + 1] = b; pairs[i + 2] = 0;
    }
    const vectors = [Buffer.alloc(0), pairs,
      Buffer.from([0xc0, 0xaf, 0xe0, 0x80, 0xaf, 0xed, 0xa0, 0x80, 0xf4, 0x90, 0x80, 0x80, 0xf5, 0x80, 0x80, 0x80]),
      Buffer.from([0xf0, 0x9f, 0x98]), Buffer.from([0xe2, 0x82]), Buffer.from([0xc2]),
      Buffer.from([0xf0, 0x61, 0x80, 0xe2, 0x61, 0xc2, 0x61, 0xff])];
    let seed = 1608;
    for (let i = 0; i < 100; i++) {
      const bytes = Buffer.alloc(i * 11 + 1);
      for (let n = 0; n < bytes.length; n++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; bytes[n] = seed >>> 24; }
      vectors.push(bytes);
    }
    for (let n = 0; n < 8; n++) {
      vectors.push(Buffer.concat([Buffer.alloc(65530 + n, 0x61), Buffer.from('😀中文é'), Buffer.from([0xff, 0xf0, 0x9f])]));
      vectors.push(Buffer.concat([Buffer.alloc(65530 + n, 0x61), Buffer.from('😀中文é')]));
    }
    let comparisons = 0;
    for (const bytes of vectors) {
      writeFileSync(file, bytes); const expected = oracle(bytes);
      for (const size of [1, 2, 3, 4, 7, 65536]) {
        assert.equal(hash(file, new Uint8Array(size)), expected, `vector=${comparisons / 6},scratch=${size}`); comparisons++;
      }
    }
    return { comparisons, vectors: vectors.length, bytePairs: 65536, randomVectors: 100 };
  } },
], [process.argv[1]!, contract, source, spec.snapshot, 'scripts/engine/evidence.ts', process.execPath],
() => [file, join(out, 'work.json')]);
