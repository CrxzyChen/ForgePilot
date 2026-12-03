import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';
import { StudioLanguageService } from '../../studio/workspace/studio-language-service.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const contract = 'docs/testing/R16-LANGUAGE-FILE-WALK.json';
const spec = JSON.parse(fs.readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source), spec.sha256);
const Original = (await import(pathToFileURL(spec.source).href)).StudioLanguageService as typeof StudioLanguageService;
const baseline = process.argv.includes('--baseline');
const Service = baseline ? Original : StudioLanguageService;
const out = fs.mkdtempSync(path.resolve('artifacts/engine-functional/r16-language-file-walk/run-'));
const root = path.join(out, 'project');
const put = (name: string, text: string) => {
  const target = path.join(root, name);
  fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, text);
};
put('scenes/main.json', JSON.stringify({ id: 'scene:main', objects: [] }));
put('nested/中文 space/Case.MD', 'needle\r\n😀 needle');
put('nested/中文 space/a.txt', 'needle');
put('other/z.txt', 'needle');
put('ignored.bin', 'needle');
for (const name of ['.git', '.aigame', 'node_modules', 'dist', 'out']) put('nested/' + name + '/hidden.txt', 'needle');
// Excluded names are excluded only when they are directories.
put('nested/out.txt', 'needle');
const service = new Service(root), oracle = new Original(root);
const parity = () => {
  assert.deepEqual(service.search('needle'), oracle.search('needle'));
  assert.deepEqual(service.diagnostics(), oracle.diagnostics());
  assert.deepEqual(service.references(), oracle.references());
};
const files: string[] = [];
await runEngineGate('R16', spec.identity, 'language-file-walk' + (baseline ? '-baseline' : ''), 'FRESH_ENUMERATION_WORK_AND_SEMANTICS_NOT_RSS', [
  { id: 'thirty-queries-original-values-no-root-relative-recomputation', run() {
    const expected = oracle.search('needle');
    assert.equal(expected.length, 5);
    // Node path.relative does not use a receiver; retain its identity for restoration.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const relative = path.relative;
    let calls = 0;
    path.relative = (...args) => { calls++; return relative(...args); };
    syncBuiltinESMExports();
    try { for (let i = 0; i < 30; i++) assert.deepEqual(service.search('needle'), expected); }
    finally { path.relative = relative; syncBuiltinESMExports(); }
    const receipt = path.join(out, 'work.json'); files.push(receipt);
    fs.writeFileSync(receipt, JSON.stringify({ queries: 30, matchesPerQuery: 5, relativeCalls: calls }, null, 2));
    assert.equal(calls, 0);
    return { receipt, queries: 30, matchesPerQuery: 5, relativeCalls: calls };
  } },
  { id: 'nested-case-unicode-filter-size-and-fresh-mutations', run() {
    parity();
    assert.deepEqual(service.search('needle', ['nested/中文 space/Case.MD']), oracle.search('needle', ['nested/中文 space/Case.MD']));
    put('new/deeper/new.txt', 'needle'); parity();
    fs.renameSync(path.join(root, 'new/deeper/new.txt'), path.join(root, 'new/deeper/RENAMED.TXT')); parity();
    fs.unlinkSync(path.join(root, 'new/deeper/RENAMED.TXT')); parity();
    put('size.txt', 'needle' + ' '.repeat(4 * 1024 * 1024 - 6)); parity();
    assert(service.search('needle').some(m => m.path === 'size.txt'));
    fs.appendFileSync(path.join(root, 'size.txt'), ' '); parity();
    assert(!service.search('needle').some(m => m.path === 'size.txt'));
    return { freshMutations: 5, sizeThresholdBytes: 4194304 };
  } },
  { id: 'exact-stat-and-directory-errors-propagate-and-recover', run() {
    for (const operation of ['statSync', 'readdirSync'] as const) {
      const original = fs[operation], failure = Error('FILE_WALK_' + operation);
      // Patch the Node boundary, preserving the same thrown object in both services.
      Object.assign(fs, { [operation]: () => { throw failure; } }); syncBuiltinESMExports();
      try {
        for (const subject of [service, oracle]) {
          assert.throws(() => subject.search('needle'), e => e === failure);
          assert.throws(() => subject.diagnostics(), e => e === failure);
          assert.throws(() => subject.references(), e => e === failure);
        }
      } finally { Object.assign(fs, { [operation]: original }); syncBuiltinESMExports(); }
      parity();
    }
    return { operations: 2, errorAssertions: 12, recovered: true };
  } },
], [process.argv[1]!, contract, spec.source, path.join(path.dirname(spec.source), 'reference-source-hash.ts'),
  'studio/workspace/studio-language-service.ts', 'studio/workspace/reference-source-hash.ts', 'scripts/engine/evidence.ts', 'package-lock.json'],
() => [...files, ...fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => path.join(f.parentPath, f.name))]);
