import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { StudioLanguageService } from '../../studio/workspace/studio-language-service.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const contract = 'docs/testing/R16-REFERENCE-STREAM-HASH.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source), spec.sha256);
const Original = (await import(pathToFileURL(spec.source).href)).StudioLanguageService as typeof StudioLanguageService;
const baseline = process.argv.includes('--baseline');
const base = resolve('artifacts/engine-functional/r16-reference-stream-hash');
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project');
mkdirSync(join(root, 'scenes'), { recursive: true });
const scene = join(root, 'scenes/main.json');
writeFileSync(scene, JSON.stringify({ id: 'scene:a', name: '菜单😀', objects: [], ignoredPadding: '中文😀'.repeat(200000) }));
const service = new (baseline ? Original : StudioLanguageService)(root);
const expected = new Original(root).references();
assert.deepEqual(service.references(), expected);
const observation = join(out, 'work.json');
await runEngineGate('R16', spec.identity, 'reference-stream-hash' + (baseline ? '-baseline' : ''), 'BOUNDED_FRESH_CONTENT_CHECK_NOT_RSS', [
  { id: 'thirty-warm-queries-identical-graph-no-whole-source-reads', run() {
    const readFile = fs.readFileSync, read = fs.readSync;
    let wholeReads = 0, readCalls = 0, bytes = 0, maxBuffer = 0;
    const buffers = new Set<unknown>();
    fs.readFileSync = ((...args: Parameters<typeof fs.readFileSync>) => {
      if (String(args[0]) === scene) wholeReads++;
      return Reflect.apply(readFile, fs, args);
    }) as typeof fs.readFileSync;
    fs.readSync = ((...args: Parameters<typeof fs.readSync>) => {
      const buffer = args[1] as Uint8Array;
      readCalls++; maxBuffer = Math.max(maxBuffer, buffer.byteLength); buffers.add(buffer);
      const n = Reflect.apply(read, fs, args); bytes += n; return n;
    }) as typeof fs.readSync;
    syncBuiltinESMExports();
    try { for (let i = 0; i < 30; i++) assert.deepEqual(service.references(), expected); }
    finally { fs.readFileSync = readFile; fs.readSync = read; syncBuiltinESMExports(); }
    const result = { queries: 30, wholeReads, readCalls, bytes, maxBuffer, distinctBuffers: buffers.size, sourceBytes: fs.statSync(scene).size };
    writeFileSync(observation, JSON.stringify(result, null, 2));
    assert.equal(wholeReads, 0);
    assert.equal(bytes, result.sourceBytes * 30);
    assert.equal(maxBuffer, 65536); assert.equal(buffers.size, 1);
    return result;
  } },
], [process.argv[1]!, contract, spec.source, 'studio/workspace/studio-language-service.ts',
  ...(!baseline ? ['studio/workspace/reference-source-hash.ts'] : []), 'scripts/engine/evidence.ts', 'package-lock.json'], () => [scene, observation]);
