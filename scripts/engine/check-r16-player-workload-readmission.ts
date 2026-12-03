import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

// Admission equivalence is narrower than requalifying historical measurements.
// The old gates and their stale closure labels are never changed by this check.
const buildPath = process.argv[2]!;
assert(buildPath, 'Pass the current Release Player build receipt');
const current = readJson<any>(buildPath);
assert.equal(current.status, 'PASS');
assert.deepEqual(current.failures, []);
assert.deepEqual(current.skips, []);
assert.deepEqual(current.changedInputs, []);
for (const [path, hash] of Object.entries({ ...current.hashes, ...current.artifactHashes })) assert.equal(hashFile(path), hash, path);
const sources = [
  ['lifecycle100-1', 'artifacts/engine-functional/R16/player-lifecycle-dpi100-ready/run-UTZFmn/result.json'],
  ['lifecycle100-2', 'artifacts/engine-functional/R16/player-lifecycle-dpi100-ready/run-Huzn5E/result.json'],
  ['lifecycle100-3', 'artifacts/engine-functional/R16/player-lifecycle-dpi100-ready/run-PbRtlo/result.json'],
  ['lifecycle200-1', 'artifacts/engine-functional/R16/player-lifecycle-dpi200/run-ZALaeh/result.json'],
  ['lifecycle200-2', 'artifacts/engine-functional/R16/player-lifecycle-dpi200/run-WnBuDP/result.json'],
  ['lifecycle200-3', 'artifacts/engine-functional/R16/player-lifecycle-dpi200/run-bIWeB5/result.json'],
  ['glyph100', 'artifacts/engine-functional/R16/mixed-player-glyph-pressure/run-8tm815/result.json'],
  ['glyph200', 'artifacts/engine-functional/R16/mixed-player-dpi200-glyph-pressure/run-2iU2QU/result.json'],
] as const;
const base = resolve('artifacts/engine-functional/r16-player-workload-readmission');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/release/ai-game-player.exe');
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const prepare = createNativePlayerPackagePreparer({ imageInspectorExecutable: binary, uiFontPath: font });
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const allFiles = (directory: string) => readdirSync(directory, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const setups = sources.map(([name, path]) => {
  const prior = readJson<any>(path);
  assert.equal(prior.status, 'PASS');
  const packages = Object.keys(prior.hashes).filter(p => p.endsWith('.player.json'));
  assert.equal(packages.length, 1);
  const packagePath = packages[0]!;
  assert.equal(hashFile(packagePath), prior.hashes[packagePath]);
  const originalRoot = dirname(packagePath);
  const files = allFiles(originalRoot);
  const bound = new Map<string, string>(Object.entries({ ...prior.hashes, ...prior.artifactHashes }).map(([p, h]) => [resolve(p), h as string]));
  for (const file of files) {
    assert(bound.has(resolve(file)), `Unbound project file: ${file}`);
    assert.equal(hashFile(file), bound.get(resolve(file)), file);
  }
  assert.equal(bound.get(binary), hashFile(binary));
  const payload = readJson<any>(packagePath);
  const native = payload.runtime.native;
  const uiBundles = [native, ...Object.values(native.scene_catalog ?? {}).map((entry: any) => entry.native)].flatMap(n => n.ui ? [n.ui] : []);
  assert(uiBundles.length > 0);
  for (const ui of uiBundles) assert.equal(ui.font.sha256, hashFile(font));
  // Some old lifecycle receipts bind the embedded font through the exact
  // Player binary and payload descriptor, without a separate external-file key.
  if (bound.has(font)) assert.equal(bound.get(font), hashFile(font));
  const directory = join(out, name); mkdirSync(directory);
  const root = join(directory, 'project'); cpSync(originalRoot, root, { recursive: true });
  return { name, path, prior, packagePath, originalRoot, directory, root, files, bound };
});
await runEngineGate('R16', 'r16-player-workload-readmission/1', 'player-workload-readmission',
  'CURRENT_COMPILER_EXACT_PAYLOAD_AND_NATIVE_BINARY_EQUIVALENCE_NOT_MEASUREMENT_REQUALIFICATION',
  setups.map(item => ({
    id: `current-compiler-exact-${item.name}-payload`,
    run() {
      const oldBytes = readFileSync(item.packagePath);
      const old = JSON.parse(oldBytes.toString('utf8'));
      const manifest = readJson<{ scene: string }>(join(item.root, 'scripts/runtime.json'));
      const actual = prepare(item.root, old.project, manifest.scene, old.engineVersion);
      const output = join(item.directory, 'current.player.json');
      // Preserve each original runner's serialization as well as JSON values.
      const newBytes = Buffer.from(JSON.stringify(actual.payload, null, item.name.startsWith('lifecycle') ? 2 : undefined));
      writeFileSync(output, newBytes);
      // The native consumer receives JSON bytes, not JavaScript prototypes.
      assert.deepEqual(JSON.parse(newBytes.toString('utf8')), old);
      assert(newBytes.equals(oldBytes), 'Serialized payload bytes changed');
      for (const file of item.files) assert.equal(hashFile(file), item.bound.get(resolve(file)), file);
      const sceneCatalog = actual.payload.runtime.native.scene_catalog ?? {};
      return { originalGate: item.path, originalPackage: item.packagePath, currentPackage: output,
        packageSha256: hashFile(output), packageBytes: newBytes.length, exactJsonAndBytes: true,
        nativeVersion: actual.payload.runtime.native.version, sceneCatalogEntries: Object.keys(sceneCatalog).length,
        originalProjectFilesUnchanged: item.files.length, nativeBinarySha256: hashFile(binary), fontSha256: hashFile(font),
        fontBinding: item.bound.has(font) ? 'Original external-file hash and embedded native binary' : 'Exact original native binary and all UI payload font descriptors; no original external-file key',
        limits: 'Admission equivalence only. Observer/source-closure drift, original measurement scope and historical failures still need explicit assessment; no actual144DPI or new memory/performance measurement.' };
    },
  })),
  [process.argv[1]!, buildPath, ...Object.keys(current.hashes), ...Object.keys(current.artifactHashes),
    ...Object.keys(deps.metafile!.inputs), binary, font,
    'scripts/engine/check-r16-player-lifecycle-dpi100-ready.ts',
    'scripts/engine/check-r16-player-lifecycle-dpi200.ts',
    'scripts/engine/check-r16-mixed-player-glyph-pressure.ts',
    'scripts/engine/check-r16-mixed-player-dpi200-glyph-pressure.ts',
    ...setups.flatMap(s => [s.path, ...s.files])],
  () => allFiles(out));
