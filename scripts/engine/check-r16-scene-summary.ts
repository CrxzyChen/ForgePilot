import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, statSync, utimesSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { SceneAuthoringService } from '../../studio/workspace/scene-authoring-service.ts';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const contract = 'docs/testing/R16-SCENE-SUMMARY.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source), spec.sha256);
const base = resolve('artifacts/engine-functional/r16-scene-summary');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const product = resolve('studio/workspace/scene-authoring-service.ts');
const oraclePath = join(out, 'original.mjs');
await build({ entryPoints: [product], outfile: oraclePath, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent',
  plugins: [{ name: 'frozen-original', setup(b) { b.onLoad({ filter: /scene-authoring-service\.ts$/ }, args => args.path === product ? { contents: readFileSync(spec.source, 'utf8'), loader: 'ts', resolveDir: dirname(product) } : undefined); } }],
});
const Original = (await import(pathToFileURL(oraclePath).href)).SceneAuthoringService as typeof SceneAuthoringService;
const Service = baseline ? Original : SceneAuthoringService;
const fixture = createAudio2PublicFixture(out, 'mixed');
const root = fixture.root, scenePath = fixture.manifest.scene as string, file = join(root, scenePath);
const original = readFileSync(file, 'utf8');
const manifestPath = join(root, 'project.aigame.json'), manifestSource = readFileSync(manifestPath, 'utf8');
const service = new Service(root), oracle = new Original(root);
const files = [oraclePath, ...fixture.files];
const record = (name: string, value: unknown) => { const path = join(out, name + '.json'); writeFileSync(path, JSON.stringify(value, null, 2)); files.push(path); };
function measured<T>(fn: () => T, sources = new Set([original])) {
  const parse = JSON.parse, read = fs.readFileSync;
  let parses = 0, reads = 0;
  JSON.parse = (text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown) => { if (sources.has(text)) parses++; return parse(text, reviver); };
  fs.readFileSync = ((...args: Parameters<typeof fs.readFileSync>) => { if (String(args[0]) === file) reads++; return Reflect.apply(read, fs, args); }) as typeof fs.readFileSync;
  syncBuiltinESMExports();
  try { return { value: fn(), parses, reads }; }
  finally { JSON.parse = parse; fs.readFileSync = read; syncBuiltinESMExports(); }
}
function parity() { const actual = service.listScenes(); assert.deepEqual(actual, oracle.listScenes()); return actual; }
function restore() { writeFileSync(file, original); writeFileSync(manifestPath, manifestSource); }
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R16', spec.identity, 'scene-summary', baseline ? 'BASELINE' : 'CONTENT_VERIFIED_SCENE_SUMMARY_NOT_RSS', [
  { id: 'unchanged-two-hundred-lists-zero-scene-parses-complete-fresh-reads', run() {
    const expected = parity(); assert.equal(expected.length, 1);
    const result = measured(() => Array.from({ length: 200 }, () => service.listScenes()));
    for (const value of result.value) assert.deepEqual(value, expected);
    assert.equal(new Set(result.value.map(v => v[0])).size, 200);
    record('work', { lists: 200, parses: result.parses, reads: result.reads, objects: JSON.parse(original).objects.length });
    assert.equal(result.reads, 200, 'Every list still reads current complete source');
    assert.equal(result.parses, 0, 'Unchanged scene summary must not reparse complete scene');
    return { lists: 200, parses: result.parses, reads: result.reads };
  } },
  { id: 'same-size-restored-mtime-content-and-startup-manifest', run() {
    try {
      const old = statSync(file), value = JSON.parse(original); value.name = [...value.name].reverse().join('');
      const next = JSON.stringify(value, null, 2) + '\n'; assert.equal(Buffer.byteLength(next), old.size);
      assert.notEqual(value.name, JSON.parse(original).name); writeFileSync(file, next); utimesSync(file, old.atime, old.mtime);
      assert.equal(parity()[0]!.name, value.name);
      const manifest = JSON.parse(manifestSource); manifest.entry.scene = 'scenes/other.game.json'; writeFileSync(manifestPath, JSON.stringify(manifest));
      assert.equal(parity()[0]!.startup, false);
    } finally { restore(); }
    assert.equal(parity()[0]!.startup, true);
    return { contentChecked: true, manifestFresh: true };
  } },
  { id: 'delete-rename-add-errors-and-recovery', run() {
    const renamed = join(root, 'scenes/renamed.game.json');
    try {
      renameSync(file, renamed); assert.equal(parity()[0]!.path, 'scenes/renamed.game.json');
      unlinkSync(renamed); assert.deepEqual(parity(), []);
      for (const source of ['{', 'null', '[]', ...['schemaVersion','objects','id','name','space'].map(key => { const v = JSON.parse(original); delete v[key]; return JSON.stringify(v); })]) {
        writeFileSync(file, source); assert.deepEqual(parity(), []);
        assert.throws(() => service.readScene(scenePath));
        restore(); assert.equal(parity().length, 1);
      }
      assert.throws(() => service.readScene('../outside.json'), { code: 'PROJECT_PATH_ESCAPE' });
      assert.throws(() => service.readScene('scenes/missing.json'), { code: 'ENOENT' });
    } finally { if (fs.existsSync(renamed)) unlinkSync(renamed); restore(); }
    return { invalidSources: 8, deletionRenameAddition: true, pathErrors: true };
  } },
  { id: 'caller-isolation-original-nonstring-metadata-and-oversize-fallback', run() {
    const listed = parity(); listed[0]!.name = 'caller'; assert.notEqual(parity()[0]!.name, 'caller');
    const a = service.readScene(scenePath), b = service.readScene(scenePath); a.objects[0]!.name = 'caller'; assert.notEqual(b.objects[0]!.name, 'caller');
    for (const patch of [{ id: { nested: ['id'] }, name: { nested: ['name'] }, space: { nested: ['space'] } }, { name: '大'.repeat(4097) }]) {
      try {
        const value = { ...JSON.parse(original), ...patch }, source = JSON.stringify(value); writeFileSync(file, source);
        parity(); const got = service.listScenes(); (got[0] as unknown as Record<string, unknown>).name = 'caller'; parity();
        const result = measured(() => service.listScenes(), new Set([source])); assert.equal(result.parses, 1);
        if (typeof patch.id === 'object') {
          const item = service.listScenes()[0] as unknown as { id: { nested: string[] } }; item.id.nested.push('caller'); parity();
        }
      } finally { restore(); }
    }
    const sha = hashFile(file), proposal = service.mutate('scene.rename', { scene: scenePath, name: 'Proposed scene' });
    assert.equal(hashFile(file), sha); assert.equal(JSON.parse(proposal.after.find(v => v.path === scenePath)!.content!).name, 'Proposed scene');
    return { freshTrees: true, primitiveAndNestedCallerIsolation: true, oversizeAndNonstringUncached: true, proposalDiskUnchanged: true };
  } },
  { id: 'bounded-capacity-no-full-scene-retention-and-project-isolation', run() {
    const paths: string[] = [], sources = new Set<string>();
    try {
      for (let i = 0; i < 130; i++) {
        const path = join(root, 'scenes', `extra-${String(i).padStart(3, '0')}.json`);
        const source = JSON.stringify({ ...JSON.parse(original), id: 'scene:' + i, name: 'Scene ' + i });
        sources.add(source); writeFileSync(path, source); paths.push(path);
      }
      assert.equal(parity().length, 131);
      // Every entry must be reparsed with FIFO128 under a repeated131-file traversal.
      const observed = measured(() => service.listScenes(), new Set([...sources, original])); assert.equal(observed.parses, 131);
      const other = new Service(root); const cold = measured(() => other.listScenes(), new Set([...sources, original])); assert.equal(cold.parses, 131);
      const code = readFileSync(product, 'utf8');
      record('capacity-work', { entries: 131, observedParses: observed.parses, freshOwnerParses: cold.parses, sourceSha256: hashFile(product), sourceBytes: code.length });
    } finally { for (const path of paths) unlinkSync(path); }
    parity(); const warm = measured(() => service.listScenes());
    assert.equal(warm.parses, 0, 'After deletion, surviving scene summary is reusable');
    return { overflow: 131, retainedMaximum: 128, ownerIsolation: true, removalRecovery: true };
  } },
], [...Object.keys(deps.metafile.inputs), ...fixture.files, spec.source, contract], () => files);
