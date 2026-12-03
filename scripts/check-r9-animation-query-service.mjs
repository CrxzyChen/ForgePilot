import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const bundled = process.argv.includes('--bundle');
const output = mkdtempSync(
  resolve(`artifacts/r9-animation-query-${bundled ? 'bundle' : 'service'}-`),
);
const bundles = {};
if (bundled) {
  const { build } = await import('vite');
  const { mikktspaceBundlePlugin } =
    await import('./mikktspace-bundle-plugin.mjs');
  for (const [directory, entry, fileName] of [
    ['compute-service', 'studio/workspace/compute-service-host.ts', 'host.js'],
    ['model-worker', 'studio/model/model-build-worker.ts', 'worker.js'],
    [
      'animation-query-worker',
      'studio/animation/animation-query-process.ts',
      'worker.js',
    ],
    [
      'import-preview-worker',
      'studio/model/model-import-preview-worker.ts',
      'worker.js',
    ],
    [
      'workspace-lock-worker',
      'studio/workspace/workspace-write-lock-worker.ts',
      'worker.js',
    ],
    ['check', 'scripts/check-p52-animation-query.ts', 'check.js'],
  ]) {
    await build({
      configFile: false,
      logLevel: 'warn',
      plugins: [mikktspaceBundlePlugin()],
      build: {
        outDir: join(output, directory),
        emptyOutDir: false,
        target: 'node22',
        sourcemap: true,
        lib: {
          entry: resolve(entry),
          formats: ['es'],
          fileName: () => fileName,
        },
        rolldownOptions: {
          external: (id) => id === 'typescript' || id.startsWith('node:'),
        },
      },
    });
    const path = join(output, directory, fileName);
    bundles[path] = createHash('sha256')
      .update(readFileSync(path))
      .digest('hex');
  }
}
const command = [
  'node',
  bundled
    ? join(output, 'check/check.js')
    : 'scripts/check-p52-animation-query.ts',
  'artifacts/p52-bone-lod-scene-rNLNhM/result.json',
];
const run = spawnSync(process.execPath, command.slice(1), {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 120000,
  env: {
    ...process.env,
    AIGAME_COMPUTE_SERVICE_DIRECTORY: join(output, 'private-service'),
  },
});
writeFileSync(join(output, 'check.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
const resultDirectory = run.stdout.trim().split(': ').at(-1);
const evidence = join(resultDirectory, 'result.json');
const assertions = JSON.parse(readFileSync(evidence, 'utf8'));
assert.equal(assertions.passed, true);
assert.equal(assertions.progressCallbackFailureCancels, true);
const paths = [
  'studio/workspace/compute-service.ts',
  'studio/workspace/compute-client.ts',
  'studio/runtime-host/compute-identity.ts',
  'studio/animation/animation-task-input.ts',
  'studio/animation/animation-task-adapter.ts',
  'studio/animation/animation-query-client.ts',
  'studio/animation/animation-query-executor.ts',
  'studio/animation/animation-query-process.ts',
  'studio/animation/animation-query-worker.ts',
  'studio/tasks/coordinator.ts',
  'studio/tasks/client.ts',
  'studio/tasks/transport.ts',
  'scripts/check-p52-animation-query.ts',
  'scripts/check-r9-animation-query-service.mjs',
];
const sources = Object.fromEntries(
  paths.map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      acceptanceId: 'P56-01',
      bundled,
      bundles,
      scope:
        'existing workspace animation query path through shared service; not full four-chain performance acceptance',
      command,
      exitCode: run.status,
      assertions,
      evidence,
      sources,
      environment: { node: process.version, platform: process.platform },
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }, null, 2));
