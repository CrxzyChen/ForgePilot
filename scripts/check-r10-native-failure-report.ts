import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const base = resolve('artifacts/r10-native-failure-report-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const prior = JSON.parse(
  readFileSync(
    'artifacts/r10-native-os-input-v1/run-7FyL6O/launch.json',
    'utf8',
  ),
);
const binary = resolve('target/debug/ai-game-player.exe');
const runs = [];
for (let trial = 0; trial < 3; trial++) {
  const result = spawnSync(
    binary,
    ['--package', prior.args[1], '--smoke', '3'],
    {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 30000,
      maxBuffer: 4 * 1024 * 1024,
    },
  );
  writeFileSync(join(output, `trial-${trial}.stderr.txt`), result.stderr ?? '');
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /SDK_SYSTEM_FAILED/);
  assert.match(result.stderr, /scripts\/movement\.ts/);
  assert.match(result.stderr, /fixture:movement/);
  assert.doesNotMatch(result.stderr, /NATIVE_WORKER_UNAVAILABLE/);
  runs.push({ trial, exitCode: result.status, stderr: result.stderr });
}
const files = [
  binary,
  prior.args[1],
  'crates/player/src/main.rs',
  'scripts/check-r10-native-failure-report.ts',
  'docs/testing/R10-NATIVE-FAILURE-REPORT-v1.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      runs,
      hashes: Object.fromEntries(
        files.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ) + '\n',
);
console.log(`PASS first native failure retained: ${output}`);
