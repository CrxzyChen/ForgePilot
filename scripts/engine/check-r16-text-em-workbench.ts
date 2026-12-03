import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const receipts = process.argv.slice(2);
assert.equal(
  receipts.length,
  2,
  'Pass the current Release Runtime and Player build receipts',
);
const native = [
  'target/release/game-runtime.exe',
  'target/release/ai-game-player.exe',
  'target/debug/ui-runtime-v2.exe',
  'target/debug/kernelctl.exe',
  'target/debug/studio-host-clock.exe',
];
for (const [index, path] of receipts.entries()) {
  const receipt = readJson<{
    status: string;
    changedInputs: unknown[];
    skips: unknown[];
    hashes: Record<string, string>;
    artifactHashes: Record<string, string>;
    cases: { status: string; details: { binary: string } }[];
  }>(path);
  assert.equal(receipt.status, 'PASS');
  assert.deepEqual(receipt.changedInputs, []);
  assert.deepEqual(receipt.skips, []);
  assert(receipt.cases.every((row) => row.status === 'PASS'));
  assert.equal(receipt.cases[0]!.details.binary, native[index]);
  for (const entries of [receipt.hashes, receipt.artifactHashes])
    for (const [source, recorded] of Object.entries(entries))
      assert.equal(hashFile(source), recorded, source);
}
const rust = verifiedRustRegression();
const base = resolve('artifacts/engine-functional/r16-text-em-workbench');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'build-')),
  appRoot = join(out, 'app');
const buildRoot = join(appRoot, 'dist/electron');
mkdirSync(join(appRoot, 'target/debug'), { recursive: true });
for (const path of native)
  copyFileSync(path, join(appRoot, 'target/debug', path.split('/').at(-1)!));
const all = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
const command = join(out, 'build-command.json');
await runEngineGate(
  'R16',
  'r16-text-em-metrics/1',
  'text-em-workbench-build',
  'ISOLATED_CURRENT_STUDIO_BUILD_FOR_TEXT_FIX_NOT_INSTALLATION_OR_QUALIFICATION',
  [
    {
      id: 'current-isolated-Studio-build-and-verified-native-engines',
      run() {
        const env: NodeJS.ProcessEnv = { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: buildRoot };
        delete env.ELECTRON_RUN_AS_NODE;
        const done = spawnSync(
          process.execPath,
          ['scripts/build-electron.mjs'],
          {
            cwd: process.cwd(),
            env,
            windowsHide: true,
            encoding: 'utf8',
            timeout: 240000,
          },
        );
        writeFileSync(
          command,
          JSON.stringify(
            {
              command: ['node', 'scripts/build-electron.mjs'],
              outputRoot: buildRoot,
              exitCode: done.status,
              error: done.error?.message,
              stdout: done.stdout,
              stderr: done.stderr,
            },
            null,
            2,
          ),
        );
        assert.equal(done.status, 0, done.stderr?.slice(-1500));
        for (const path of native)
          assert.equal(
            hashFile(join(appRoot, 'target/debug', path.split('/').at(-1)!)),
            hashFile(path),
          );
        return {
          appRoot,
          buildRoot,
          native,
          runtimeBuild: receipts[0],
          playerBuild: receipts[1],
          qualified: false,
          isolatedDevelopmentBuild: true,
        };
      },
    },
  ],
  [
    process.argv[1]!,
    'scripts/engine/evidence.ts',
    'scripts/build-electron.mjs',
    'scripts/mikktspace-bundle-plugin.mjs',
    'scripts/copy-installed-authoring-fixtures.mjs',
    'package-lock.json',
    'docs/testing/R16-TEXT-EM-METRICS.json',
    'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
    ...receipts,
    rust.report,
    ...Object.keys(rust.binaries),
    ...native,
    ...all('studio'),
    ...all('schemas'),
    ...all('templates'),
  ],
  () => [command, ...all(buildRoot), ...all(join(appRoot, 'target'))],
);
