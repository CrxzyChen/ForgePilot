import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { rustInputs } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-sprite-instance-runs', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-sprite-instance-runs/run-'),
  ),
  files: string[] = [];
function runCargo(filter: string, expected: number) {
  const args = [
      'test',
      '--locked',
      '-p',
      'ai-game-player',
      '--bin',
      'ai-game-player',
      filter,
      '--',
      '--include-ignored',
      '--test-threads=1',
      '--nocapture',
    ],
    run = spawnSync('cargo', args, {
      encoding: 'utf8',
      timeout: 180000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    }),
    log = run.stdout + run.stderr,
    path = join(output, filter + '.log');
  writeFileSync(path, log);
  files.push(path);
  assert(!run.error);
  assert.equal(run.status, 0, log);
  const summary = [
    ...log.matchAll(
      /test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored/gu,
    ),
  ];
  assert.equal(summary.length, 1);
  assert.equal(Number(summary[0]![1]), expected);
  assert.equal(Number(summary[0]![2]), 0);
  assert.equal(Number(summary[0]![3]), 0);
  return log;
}
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'sprite-instance-gpu',
  'PRIVATE_SPRITE_INSTANCE_OUTPUT_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'actual64-private-instance-allocation-upload-and-last-reference-release',
      run() {
        const log = runCargo('native_sprite_gpu_tests', 2);
        const paths = [
          ...log.matchAll(/R15_SPRITE_(?:PRIVATE|INSTANCE)_GPU (.+)/gu),
        ].map((m) => m[1]!.trim());
        assert.equal(paths.length, 2);
        const reports = paths.map((root) => {
          const path = join(root, 'result.json');
          files.push(path);
          return { root, result: JSON.parse(readFileSync(path, 'utf8')) };
        });
        for (const { root, result } of reports) {
          assert.equal(result.status, 'PASS');
          if (result.samples)
            for (const sample of result.samples) files.push(sample.capture);
          else
            for (const name of ['cold', 'stable', 'changed', 'rebuilt'])
              files.push(join(root, name + '.png'));
        }
        const result = reports.find((r) => r.result.sprites === 64)!.result;
        assert.equal(result.cold.bufferAllocations, 128);
        assert.deepEqual(result.cold, result.stable);
        assert.equal(result.changed.bufferAllocations, 128);
        assert.equal(
          result.changed.outputUploads - result.stable.outputUploads,
          2,
        );
        assert.equal(result.released.bufferReleases, 128);
        assert.equal(result.rebuilt.bufferAllocations, 128);
        return {
          actualRustGpuCases: 2,
          unchangedInstanceAllocationsAndUploads: 0,
          changedOutputUploads: 2,
          sprites: 64,
          fullFrameBudget: 'NOT_RUN',
          reports,
        };
      },
    },
    {
      id: 'original-multisample-resize-and-mixed-pipelines-case-preserved',
      run() {
        const log = runCargo(
            'multisample_resize_capture_and_mixed_pipelines',
            1,
          ),
          root = log.match(/MSAA resize\/capture evidence: (.+)/u)?.[1]?.trim();
        assert(root);
        for (const name of ['128-128', '257-129', '64-256'])
          files.push(join(root, name + '.png'));
        return {
          actualRustCases: 1,
          originalIdentityAndAssertions: 'PRESERVED',
          resizes: 3,
        };
      },
    },
  ],
  [
    ...rustInputs(),
    'scripts/engine/check-r15-sprite-instance-gpu.ts',
    'docs/design/R15-SPRITE-INSTANCE-CACHE-CONTRACT.json',
  ],
  () => files,
);
