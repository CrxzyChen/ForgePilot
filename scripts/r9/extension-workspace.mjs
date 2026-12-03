import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import electron from 'electron';

export const sha256 = (bytes) =>
  createHash('sha256').update(bytes).digest('hex');
export function inventory(directory, skip = new Set()) {
  const result = {};
  function visit(path) {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const next = join(path, entry.name);
      assert(!entry.isSymbolicLink(), `Unexpected source link: ${next}`);
      if (entry.isDirectory()) visit(next);
      else
        result[relative(directory, next).replaceAll('\\', '/')] = sha256(
          readFileSync(next),
        );
    }
  }
  visit(directory);
  return result;
}

export function extensionWorkspace(prefix) {
  const root = resolve('.');
  const output = mkdtempSync(resolve(`artifacts/${prefix}-`));
  const copy = join(output, 'workspace');
  mkdirSync(copy);
  const original = inventory('studio');
  for (const directory of [
    'studio',
    'scripts',
    'lib',
    'schemas',
    'templates',
    'assets',
    'generated',
  ])
    cpSync(directory, join(copy, directory), { recursive: true });
  for (const file of ['package.json', 'tsconfig.json', 'next-env.d.ts'])
    cpSync(file, join(copy, file));
  symlinkSync(
    join(root, 'node_modules'),
    join(copy, 'node_modules'),
    'junction',
  );
  function run(label, executable, args, options = {}) {
    const started = performance.now();
    const result = spawnSync(executable, args, {
      cwd: copy,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 180_000,
      maxBuffer: 24 * 1024 * 1024,
      ...options,
    });
    writeFileSync(
      join(output, `${label}.log`),
      (result.stdout ?? '') +
        (result.stderr ?? '') +
        String(result.error ?? ''),
    );
    assert.equal(
      result.status,
      0,
      `${label}: ${result.stdout}\n${result.stderr}\n${result.error ?? ''}`,
    );
    console.log(`PASS ${label} (${Math.round(performance.now() - started)}ms)`);
    return result;
  }
  function typecheck() {
    const config = JSON.parse(
      readFileSync(join(copy, 'tsconfig.json'), 'utf8'),
    );
    config.include = ['studio/**/*.ts', 'studio/**/*.tsx'];
    config.compilerOptions.incremental = false;
    writeFileSync(
      join(copy, 'tsconfig.drill.json'),
      JSON.stringify(config, null, 2),
    );
    run('typecheck', process.execPath, [
      join(root, 'node_modules/typescript/bin/tsc'),
      '-p',
      'tsconfig.drill.json',
    ]);
  }
  function runStudio(projectRoot) {
    const appRoot = join(copy, 'artifacts/app');
    mkdirSync(join(appRoot, 'target/debug'), { recursive: true });
    cpSync('templates', join(appRoot, 'templates'), { recursive: true });
    cpSync('package.json', join(appRoot, 'package.json'));
    for (const name of [
      'kernelctl',
      'ai-game-player',
      'game-runtime',
      'studio-compute-guard',
    ])
      cpSync(
        join(root, `target/debug/${name}.exe`),
        join(appRoot, `target/debug/${name}.exe`),
      );
    mkdirSync(join(appRoot, 'bin'));
    cpSync(
      join(root, 'target/debug/kernelctl.exe'),
      join(appRoot, 'bin/kernelctl.exe'),
    );
    run('build', process.execPath, ['scripts/build-electron.mjs'], {
      env: {
        ...process.env,
        AIGAME_STUDIO_BUILD_OUTPUT: join(appRoot, 'dist/electron'),
      },
    });
    const gate = join(output, 'config.json');
    writeFileSync(gate, JSON.stringify({ mode: 'documents', output }));
    run('electron', electron, [join(appRoot, 'dist/electron/main/main.js')], {
      timeout: 90_000,
      env: {
        ...process.env,
        AIGAME_STUDIO_ROOT: appRoot,
        AIGAME_STUDIO_USER_DATA: join(output, 'user-data'),
        AIGAME_STUDIO_R9_GATE_PROJECT: projectRoot,
        AIGAME_STUDIO_R9_GATE_CONFIG: gate,
        AIGAME_COMPUTE_SERVICE_DIRECTORY: join(output, 'service'),
      },
    });
  }
  return { root, output, copy, original, run, typecheck, runStudio };
}
