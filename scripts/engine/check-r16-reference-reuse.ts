import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { StudioLanguageService } from '../../studio/workspace/studio-language-service.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const contract = 'docs/testing/R16-REFERENCE-REUSE.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source), spec.sha256);
const base = resolve('artifacts/engine-functional/r16-reference-reuse');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const oraclePath = join(out, 'original.mjs');
await build({ entryPoints: [spec.source], outfile: oraclePath, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent' });
const Original = (await import(pathToFileURL(oraclePath).href)).StudioLanguageService as typeof StudioLanguageService;
const Service = baseline ? Original : StudioLanguageService;
const files: string[] = [oraclePath];
const write = (name: string, value: unknown) => {
  const path = join(out, name + '.json'); writeFileSync(path, JSON.stringify(value, null, 2)); files.push(path);
};
const scene = (id = 'scene:a', label = '菜单甲') => JSON.stringify({ id, name: label, objects: Array.from({ length: 200 }, (_, i) => ({
  id: `object:${i}`, name: `${label}${i}`, components: [{ id: `component:${i}`, type: 'core:script', data: { path: 'scripts/main.js' } }],
})) }, null, 2).replaceAll('\n', '\r\n');
function fixture(name: string) {
  const root = join(out, name);
  const sources: Record<string, string> = {
    'scenes/main.json': scene(), 'prefabs/extra.json': JSON.stringify({ id: 'prefab:b', objects: [] }),
    'scripts/main.js': '// 中文😀\r\n// event:a\n',
    'capabilities/components.json': JSON.stringify({ components: [{ type: 'core:script', label: 'Script' }] }),
    'scripts/runtime.json': JSON.stringify({ modules: [{ id: 'module:a', source: 'scripts/main.js' }], systems: [{ id: 'system:a', module: 'module:a', query: ['core:script'] }], events: [{ id: 'event:a', payloadSchema: 'schemas/message.schema' }], commands: [] }),
  };
  for (const [path, value] of Object.entries(sources)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), value); }
  return { root, sources, service: new Service(root) };
}
function parseWork<T>(fn: () => T, sources: Set<string>) {
  const parse = JSON.parse; let calls = 0;
  JSON.parse = (text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown) => {
    if (sources.has(text)) calls++;
    return parse(text, reviver);
  };
  try { return { value: fn(), calls }; } finally { JSON.parse = parse; }
}
function parity(f: ReturnType<typeof fixture>) {
  for (const filter of [{}, { id: 'object:99' }, { path: 'scenes/main.json' }, { id: 'event:a' }, { id: 'missing' }])
    assert.deepEqual(f.service.references(filter), new Original(f.root).references(filter));
}
await runEngineGate('R16', spec.identity, 'reference-reuse', baseline ? 'BASELINE' : 'CONTENT_VERIFIED_REFERENCE_INDEX_REUSE_NOT_RSS', [
  { id: 'thirty-unchanged-queries-zero-source-JSON-parses-original-graph-and-filters', run() {
    const f = fixture('work'); parity(f);
    const expected = new Original(f.root).references();
    const observed = parseWork(() => Array.from({ length: 30 }, () => f.service.references()), new Set(Object.values(f.sources).filter(s => s.startsWith('{'))));
    for (const result of observed.value) assert.deepEqual(result, expected);
    write('parse-work', { queries: 30, sourceParses: observed.calls, symbols: expected.symbols.length, references: expected.references.length });
    assert.equal(observed.calls, 0, 'Unchanged content must reuse source parsing and index construction');
    return { queries: 30, sourceParses: observed.calls, symbols: expected.symbols.length, references: expected.references.length };
  } },
  { id: 'same-size-mtime-content-script-existence-and-schema-coordinates', run() {
    const f = fixture('fresh'); parity(f);
    const path = join(f.root, 'scenes/main.json'), old = statSync(path);
    const next = f.sources['scenes/main.json']!.replaceAll('菜单甲', '菜单乙');
    assert.equal(Buffer.byteLength(next), old.size); writeFileSync(path, next); utimesSync(path, old.atime, old.mtime); parity(f);
    assert(f.service.references().symbols.some(s => s.label === '菜单乙'));
    const script = join(f.root, 'scripts/main.js'), before = statSync(script);
    writeFileSync(script, f.sources['scripts/main.js']!.replace('event:a', 'event:b')); utimesSync(script, before.atime, before.mtime); parity(f);
    assert(!f.service.references().references.some(r => r.relation === 'uses-message'));
    unlinkSync(script); parity(f); writeFileSync(script, f.sources['scripts/main.js']!); parity(f);
    assert(f.service.references().references.some(r => r.relation === 'uses-message'));
    const schema = join(f.root, 'schemas/message.schema'); mkdirSync(dirname(schema), { recursive: true });
    writeFileSync(schema, '\n"schemas/message.schema"'); parity(f);
    assert.equal(f.service.references().symbols.find(s => s.kind === 'schema')!.line, 2);
    unlinkSync(schema); parity(f);
    return { sameSizeMtime: true, nonDiscoveredScriptAndSchemaDependencies: true };
  } },
  { id: 'add-delete-rename-malformed-recovery-and-project-isolation', run() {
    const f = fixture('invalidate'); parity(f);
    const old = join(f.root, 'prefabs/extra.json'), renamed = join(f.root, 'prefabs/renamed.json');
    renameSync(old, renamed); parity(f); unlinkSync(renamed); parity(f);
    writeFileSync(old, '{'); parity(f); writeFileSync(old, f.sources['prefabs/extra.json']!); parity(f);
    for (const path of ['capabilities/components.json', 'scripts/runtime.json']) {
      const absolute = join(f.root, path); writeFileSync(absolute, '{'); parity(f);
      unlinkSync(absolute); parity(f); writeFileSync(absolute, f.sources[path]!); parity(f);
    }
    const other = fixture('other'); writeFileSync(join(other.root, 'scenes/main.json'), scene('scene:c', 'Other')); parity(other); parity(f);
    assert(!f.service.references().symbols.some(s => s.id === 'scene:c'));
    return { discoveryAndRecovery: true, projectIsolation: true };
  } },
  { id: 'caller-results-cannot-mutate-later-full-or-filtered-index', run() {
    const f = fixture('isolation'), first = f.service.references(), second = f.service.references();
    first.symbols[0]!.label = 'poison'; first.references[0]!.to = 'poison'; first.symbols.pop();
    second.symbols[0]!.key = 'poison'; parity(f);
    const filtered = f.service.references({ id: 'object:99' }); filtered.symbols[0]!.path = 'poison'; parity(f);
    return { arraysAndRowsIndependentlyOwned: true };
  } },
  { id: 'inconsistent-reread-read-error-and-legacy-nonfinite-values-never-stale', run() {
    const f = fixture('reread'), script = join(f.root, 'scripts/main.js');
    const initial = '// "scripts/main.js"\n// event:a';
    writeFileSync(script, initial);
    const descriptor = Object.getOwnPropertyDescriptor(fs, 'readFileSync')!;
    const read = fs.readFileSync; let changed = false;
    Object.defineProperty(fs, 'readFileSync', { ...descriptor, value: (...args: Parameters<typeof fs.readFileSync>) => {
      const result = Reflect.apply(read, fs, args);
      if (String(args[0]) === script && !changed) { changed = true; writeFileSync(script, '\n' + initial); }
      return result;
    } });
    syncBuiltinESMExports();
    try { assert.equal(f.service.references().symbols.find(s => s.kind === 'script')!.line, 1); }
    finally { Object.defineProperty(fs, 'readFileSync', descriptor); syncBuiltinESMExports(); }
    assert(changed); parity(f);
    assert.equal(f.service.references().symbols.find(s => s.kind === 'script')!.line, 2);
    unlinkSync(script); mkdirSync(script);
    assert.throws(() => f.service.references()); assert.throws(() => new Original(f.root).references());
    const malformed = fixture('legacy');
    writeFileSync(join(malformed.root, 'scenes/main.json'), '{"id":"scene:a","name":1e999,"objects":[]}');
    parity(malformed); parity(malformed);
    writeFileSync(join(malformed.root, 'scenes/main.json'), '{"id":1e999,"name":1e999,"objects":[]}');
    assert.throws(() => malformed.service.references(), TypeError);
    assert.throws(() => new Original(malformed.root).references(), TypeError);
    return { inconsistentRereadRebuilt: true, readFailurePreserved: true, legacyNonfiniteNotSerialized: true };
  } },
  { id: 'oversized-discovery-and-index-bypass-retention', run() {
    const many = fixture('many');
    for (let i = 0; i < 513; i++) writeFileSync(join(many.root, `scenes/extra-${i}.json`), JSON.stringify({ id: `scene:${i}`, objects: [] }));
    parity(many);
    const counted = new Set([many.sources['scenes/main.json']!]);
    assert(parseWork(() => many.service.references(), counted).calls > 0);
    const dependencies = fixture('dependencies');
    const runtime = JSON.stringify({ modules: Array.from({ length: 513 }, (_, i) => ({ id: `module:${i}`, source: `scripts/missing-${i}.js` })) });
    writeFileSync(join(dependencies.root, 'scripts/runtime.json'), runtime); parity(dependencies);
    assert(parseWork(() => dependencies.service.references(), new Set([runtime])).calls > 0);
    const large = fixture('large');
    const text = JSON.stringify({ id: 'scene:large', objects: Array.from({ length: 1600 }, (_, i) => ({ id: `object:${i}`, name: '大'.repeat(700), components: [] })) });
    assert(Buffer.byteLength(text) < 4 * 1024 * 1024);
    writeFileSync(join(large.root, 'scenes/main.json'), text); parity(large);
    assert(JSON.stringify(large.service.references()).length > 1048576);
    assert(parseWork(() => large.service.references(), new Set([text])).calls > 0);
    return { discoveredPathsOver512Bypass: true, dependenciesOver512Bypass: true, serializedIndexOver1048576Bypass: true };
  } },
], [contract, spec.source, 'scripts/engine/check-r16-reference-reuse.ts', 'studio/workspace/studio-language-service.ts', 'package-lock.json'], () => files);
