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
const priorPath =
  'artifacts/engine-functional/R16/mixed-player-input-journey/run-oGM01H/result.json';
const buildPath = process.argv[2];
assert(buildPath, 'Pass the current Release Player build receipt');
const prior = readJson<Receipt>(priorPath);
const current = readJson<Receipt>(buildPath);
for (const receipt of [prior, current]) {
  assert.equal(receipt.status, 'PASS');
  assert.deepEqual(receipt.failures, []);
  assert.deepEqual(receipt.skips, []);
  assert.deepEqual(receipt.changedInputs, []);
}
for (const [path, digest] of Object.entries({
  ...current.hashes,
  ...current.artifactHashes,
}))
  assert.equal(hashFile(path), digest, path);
const binary = resolve('target/release/ai-game-player.exe');
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const bound = new Map(
  Object.entries({ ...prior.hashes, ...prior.artifactHashes }).map(
    ([path, digest]) => [resolve(path), digest],
  ),
);
assert.equal(bound.get(binary), hashFile(binary));
assert.equal(bound.get(font), hashFile(font));
const packages = Object.keys(prior.hashes).filter((p) =>
  p.endsWith('input.player.json'),
);
assert.equal(packages.length, 1);
const packagePath = packages[0]!;
const originalRoot = dirname(packagePath);
const files = (directory: string) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
const originalFiles = files(originalRoot);
for (const path of originalFiles)
  assert.equal(hashFile(path), bound.get(resolve(path)), path);
const base = resolve(
  'artifacts/engine-functional/r16-input-package-readmission',
);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const root = join(out, 'project');
cpSync(originalRoot, root, { recursive: true });
const dependencies = await build({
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
  'r16-input-package-readmission/1',
  'input-package-readmission',
  'CURRENT_COMPILER_EXACT_INPUT_PACKAGE_NOT_WINDOW_REQUALIFICATION',
  [
    {
      id: 'current-compiler-exact-96DPI-input-package',
      run() {
        const original = readJson<{
          project: { id: string; name: string; version: string };
          engineVersion: string;
        }>(packagePath);
        const manifest = readJson<{ scene: string }>(
          join(root, 'scripts/runtime.json'),
        );
        const compiled = prepare(
          root,
          original.project,
          manifest.scene,
          original.engineVersion,
        );
        const bytes = Buffer.from(JSON.stringify(compiled.payload));
        const generated = join(out, 'current.player.json');
        writeFileSync(generated, bytes);
        assert.deepEqual(JSON.parse(bytes.toString('utf8')), original);
        assert(
          bytes.equals(readFileSync(packagePath)),
          'PACKAGE_BYTES_CHANGED',
        );
        for (const path of originalFiles)
          assert.equal(hashFile(path), bound.get(resolve(path)), path);
        return {
          originalGate: priorPath,
          originalPackage: packagePath,
          currentPackage: generated,
          packageSha256: hashFile(generated),
          packageBytes: bytes.length,
          exactJsonAndBytes: true,
          originalProjectFilesUnchanged: originalFiles.length,
          nativeBinarySha256: hashFile(binary),
          fontSha256: hashFile(font),
          limits:
            'Re-admission and immutable native inputs only. Historical complete TS-host closure, observed environment, timing and failures remain separate.',
        };
      },
    },
  ],
  [
    process.argv[1]!,
    priorPath,
    buildPath,
    ...Object.keys(current.hashes),
    ...Object.keys(current.artifactHashes),
    ...Object.keys(dependencies.metafile!.inputs),
    binary,
    font,
    ...originalFiles,
  ],
  () => files(out),
);
