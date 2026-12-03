import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const root = 'artifacts/r10-native-sdk-access-counters-v1';
mkdirSync(root, { recursive: true });
const output = mkdtempSync(join(root, 'run-'));
const sources = [...new Set([
  ...nativeRuntimeEvidenceSources(),
  'scripts/check-r10-native-sdk-access-counters.ts',
  'docs/testing/R10-NATIVE-SDK-ACCESS-COUNTERS-v1.json',
])].sort();
const fingerprint = () => Object.fromEntries(sources.map(path => [path,
  createHash('sha256').update(readFileSync(path)).digest('hex')]));
const before = fingerprint();
writeFileSync(join(output, 'inputs-before.json'), JSON.stringify(before, null, 2));
const args = ['test', '--locked', '-p', 'ai-game-runtime', '--lib'];
const result = spawnSync('cargo', args, { encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024 });
const log = result.stdout + result.stderr;
writeFileSync(join(output, 'tests.log'), log);
const after = fingerprint();
writeFileSync(join(output, 'inputs-after.json'), JSON.stringify(after, null, 2));
const required = [
  'native_components::access_work::saturation_is_explicit_and_does_not_wrap_other_counters',
  'native_components::access_work_tests::binding_entries_count_rejections_reentrancy_and_survive_rollback',
  'native_execution::tests::native_checkpoint_resume_preserves_events_rng_empty_objects_and_state',
  'native_execution::tests::native_batch_execution_matches_scalar_and_rolls_back_failed_tick',
];
const summary = /test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored;/u.exec(log);
let failure: string | undefined;
try {
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0);
  assert.deepEqual(after, before);
  assert.ok(summary);
  assert.equal(summary[2], '0');
  for (const name of required) assert.ok(log.includes(`test ${name} ... ok`), name);
} catch (error) { failure = String(error); }
const report = {
  revision: 'native-sdk-access-counters/1',
  status: failure ? 'FAIL' : 'PASS',
  command: ['cargo', ...args],
  failure,
  cases: summary ? { passed: Number(summary[1]), failed: Number(summary[2]), ignored: Number(summary[3]) } : null,
  required,
  inputs: before,
  scope: 'Rust library bindings and execution; ignored cases are not accepted. No session wire, Studio/MCP, Release timing or Player qualification.',
};
writeFileSync(join(output, 'result.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ output, status: report.status, cases: report.cases, failure }));
if (failure) process.exitCode = 1;
