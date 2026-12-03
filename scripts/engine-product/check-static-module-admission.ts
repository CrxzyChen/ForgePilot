import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { build } from 'esbuild';
import { NativeModuleCompiler, nativeCompilerWork } from '../../studio/compiler/native-module-compiler.ts';
import { validateNativeModuleImports } from '../../studio/compiler/native-module-imports.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust = verifiedRustRegression();
mkdirSync('artifacts/engine-product/N07', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N07/static-import-'));
const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(out, 'manager'), engineVersion: '0.4.0-preview.1' });
const project = manager.createProject({ parentDirectory: out, directoryName: 'project', name: 'Static Imports', preset: 'empty-2d', initializeGit: false });
const root = project.root, manifestPath = join(root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.modules = [
  { id: 'fixture:main', source: 'scripts/main.ts' }, { id: 'fixture:file', source: 'scripts/helpers.ts' },
  { id: 'fixture:index', source: 'scripts/helpers/index.ts' }, { id: 'fixture:delta', source: 'scripts/delta.ts' },
];
manifest.systems = [{ id: 'fixture:system', module: 'fixture:main', export: 'update', writable: [], object_namespace: null }];
mkdirSync(join(root, 'scripts/helpers'));
for (const [path, source] of Object.entries({
  'scripts/main.ts': "import {defineSystem} from '@aigame/sdk'; import {value} from './helpers'; export const update=defineSystem({onFixedUpdate(ctx){ctx.setState({value});}});",
  'scripts/helpers.ts': 'export const value=7;',
  'scripts/helpers/index.ts': "import {delta} from '../delta';export const value=delta+10;",
  'scripts/delta.ts': 'export const delta=1;',
})) writeFileSync(join(root, path), source);
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
const original = readFileSync(manifestPath);
const graph = await build({ entryPoints: [import.meta.filename], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true });
const sourceFiles = readdirSync(root, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name))
  .filter(p => !p.replaceAll('\\', '/').includes('/.aigame/local/'));
