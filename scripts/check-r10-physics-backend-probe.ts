import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const base = resolve('artifacts/r10-physics-backend-probe-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hash = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const files = [
  'docs/testing/R10-PHYSICS-BACKEND-PROBE-v1.json',
  'scripts/check-r10-physics-backend-probe.ts',
  'tools/physics-backend-probe/Cargo.toml',
  'tools/physics-backend-probe/Cargo.lock',
  ...['main', 'two', 'three'].map(
    (name) => `tools/physics-backend-probe/src/${name}.rs`,
  ),
];
const sources = Object.fromEntries(files.map((file) => [file, hash(file)]));
const runs: Array<{ pid: number; result: unknown }> = [];
function run(binary: string, args: string[], name: string) {
  const result = spawnSync(binary, args, {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 240000,
    maxBuffer: 8 * 1024 * 1024,
  });
  writeFileSync(
    join(output, `${name}.txt`),
    `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  );
  assert.equal(result.status, 0, `${name}: ${result.error ?? result.stderr}`);
  return result;
}
try {
  const rustc = run('rustc', ['-vV'], 'toolchain').stdout;
  const compiled = run(
    'cargo',
    [
      'build',
      '--locked',
      '--manifest-path',
      'tools/physics-backend-probe/Cargo.toml',
      '--message-format=json',
    ],
    'build',
  )
    .stdout.split(/\r?\n/u)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const binary = compiled.find(
    (m) =>
      m.reason === 'compiler-artifact' &&
      m.target.name === 'r10-physics-backend-probe' &&
      m.executable,
  )?.executable;
  assert.equal(typeof binary, 'string');
  for (let i = 0; i < 3; i++) {
    const result = run(binary, [], `process-${i}`);
    runs.push({ pid: result.pid, result: JSON.parse(result.stdout) });
  }
  assert.equal(new Set(runs.map((r) => r.pid)).size, 3);
  assert.deepEqual(runs[0].result, runs[1].result);
  assert.deepEqual(runs[0].result, runs[2].result);
  assert.deepEqual(
    Object.fromEntries(files.map((file) => [file, hash(file)])),
    sources,
  );
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        version: 'r10-physics-backend-probe/1',
        status: 'PASS',
        sources,
        binaryHash: hash(binary),
        rustc,
        platform: process.platform,
        arch: process.arch,
        runs,
        qualification: 'BACKEND_EXPERIMENT_ONLY',
        notCovered: [
          'SDK integration',
          'performance qualification',
          'cross-platform determinism',
        ],
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ status: 'PASS', output }));
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      { status: 'FAIL', sources, runs, error: String(error) },
      null,
      2,
    ),
  );
  throw error;
}
