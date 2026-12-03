import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { NativeModuleCompiler, nativeCompilerWork } from '../studio/compiler/native-module-compiler.ts';
import { prepareNativeProject } from '../studio/compiler/native-project-loader.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

const base = resolve('artifacts/r10-native-compiler-cache-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const cache = new NativeModuleCompiler(2);
const a = 'export const a: number = 1;';
const b = 'export const b: number = 2;';
const reference = ts.transpileModule(a, {
  fileName: 'a.ts',
  reportDiagnostics: true,
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    strict: true,
  },
}).outputText;
assert.equal(cache.compile('a.ts', a), reference);
cache.compile('b.ts', b);
assert.equal(cache.compile('a.ts', a), reference);
assert.equal(cache.work.compilations, 2);
assert.equal(cache.work.hits, 1);
cache.compile('c.ts', a); // Filename is part of identity; evicts b.
cache.compile('b.ts', b);
assert.equal(cache.work.compilations, 4);
assert.equal(cache.work.evictions, 2);
const changed = cache.compile('b.ts', 'export const b: number = 3;');
assert(changed.includes('3'));
assert.equal(cache.work.compilations, 5);
for (let i = 0; i < 2; i++)
  assert.throws(() => cache.compile('bad.ts', 'export const broken = ;'), {
    code: 'NATIVE_COMPILE_FAILED',
  });
assert.equal(cache.work.compilations, 7);
assert.equal(cache.work.entries, 2);
const tiny = new NativeModuleCompiler(1, 1);
assert.equal(tiny.compile('a.ts', a), reference);
assert.equal(tiny.work.entries, 0);
assert.equal(tiny.work.chargedBytes, 0);
const probe = new NativeModuleCompiler();
probe.compile('a.ts', a);
const byteBound = new NativeModuleCompiler(128, probe.work.chargedBytes);
byteBound.compile('a.ts', a);
byteBound.compile('b.ts', b);
assert.equal(byteBound.work.entries, 1);
assert.equal(byteBound.work.evictions, 1);
assert(byteBound.work.chargedBytes <= probe.work.chargedBytes);
const copy = cache.work;
copy.entries = 999;
assert.equal(cache.work.entries, 2);
assert.throws(() => new NativeModuleCompiler(129), {
  code: 'NATIVE_COMPILER_CACHE_LIMIT',
});

const project = join(output, 'project');
createNativeAccessFixture(project);
const before = nativeCompilerWork();
const first = prepareNativeProject(project);
const afterFirst = nativeCompilerWork();
assert.equal(afterFirst.compilations - before.compilations, 1);
const expectedCode = first.modules[0]!.code;
first.modules[0]!.code = 'consumer mutation';
const second = prepareNativeProject(project);
assert.equal(second.modules[0]!.code, expectedCode);
assert.equal(second.project_revision, first.project_revision);
assert.equal(nativeCompilerWork().compilations, afterFirst.compilations);
const path = join(project, 'scripts/work.ts');
const original = readFileSync(path, 'utf8');
writeFileSync(path, original + '\n// revision change');
const edited = prepareNativeProject(project);
assert.notEqual(edited.project_revision, first.project_revision);
assert.equal(nativeCompilerWork().compilations, afterFirst.compilations + 1);
writeFileSync(path, 'export const broken = ;');
assert.throws(() => prepareNativeProject(project), {
  code: 'NATIVE_COMPILE_FAILED',
});
writeFileSync(path, original);
assert.equal(
  prepareNativeProject(project).project_revision,
  first.project_revision,
);
const files = [
  'studio/compiler/native-module-compiler.ts',
  'studio/compiler/native-project-loader.ts',
  'scripts/check-r10-native-compiler-cache.ts',
  'docs/testing/R10-NATIVE-COMPILER-CACHE-v1.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      output,
      cache: cache.work,
      loader: nativeCompilerWork(),
      hashes: Object.fromEntries(
        files.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(
  'PASS native compiler cache: emission parity, content/file identity, LRU bounds, errors and real loader invalidation',
  output,
);
