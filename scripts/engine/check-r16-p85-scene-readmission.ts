import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

type Receipt = {
  status: string;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
};
const buildPath = process.argv[2];
assert(buildPath, 'Pass current Release Player build receipt');
const current = readJson<Receipt>(buildPath);
assert.equal(current.status, 'PASS');
for (const [path, hash] of Object.entries({
  ...current.hashes,
  ...current.artifactHashes,
}))
  assert.equal(hashFile(path), hash, path);
const sources = [
  [
    '100',
    'artifacts/engine-functional/R16/mixed-player-scene-journey/run-XLVi5y/result.json',
  ],
  [
    '150',
    'artifacts/engine-functional/R16/mixed-player-dpi150-scene-journey/run-nqBVYT/result.json',
  ],
  [
    '200',
    'artifacts/engine-functional/R16/mixed-player-dpi200-scene-journey/run-9OYMUL/result.json',
  ],
] as const;
const binary = resolve('target/release/ai-game-player.exe');
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const base = resolve('artifacts/engine-functional/r16-p85-scene-readmission');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const files = (directory: string) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
const setups = sources.map(([dpi, path]) => {
  const prior = readJson<Receipt>(path);
  assert.equal(prior.status, 'PASS');
  assert.deepEqual(prior.failures, []);
  assert.deepEqual(prior.skips, []);
  assert.deepEqual(prior.changedInputs, []);
  const bound = new Map(
    Object.entries({ ...prior.hashes, ...prior.artifactHashes }).map(
      ([p, h]) => [resolve(p), h],
    ),
  );
  const packages = Object.keys(prior.hashes).filter((p) =>
    p.endsWith('scene.player.json'),
  );
  assert.equal(packages.length, 1);
  const packagePath = packages[0]!;
  const originalFiles = files(dirname(packagePath));
  for (const file of originalFiles)
    assert.equal(hashFile(file), bound.get(resolve(file)), file);
  assert.equal(bound.get(binary), hashFile(binary));
  assert.equal(bound.get(font), hashFile(font));
  const directory = join(out, dpi);
  const root = join(directory, 'project');
  mkdirSync(directory);
  cpSync(dirname(packagePath), root, { recursive: true });
  return { dpi, path, packagePath, originalFiles, bound, directory, root };
});
const deps = await build({
  entryPoints: [process.argv[1]!],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'silent',
});
const prepare = createNativePlayerPackagePreparer({
  imageInspectorExecutable: binary,
  uiFontPath: font,
});
await runEngineGate(
  'R16',
  'r16-p85-scene-readmission/1',
  'p85-scene-readmission',
  'CURRENT_COMPILER_EXACT_SCENE_INPUTS_NOT_WINDOW_REQUALIFICATION',
  setups.map((item) => ({
    id: `current-compiler-exact-scene-${item.dpi}-package`,
    run() {
      const original = readJson<{
        project: { id: string; name: string; version: string };
        engineVersion: string;
      }>(item.packagePath);
      const manifest = readJson<{ scene: string }>(
        join(item.root, 'scripts/runtime.json'),
      );
      const compiled = prepare(
        item.root,
        original.project,
        manifest.scene,
        original.engineVersion,
      );
      const bytes = Buffer.from(JSON.stringify(compiled.payload, null, 2));
      const generated = join(item.directory, 'current.player.json');
      writeFileSync(generated, bytes);
      assert.deepEqual(JSON.parse(bytes.toString('utf8')), original);
      assert(
        bytes.equals(readFileSync(item.packagePath)),
        'PACKAGE_BYTES_CHANGED',
      );
      for (const file of item.originalFiles)
        assert.equal(hashFile(file), item.bound.get(resolve(file)), file);
      return {
        originalGate: item.path,
        originalPackage: item.packagePath,
        currentPackage: generated,
        exactJsonAndBytes: true,
        nativeBinarySha256: hashFile(binary),
        packageSha256: hashFile(generated),
        scope:
          'Exact native inputs only; historical observer/environment/timing and failed cases remain separate.',
      };
    },
  })),
  [
    process.argv[1]!,
    buildPath,
    ...Object.keys(current.hashes),
    ...Object.keys(current.artifactHashes),
    ...Object.keys(deps.metafile!.inputs),
    binary,
    font,
    ...setups.flatMap((s) => [s.path, ...s.originalFiles]),
  ],
  () => files(out),
);
