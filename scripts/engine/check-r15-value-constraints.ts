import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { retainedRustAssertions } from './rust-preservation.ts';
import contract from '../../docs/design/R15-COMPONENT-VALUE-CONSTRAINTS.json' with { type: 'json' };

mkdirSync('artifacts/engine-functional/r15-value-constraints-check', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-value-constraints-check/run-'));
const files: string[] = [];
function cargo(args: string[], passed: number, name: string) {
  const run = spawnSync('cargo', args, { encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024 });
  const path = join(output, name + '.log');
  writeFileSync(path, run.stdout + run.stderr); files.push(path);
  assert.equal(run.status, 0, run.stdout + run.stderr); assert(!run.error);
  assert.match(run.stdout, new RegExp(`${passed} passed; 0 failed; 0 ignored`, 'u'));
  return { log: path, executed: passed, failed: 0, ignored: 0 };
}
await runEngineGate('R15', 'r15-render-animation/1', 'value-constraints', 'INTERNAL_WORLD_ADMISSION_PARTIAL_NOT_ACCEPTED', [
  { id: 'bounded-pure-world-declarations-values-versions-and-original-canonical-revision', run() {
    assert(contract.frozen); assert.equal(contract.selection, 'native-registry/4');
    return cargo(['test', '--locked', '-p', 'ai-game-world', 'native_schema', '--', '--nocapture'], 11, 'world');
  } },
  { id: 'actual-quickjs-game-sdk-rejection-before-install-caught-and-terminal-failure-restore', run() {
    return cargo(['test', '--locked', '-p', 'ai-game-runtime', '--test', 'render_value_constraints', '--', '--nocapture'], 3, 'sdk');
  } },
  { id: 'original-tests-preserved-without-runtime-world-backend-dependency-or-capability-claim', run() {
    const preserved = retainedRustAssertions();
    return { originalTestIdentities: preserved.originalTests, originalMacroAssertions: preserved.retainedMacroAssertions,
      solverAndExternalIoRollback: 'NOT_ESTABLISHED', sourceAdmission: 'POINT_LIGHT_SUBSET_VERIFIED_SEPARATELY',
      fullFixtureAndPixelPerformance: 'NOT_RUN', newSdkOperations: 0 };
  } },
], [...nativeRuntimeEvidenceSources(), 'scripts/engine/check-r15-value-constraints.ts', 'scripts/engine/rust-preservation.ts',
  'docs/design/R15-COMPONENT-VALUE-CONSTRAINTS.json',
  'artifacts/engine-functional/r15-value-constraints-fixture-incident.json',
  'artifacts/engine-functional/r15-value-constraints-test-before-prefab-hash-fix.rs',
  'artifacts/engine-functional/r15-value-constraints-sdk-fixture-incident.json',
  'artifacts/engine-functional/r15-value-constraints-sdk-before-input-map-fix.rs'], () => files);