const raw: string[] = [];
function record(name: string, value: unknown) { const p = join(out, name + '.json'); writeFileSync(p, JSON.stringify(value, null, 2)); raw.push(p); return p; }
await runEngineGate('N07', 'engine-static-module-admission/1', 'static-module-admission', 'STATIC_COMPILER_ADMISSION_AND_REAL_GUEST_CONTROLS', [
  { id: 'emitted-static-imports-match-typescript-without-changing-output', run() {
    const compiler = new NativeModuleCompiler();
    const samples = [
      "import {value} from './dep';export {value};", "import * as dep from './dep';export const out=dep;",
      "import dep from './dep';export const out=dep;", "import './dep';", "export * from './dep';",
      "export {value as out} from './dep';", "export * as out from './dep';",
      "import dep = require('./dep');export const out=dep;", "export import dep = require('./dep');",
    ];
    for (const [i, source] of samples.entries()) {
      const file = `sample-${i}.ts`, actual = compiler.compileWithImports(file, source);
      const expected = ts.transpileModule(source, { fileName: file, reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, strict: true } });
      assert.equal(actual.code, expected.outputText); assert.deepEqual(actual.imports, ['./dep']);
      assert(Object.isFrozen(actual) && Object.isFrozen(actual.imports));
      assert.throws(() => { (actual.imports as string[]).push('./mutation'); }, TypeError);
      assert.equal(compiler.compileWithImports(file, source), actual);
    }
    return { forms: samples.length, byteIdenticalEmission: true, immutableMetadata: true, cache: compiler.work };
  } },
  { id: 'erased-imports-and-local-or-dynamic-require-do-not-create-static-dependencies', run() {
    const samples = [
      "import type {Hidden} from './types';export const n=1;", "import {type Hidden} from './types';export const n=1;",
      "import {Hidden} from './types';export const n:Hidden={} as Hidden;", "import {Unused} from './unused';export const n=1;",
      "export type {Hidden} from './types';", "type Hidden=import('./types').Hidden;export const n:Hidden={} as Hidden;",
      "function require(name:string){return name.length;}export const n=require('local-function');",
      "export const load=(name:string)=>require(name);", "export async function load(){return import('./dynamic');}",
      "export const text=\"import {x} from './not-code'\";",
    ];
    const compiler = new NativeModuleCompiler();
    for (const [i, source] of samples.entries()) assert.deepEqual(compiler.compileWithImports(`erase-${i}.ts`, source).imports, []);
    return { forms: samples.length, dynamicExecutionGuard: 'native_execution_import_failures_roll_back_prior_system' };
  } },
  { id: 'metadata-is-in-cache-budget-and-invalid-path-diagnostics-are-bounded', run() {
    const source = "import {v} from './" + 'x'.repeat(1000) + "';export {v};";
    const probe = new NativeModuleCompiler(), emitted = probe.compileWithImports('main.ts', source);
    const formerCodeOnlyCharge = 2 * (64 + emitted.code.length) + 512;
    const bounded = new NativeModuleCompiler(128, formerCodeOnlyCharge);
    assert.equal(bounded.compileWithImports('main.ts', source).code, emitted.code);
    assert.equal(bounded.work.entries, 0); assert.equal(bounded.work.chargedBytes, 0);
    const rejected = ['node:fs', 'https://invalid.example/a', '../../outside', './bad?query', './bad#fragment', './bad\\path', './' + '界'.repeat(1400)];
    for (const specifier of rejected) assert.throws(() => validateNativeModuleImports([{ source: 'scripts/main.ts', imports: [specifier] }]), (error: unknown) => {
      const e = error as { code: string; details: { specifier: string; specifierUtf8Bytes: number } };
      assert.equal(e.code, 'NATIVE_MODULE_IMPORT_UNAVAILABLE'); assert(e.details.specifier.length <= 512);
      assert.equal(e.details.specifierUtf8Bytes, Buffer.byteLength(specifier, 'utf8')); return true;
    });
    return { uncachedOversizeMetadata: true, negatives: rejected.length, cache: bounded.work, formerCodeOnlyCharge, actualCharge: probe.work.chargedBytes };
  } },
  { id: 'ordinary-session-file-before-index-parent-import-and-catalog-invalidation', async run() {
    async function execute(label: string) {
      const session = await NativeProjectSession.open(root, resolve('target/debug/game-runtime.exe'));
      try { const advanced = await session.advance([[], [], []]); assert.equal(advanced.failure, null);
        const checkpoint = await session.checkpoint() as {state: {systems: Record<string, unknown>}};
        record(label, { advanced, checkpoint }); return checkpoint.state.systems['fixture:system']; }
      finally { await session.close(); }
    }
    try {
      assert.deepEqual(await execute('file-first'), { value: 7 });
      const before = nativeCompilerWork();
      writeFileSync(manifestPath, JSON.stringify({ ...manifest, modules: manifest.modules.filter((m: { id: string }) => m.id !== 'fixture:file') }));
      assert.deepEqual(await execute('index-parent'), { value: 11 });
      assert.equal(nativeCompilerWork().compilations, before.compilations, 'catalog revalidation must work with cached emission');
      writeFileSync(manifestPath, JSON.stringify({ ...manifest, modules: manifest.modules.filter((m: { id: string }) => !['fixture:file', 'fixture:index'].includes(m.id)) }));
      assert.throws(() => prepareNativeProjectDefinition(root), { code: 'NATIVE_MODULE_IMPORT_UNAVAILABLE' });
      await assert.rejects(NativeProjectSession.open(root, resolve('target/debug/game-runtime.exe')), { code: 'NATIVE_MODULE_IMPORT_UNAVAILABLE' });
      return { values: [7, 11], inputFilesRemainPresent: true, missingRegisteredSource: 'REJECTED', compiler: nativeCompilerWork() };
    } finally { writeFileSync(manifestPath, original); }
  } },
  { id: 'unchanged-guest-raw-import-rollback-and-source-admission-remain-covered', run() {
    const names = ['native_execution_import_failures_roll_back_prior_system', 'native_execution_rejects_duplicate_and_noncanonical_sources'];
    for (const name of names) { const cases = rust.runs[0].cases.filter((c: { name: string }) => c.name.endsWith('::' + name));
      assert.equal(cases.length, 1); assert.equal(cases[0].status, 'ok'); }
    return { report: rust.report, names, sourceHash: hashFile('crates/engine-script-quickjs/src/module_loader.rs'),
      scope: 'Raw guest lazy resolution and rollback remain distinct from the new cold compiler check.' };
  } },
], [import.meta.filename, 'docs/development/contracts/N07-STATIC-IMPORT-ADMISSION.md', ...Object.keys(graph.metafile!.inputs),
  rust.report, ...Object.keys(rust.hashes), ...Object.keys(rust.binaries), ...sourceFiles], () => raw);
