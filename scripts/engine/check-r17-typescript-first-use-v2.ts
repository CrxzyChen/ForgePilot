import assert from 'node:assert/strict';
import Module from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

if (process.argv[2] === '--cold-child') {
  const root = process.argv[3]!;
  const loader = Module as unknown as { _load: (...args: unknown[]) => unknown };
  const original = loader._load;
  let loads = 0;
  loader._load = function (...args: unknown[]) {
    if (args[0] === 'typescript') loads++;
    return Reflect.apply(original, this, args);
  };
  try {
    const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts');
    const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') });
    try {
      assert.equal(loads, 0, 'Import/constructor loaded an unused compiler');
      const result = registry.execute('scene.component.update', { scene: 'scenes/main.game.json', objectId: 'fixture:root', componentId: 'fixture:transform', data: { position: { x: 3, y: 4 } } });
      assert.equal(result.changed, true);
      assert.equal(loads, 0, 'Source-only edit loaded an unused compiler');
      const { StudioLanguageService } = await import('../../studio/workspace/studio-language-service.ts');
      const language = new StudioLanguageService(root);
      language.search('Neutral');
      assert.deepEqual(language.diagnostics('scripts/runtime.json'), []);
      assert.equal(loads, 0, 'Search/valid JSON loaded an unused compiler');
      language.diagnostics('scripts/neutral.ts');
      assert.equal(loads, 1, 'First actual TS diagnostics must load the installed compiler');
      const { getInstalledTypeScript } = await import('../../studio/compiler/installed-typescript.ts');
      const api = getInstalledTypeScript();
      assert.equal(api, getInstalledTypeScript());
      assert.equal(api, Module.createRequire(import.meta.url)('typescript'));
      console.log(JSON.stringify({ unusedLoads: 0, firstActualLoads: 1, sameInstalledModule: true, version: api.version }));
    } finally { registry.dispose(); }
  } finally { loader._load = original; }
} else {
  const preparationPath = 'artifacts/engine-functional/r17-typescript-first-use/prepared-f3Edfl/preparation.json';
  const preparation = readJson<{ changes: Array<{ path: string; beforeSnapshot: string; beforeSha256: string; candidateSha256: string }> }>(preparationPath);
  for (const change of preparation.changes) {
    assert.equal(hashFile(change.beforeSnapshot), change.beforeSha256);
    assert.equal(hashFile(change.path), change.candidateSha256);
  }
  const base = resolve('artifacts/engine-functional/r17-typescript-first-use-check'); mkdirSync(base, { recursive: true });
  const out = mkdtempSync(join(base, 'run-'));
  const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
  const fixture = readJson<{ presets: Array<{ root: string }> }>(fixturePath);
  const coldRoot = join(out, 'cold-project'); cpSync(fixture.presets[0]!.root, coldRoot, { recursive: true });
  const outputFiles: string[] = [];
  const roots = preparation.changes.map(c => c.path);
  const { build } = await import('esbuild');
  const entry = join(out, 'entry.ts');
  writeFileSync(entry, [
    `export { NativeModuleCompiler } from ${JSON.stringify(resolve('studio/compiler/native-module-compiler.ts'))};`,
    `export { gameScriptDependencies } from ${JSON.stringify(resolve('studio/workspace/game-script-dependencies.ts'))};`,
    `export { StudioLanguageService } from ${JSON.stringify(resolve('studio/workspace/studio-language-service.ts'))};`,
    `export { testInstalledSdkContract } from ${JSON.stringify(resolve('studio/capabilities/installed-sdk-contract-test.ts'))};`,
  ].join('\n'));
  type Api = typeof import('../../studio/compiler/native-module-compiler.ts') & typeof import('../../studio/workspace/game-script-dependencies.ts') & typeof import('../../studio/workspace/studio-language-service.ts') & typeof import('../../studio/capabilities/installed-sdk-contract-test.ts');
  const apis: Api[] = [];
  for (const epoch of ['before', 'after']) {
    const destination = join(out, epoch + '.mjs');
    const before = new Map(preparation.changes.map(c => [resolve(c.path), c.beforeSnapshot]));
    await build({ entryPoints: [entry], outfile: destination, bundle: true, format: 'esm', platform: 'node', target: 'node22', packages: 'external', sourcemap: true, plugins: [{ name: 'frozen-before-source', setup(builder) { if (epoch === 'before') builder.onLoad({ filter: /\.ts$/ }, args => { const snapshot = before.get(resolve(args.path)); return snapshot ? { contents: readFileSync(snapshot, 'utf8'), loader: 'ts' } : undefined; }); } }] });
    apis.push(await import(pathToFileURL(destination).href) as Api);
    outputFiles.push(destination, destination + '.map');
  }
  const [before, after] = apis as [Api, Api];
  function outcome(run: () => unknown) {
    try { return { value: run() }; } catch (error) { const e = error as Error & { code?: string; details?: unknown }; return { error: { name: e.name, message: e.message, code: e.code, details: e.details } }; }
  }
  await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-typescript-first-use', 'CURRENT_COMPILER_LANGUAGE_AND_INSTALLED_SDK_SEMANTICS_NOT_FULL_QUALIFICATION', [
    { id: 'actual-cold-registry-source-edit-and-first-parser-load', run() {
      const result = spawnSync(process.execPath, [process.argv[1]!, '--cold-child', coldRoot], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
      const path = join(out, 'cold-child.json'); writeFileSync(path, JSON.stringify({ status: result.status, stdout: result.stdout, stderr: result.stderr, error: result.error?.message }, null, 2)); outputFiles.push(path);
      assert.equal(result.status, 0, result.stderr + result.stdout);
      return JSON.parse(result.stdout.trim());
    } },
    { id: 'exact-emission-errors-content-identity-and-cache-eviction', run() {
      const old = new before.NativeModuleCompiler(2), current = new after.NativeModuleCompiler(2);
      const probes = [['a.ts', 'export const a: number = 1;'], ['b.ts', 'export const b = 2;'], ['a.ts', 'export const a: number = 1;'], ['c.ts', 'export const a: number = 1;'], ['b.ts', 'export const b = 3;'], ['bad.ts', 'export const broken = ;'], ['bad.ts', 'export const broken = ;'], ['a.ts', 'export const a: number = 4;']];
      for (const [path, source] of probes) { assert.deepEqual(outcome(() => current.compile(path!, source!)), outcome(() => old.compile(path!, source!))); assert.deepEqual(current.work, old.work); }
      return { comparisons: probes.length, failures: 2, cache: current.work };
    } },
    { id: 'same-static-import-discovery-and-invalid-module-rejections', run() {
      const registered = new Set(['scripts/main.ts', 'scripts/helper.ts', 'scripts/util/index.ts']);
      const probes = ["require('@aigame/sdk')", "require('./helper')", "require('./util')", "require('./helper');require('./helper')", "require(name)", "require('./absent')", "require('external')", "require('../../../escape')", "require('./helper', 1)", "const ignore='require(unknown)';"];
      for (const code of probes) assert.deepEqual(outcome(() => after.gameScriptDependencies(code, 'scripts/main.ts', registered)), outcome(() => before.gameScriptDependencies(code, 'scripts/main.ts', registered)));
      return { comparisons: probes.length, positiveAndNegative: true };
    } },
    { id: 'same-TS-TSX-JSON-WGSL-diagnostics-search-and-external-edits', run() {
      const root = join(out, 'language'); mkdirSync(root);
      const sources = { 'valid.ts': 'export const 中文: number = 1;\r\n', 'bad.ts': 'const broken = ;\r\n', 'valid.tsx': 'export const a = <div/>;', 'skip.d.ts': 'invalid declaration text', 'valid.json': '{"text":"中文😀"}', 'bad.json': '{"broken": }', 'bad.wgsl': 'fn main() { ]', 'search.txt': '中文😀 target\r\nsecond target' };
      for (const [path, source] of Object.entries(sources)) writeFileSync(join(root, path), source);
      const old = new before.StudioLanguageService(root), current = new after.StudioLanguageService(root);
      for (const path of Object.keys(sources)) assert.deepEqual(current.diagnostics(path), old.diagnostics(path));
      assert(current.diagnostics('bad.ts').length > 0); assert(current.diagnostics('bad.json').length > 0);
      assert.deepEqual(current.search('target'), old.search('target'));
      writeFileSync(join(root, 'bad.ts'), 'export const recovered = 1;');
      assert.deepEqual(current.diagnostics('bad.ts'), old.diagnostics('bad.ts')); assert.equal(current.diagnostics('bad.ts').length, 0);
      return { comparisons: Object.keys(sources).length + 2, externalEditRevalidated: true };
    } },
    { id: 'original-installed-SDK-positive-negative-type-and-selection-cases', async run() {
      const root = join(out, 'sdk'); mkdirSync(root);
      // The real installed contract resolves resources relative to its host module.
      // Execute that actual source host, not the parity bundle's relocated URL.
      const { testInstalledSdkContract } = await import('../../studio/capabilities/installed-sdk-contract-test.ts');
      const result = testInstalledSdkContract(root);
      const path = join(out, 'installed-sdk.json'); writeFileSync(path, JSON.stringify(result, null, 2)); outputFiles.push(path);
      assert.equal(result.status, 'completed', JSON.stringify(result.diagnostics)); assert.equal(result.diagnostics.length, 0);
      assert(result.cases.some(c => c.id === 'typed-positive-and-negative-examples'));
      assert(result.cases.some(c => c.id === 'legacy-is-not-native'));
      return { cases: result.cases.length, status: result.status, typeChecks: result.typeChecks };
    } },
  ], [process.argv[1]!, preparationPath, fixturePath, 'docs/design/R17-TYPESCRIPT-FIRST-USE-CONTRACT-v1.json', ...roots, ...preparation.changes.map(c => c.beforeSnapshot), 'target/debug/kernelctl.exe'], () => outputFiles);
}
