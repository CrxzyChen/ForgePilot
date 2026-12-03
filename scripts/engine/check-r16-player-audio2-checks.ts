import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

const base = resolve('artifacts/engine-functional/r16-player-audio2-checks');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const files: string[] = [];
const changed = [
  process.argv[1]!,
  'scripts/engine/prepare-r16-player-audio2-trace.ts',
  'scripts/engine/check-r16-player-audio2-audit.ts',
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
  writeFileSync(
    path,
    JSON.stringify({ args, exit, stdout, stderr }, null, 2) + '\n',
  );
  files.push(path);
  assert.equal(exit, 0, stdout + stderr);
  return { path, stdout };
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-audio2-checks',
  'TYPE_LINT_ACTUAL_DEPENDENCY_GUARD',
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
  ],
  [
    ...changed,
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/evidence.ts',
    'tsconfig.json',
    '.oxlintrc.json',
  ],
  () => files,
);
