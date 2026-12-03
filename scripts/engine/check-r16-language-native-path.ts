import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';
import { StudioLanguageService } from '../../studio/workspace/studio-language-service.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const contract = 'docs/testing/R16-LANGUAGE-NATIVE-PATH.json';
const spec = JSON.parse(fs.readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.original), spec.originalSha256);
const Original = (await import(pathToFileURL(spec.original).href)).StudioLanguageService as typeof StudioLanguageService;
const baseline = process.argv.includes('--baseline');
assert.equal(hashFile(spec.candidate), spec.candidateSha256);
const Candidate = (await import(pathToFileURL(path.resolve(spec.candidate)).href)).StudioLanguageService as typeof StudioLanguageService;
const Service = baseline ? Original : Candidate;
const out = fs.mkdtempSync(path.resolve('artifacts/engine-functional/r16-language-native-path/check-'));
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
await runEngineGate('R16', spec.identity, 'language-native-path' + (baseline ? '-baseline' : ''), 'NATIVE_PATH_NORMALIZATION_WORK_AND_PARITY_NOT_RSS', [
  { id: 'thirty-fresh-enumerations-no-per-entry-native-join', run() {
    const expected = oracle.search('needle');
    assert.equal(expected.length, 5);
    // Node path.join is static; restore its original identity after counting traversal calls.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const originalJoin = path.join;
    let calls = 0;
    path.join = (...args) => { calls++; return originalJoin(...args); };
    syncBuiltinESMExports();
    try { for (let i = 0; i < 30; i++) assert.deepEqual(service.search('needle', []), []); }
    finally { path.join = originalJoin; syncBuiltinESMExports(); }
    const receipt = path.join(out, 'work.json'); files.push(receipt);
    fs.writeFileSync(receipt, JSON.stringify({ queries: 30, matchesPerQuery: 5, joinCalls: calls }, null, 2));
    assert.equal(calls, 0);
    return { receipt, queries: 30, matchesPerQuery: 5, joinCalls: calls };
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
  { id: 'exact-native-io-paths-and-caller-normalization', run() {
    const capture = (subject: StudioLanguageService) => {
      const rows: Array<{ operation: string; path: string }> = [];
      const saved = { readdirSync: fs.readdirSync, statSync: fs.statSync };
      for (const operation of ['readdirSync', 'statSync'] as const)
        Object.assign(fs, { [operation]: new Proxy(saved[operation], { apply(target, receiver, args) {
          rows.push({ operation, path: String(args[0]) }); return Reflect.apply(target, receiver, args);
        } }) });
      syncBuiltinESMExports();
      try { assert.deepEqual(subject.search('needle', []), []); }
      finally { Object.assign(fs, saved); syncBuiltinESMExports(); }
      return rows;
    };
    const before = capture(oracle), after = capture(service);
    assert.deepEqual(after, before);
    assert.deepEqual(service.diagnostics('nested/../other/z.txt'), oracle.diagnostics('nested/../other/z.txt'));
    const alternate = new Candidate(root + path.sep + '..' + path.sep + 'project' + path.sep);
    assert.deepEqual(alternate.search('needle'), oracle.search('needle'));
    return { nativeIoCalls: before.length, exactPathsAndOrder: true, callerNormalization: true };
  } },
  { id: 'actual-directory-junction-keeps-original-follow-and-error-semantics', run() {
    const target = path.join(out, 'external'); fs.mkdirSync(target); fs.writeFileSync(path.join(target, 'outside.txt'), 'needle');
    fs.symlinkSync(target, path.join(root, 'external.txt'), 'junction');
    const outcome = (subject: StudioLanguageService) => {
      try { return { value: subject.search('needle') }; }
      catch(error) { const e = error as NodeJS.ErrnoException; return { code:e.code, errno:e.errno, path:e.path, syscall:e.syscall }; }
    };
    const before=outcome(oracle),after=outcome(service);assert.deepEqual(after,before);
    return { actualJunction:true, outcome:after };
  } },
], [process.argv[1]!, contract, spec.original, spec.candidate, path.join(path.dirname(spec.original), 'reference-source-hash.ts'),
  'studio/workspace/studio-language-service.ts', 'studio/workspace/reference-source-hash.ts', 'scripts/engine/evidence.ts', 'package-lock.json'],
() => files);
