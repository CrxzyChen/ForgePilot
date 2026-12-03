import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

// Re-admit the exact two recorded composed workloads without opening a window.
// This proves package equivalence; historical measurement applicability is separate.
const buildPath = process.argv[2]!;
assert(buildPath, 'Pass the current Release Player build receipt');
type GateReceipt = {
  status: string;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
};
const current = readJson<GateReceipt>(buildPath);
assert.equal(current.status, 'PASS');
for (const key of ['failures', 'skips', 'changedInputs'] as const) assert.deepEqual(current[key], []);
for (const [path, hash] of Object.entries({ ...current.hashes, ...current.artifactHashes })) assert.equal(hashFile(path), hash, path);
const sources = [
  ['composed100', 'artifacts/engine-functional/R16/player-composed-performance/run-TjREKj/result.json'],
  ['composed200', 'artifacts/engine-functional/R16/player-composed-performance-dpi200/run-6Yap6Y/result.json'],
] as const;
const base = resolve('artifacts/engine-functional/r16-player-composed-readmission');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/release/ai-game-player.exe');
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const prepare = createNativePlayerPackagePreparer({ imageInspectorExecutable: binary, uiFontPath: font });
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm',
  packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const allFiles = (directory: string) => readdirSync(directory, { recursive: true, withFileTypes: true })
  .filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const setups = sources.map(([name, path]) => {
  const prior = readJson<GateReceipt>(path);
  assert.equal(prior.status, 'PASS');
  for (const key of ['failures', 'skips', 'changedInputs'] as const) assert.deepEqual(prior[key], []);
  const bound = new Map<string, string>(Object.entries({ ...prior.hashes, ...prior.artifactHashes })
    .map(([p, h]) => [resolve(p), h as string]));
  const packages = [...bound.keys()].filter(p => p.endsWith('.player.json'));
  assert.equal(packages.length, 1);
  const packagePath = packages[0]!;
  const originalRoot = dirname(packagePath);
  const files = allFiles(originalRoot);
  for (const file of files) {
    assert(bound.has(resolve(file)), `Unbound project file: ${file}`);
    assert.equal(hashFile(file), bound.get(resolve(file)), file);
  }
  assert.equal(bound.get(binary), hashFile(binary));
  assert.equal(bound.get(font), hashFile(font));
  const directory = join(out, name); mkdirSync(directory);
  const root = join(directory, 'project'); cpSync(originalRoot, root, { recursive: true });
  return { name, path, packagePath, directory, root, files, bound };
});
await runEngineGate('R16', 'r16-player-composed-readmission/1', 'player-composed-readmission',
  'EXACT_CURRENT_COMPOSED_PAYLOAD_AND_NATIVE_BINARY_NOT_PERFORMANCE_QUALIFICATION',
  setups.map(item => ({
    id: `current-compiler-exact-${item.name}-payload`,
    run() {
      const oldBytes = readFileSync(item.packagePath);
      const old = JSON.parse(oldBytes.toString('utf8'));
      const manifest = readJson<{ scene: string }>(join(item.root, 'scripts/runtime.json'));
      const actual = prepare(item.root, old.project, manifest.scene, old.engineVersion);
      const newBytes = Buffer.from(JSON.stringify(actual.payload));
      const output = join(item.directory, 'current.player.json'); writeFileSync(output, newBytes);
      assert.deepEqual(JSON.parse(newBytes.toString('utf8')), old);
      assert(newBytes.equals(oldBytes), 'Serialized payload bytes changed');
      for (const file of item.files) assert.equal(hashFile(file), item.bound.get(resolve(file)), file);
      return { originalGate: item.path, originalPackage: item.packagePath, currentPackage: output,
        exactJsonAndBytes: true, packageSha256: hashFile(output), packageBytes: newBytes.length,
        nativeVersion: actual.payload.runtime.native.version, originalProjectFilesUnchanged: item.files.length,
        nativeBinarySha256: hashFile(binary), fontSha256: hashFile(font),
        limits: 'Admission equivalence only; no new window, timing, RSS, hardware or qualification measurement.' };
    },
  })), [process.argv[1]!, buildPath, ...Object.keys(current.hashes), ...Object.keys(current.artifactHashes),
    ...Object.keys(deps.metafile!.inputs), binary, font,
    'scripts/engine/check-r16-player-composed-performance.ts',
    'scripts/engine/check-r16-player-composed-performance-dpi200.ts',
    ...setups.flatMap(s => [s.path, ...s.files])], () => allFiles(out));
