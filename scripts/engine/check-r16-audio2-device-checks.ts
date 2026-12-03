import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

const base = resolve('artifacts/engine-functional/r16-audio2-device-checks');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  files: string[] = [];
const changed = [
  'studio/contracts/native-audio-device.ts',
  'studio/electron/renderer/native-audio-device-controller.ts',
  'studio/electron/renderer/native-audio-web-device-v2.ts',
  'studio/electron/renderer/native-audio-output-v2.ts',
  'scripts/engine/check-r16-audio2-device.ts',
  'scripts/engine/check-r16-audio2-web-device.ts',
  'scripts/engine/check-r16-audio2-device-baseline.ts',
  process.argv[1]!,
];
async function command(id: string, args: string[]) {
  const child = spawn(process.execPath, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '',
    stderr = '';
  child.stdout.on('data', (data) => {
    stdout += data;
  });
  child.stderr.on('data', (data) => {
    stderr += data;
  });
  const timer = setTimeout(() => child.kill(), 180000);
  const exit = await new Promise<number | null>((yes, no) => {
    child.once('error', no);
    child.once('exit', yes);
  }).finally(() => clearTimeout(timer));
  const path = join(out, id + '.json');
  writeFileSync(path, JSON.stringify({ args, exit, stdout, stderr }, null, 2));
  files.push(path);
  assert.equal(exit, 0, stdout + stderr);
  return { path, stdout };
}
// This already generated current-SDK fixture preserves the original audio1
// workload. Rebind only the retired fixed directory, never its assertions.
const fixture = resolve(
  'artifacts/engine-functional/r15-original-audio-publication-regression/run-MkQRTt/empty-2d',
);
const fixtureFiles = readdirSync(fixture, {
  recursive: true,
  withFileTypes: true,
})
  .filter((e) => e.isFile())
  .map((e) => join(e.parentPath, e.name));
const original = readFileSync(
  'scripts/check-r10-studio-audio-output.ts',
  'utf8',
);
const retired = 'artifacts/r10-native-audio-project-v1/run-BWam5e/empty-2d';
assert.equal(original.split(retired).length, 2);
const updated = original.replace(retired, fixture.replaceAll('\\', '/'));
assert.equal(updated.replace(fixture.replaceAll('\\', '/'), retired), original);
const bundled = join(out, 'original-assertions.mjs');
const transformed = join(out, 'original-assertions.ts');
writeFileSync(transformed, updated);
files.push(transformed, bundled);
const deps = await build({
  stdin: {
    contents: updated,
    sourcefile: 'original-assertions.ts',
    resolveDir: resolve('scripts'),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outfile: bundled,
  metafile: true,
});
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'audio2-device-checks',
  'TYPE_LINT_GUARD_ORIGINAL_AUDIO1_REGRESSION',
  [
    {
      id: 'full-host-types',
      run: () =>
        command('types', [
          'node_modules/typescript/bin/tsc',
          '--noEmit',
          '--pretty',
          'false',
        ]),
    },
    {
      id: 'targeted-lint',
      run: () =>
        command('lint', ['node_modules/oxlint/bin/oxlint', ...changed]),
    },
    {
      id: 'actual-source-and-cargo-guard',
      run: () => command('guard', ['scripts/check-r10-architecture-guard.ts']),
    },
    {
      id: 'unchanged-original20-audio1-output-assertions',
      async run() {
        const log = await command('original-audio1', [bundled]);
        const info = JSON.parse(log.stdout.trim());
        assert.equal(info.cases.length, 20);
      files.push(join(info.output, 'result.json'));
        return {
          ...log,
          originalCases: info.cases,
          onlyChange: 'current fixture directory',
          fixture,
        };
      },
    },
  ],
  [
    ...changed,
    ...Object.keys(deps.metafile!.inputs).filter(
      (p) => p !== 'scripts/original-assertions.ts',
    ),
    ...fixtureFiles,
    ...nativeRuntimeEvidenceSources(),
    'target/debug/game-runtime.exe',
    'tsconfig.json',
    '.oxlintrc.json',
    'scripts/check-r10-studio-audio-output.ts',
  ],
  () => files,
);
