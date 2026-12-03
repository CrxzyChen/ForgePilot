import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const frozenPath = 'artifacts/engine-product/N07/static-import-before/result.json';
const out = mkdtempSync('artifacts/engine-product/N07/compiler-parity-');
const snapshots = new Map(['native-project-loader.ts', 'native-module-compiler.ts'].map(name =>
  [resolve('studio/compiler', name), resolve('artifacts/engine-product/N07/static-import-before', name)]));
const frozen = read(frozenPath);
for (const [path, snapshot] of snapshots) {
  const item = frozen.inputs[path.replaceAll('\\', '/').replace(process.cwd().replaceAll('\\', '/') + '/', '')];
  assert(item && hashFile(snapshot) === item.sha256, path);
}
// Bundle only the two frozen modules. Every other dependency resolves to the
// current original location, so source-relative resources retain their identity.
const entry = resolve('studio/compiler/native-project-loader.ts'), output = resolve(out, 'before.mjs');
await build({ entryPoints: [entry], outfile: output, bundle: true, platform: 'node', format: 'esm', packages: 'external',
  plugins: [{ name: 'frozen-compiler-only', setup(b) {
    b.onResolve({ filter: /^\./ }, args => {
      const path = resolve(dirname(args.importer), args.path);
      return snapshots.has(path) ? { path } : { path: pathToFileURL(path).href, external: true };
    });
    b.onLoad({ filter: /native-(project-loader|module-compiler)\.ts$/ }, args => ({ contents: readFileSync(snapshots.get(args.path)!, 'utf8'), loader: 'ts' }));
  } }] });
const before = await import(pathToFileURL(output).href) as {prepareNativeProjectDefinition: typeof prepareNativeProjectDefinition};
const fixturePath = 'artifacts/r10-architecture/compiler-before/fixtures.json', fixtures = read(fixturePath) as Array<{preset: string; root: string; baseline: string}>;
const fixtureFiles = fixtures.flatMap(f => readdirSync(f.root, {recursive: true, withFileTypes: true})
  .filter(e => e.isFile()).map(e => join(e.parentPath, e.name)));
const graph = await build({entryPoints: [import.meta.filename], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true});
const values: string[] = [];
await runEngineGate('N07', 'engine-compiler-current-parity/1', 'compiler-current-parity', 'FROZEN_BEFORE_AFTER_PARITY_WITH_HISTORICAL_FAILURE_PRESERVED', [
  {id: 'three-preset-definitions-identical-to-pre-import-fix-snapshot', run() {
    for (const fixture of fixtures) {
      const previous = before.prepareNativeProjectDefinition(fixture.root), current = prepareNativeProjectDefinition(fixture.root);
      assert.deepEqual(current, previous, fixture.preset);
      const old = read(fixture.baseline).definition;
      assert.equal(Object.hasOwn(old, 'sceneSource'), false);
      assert.deepEqual(JSON.parse(JSON.stringify(current)), {...old, sceneSource: {
        format: 'native-scene-source/1', path: current.scenePath,
        sceneId: read(join(fixture.root, current.scenePath)).id,
        sourceSha256: hashFile(join(fixture.root, current.scenePath)),
      }}, 'The historical difference must be exactly the already-present scene source binding.');
      const path = join(out, fixture.preset + '.json'); writeFileSync(path, JSON.stringify({previous, current}, null, 2)); values.push(path);
    }
    return {presets: fixtures.length, beforeAfter: 'IDENTICAL', historicalDifference: 'sceneSource already present in frozen pre-fix compiler',
      preservedFailure: 'artifacts/r10-architecture/P65-03/run-ugMb3R/result.json'};
  }},
], [import.meta.filename, frozenPath, ...snapshots.values(), fixturePath, ...fixtures.map(f => f.baseline), ...fixtureFiles,
  'artifacts/r10-architecture/P65-03/run-ugMb3R/result.json', ...Object.keys(graph.metafile!.inputs)], () => [output, ...values]);
