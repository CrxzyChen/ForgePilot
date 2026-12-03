import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { hashFile, runEngineGate } from './evidence.ts';

const contract = 'docs/design/R15-SELECTED-STUDIO-SKIN-KERNEL-CONTRACT.json';
const before = 'artifacts/engine-functional/R15/studio-frame-before/run-3mYmGr/result.json';
const diagnostic = 'artifacts/engine-functional/R15/studio-frame-diagnostic/run-7iBDCU/result.json';
const evidence = JSON.parse(readFileSync(diagnostic, 'utf8'));
const dependencies = buildSync({ entryPoints: ['studio/electron/renderer/EngineViewport.tsx'],
  bundle: true, packages: 'external', platform: 'node', write: false,
  metafile: true, outdir: 'unused-skin-before', logLevel: 'silent' });
const artifacts = Object.keys(evidence.artifactHashes);
await runEngineGate('R15', 'r15-render-animation/1', 'studio-skin-kernel-before', 'BASELINE', [{
  id: 'preserve-actual-full-topology-128-private-gpu-outputs-and-cost-diagnostic',
  run() {
    assert.equal(JSON.parse(readFileSync(contract, 'utf8')).implementationStatusAtFreeze, 'NOT_IMPLEMENTED');
    assert.equal(JSON.parse(readFileSync(before, 'utf8')).status, 'FAIL');
    assert.equal(evidence.status, 'PASS');
    assert.equal(evidence.scope, 'SHORT_FULL_TOPOLOGY_DIAGNOSTIC_NOT600_FRAME_TARGET');
    assert.deepEqual(evidence.changedInputs, []); assert.deepEqual(evidence.skips, []);
    // Check the actual production graph. The diagnostic helper process deadline
    // subsequently changed180s->600s; it is not a production performance input.
    for (const path of Object.keys(dependencies.metafile!.inputs)) {
      assert.equal(hashFile(path), evidence.hashes[path], 'Measured production source changed: ' + path);
    }
    for (const [path, hash] of Object.entries(evidence.artifactHashes)) assert.equal(hashFile(path), hash);
    const details = evidence.cases[0].details;
    assert.equal(details.samples.length, 9);
    assert.equal(details.samples[0].tick, 150); assert.equal(details.samples.at(-1).tick, 158);
    assert.equal(details.samples[0].gpu.allocations, 128);
    assert.equal(details.samples[0].gpu.deformations, 128);
    assert.equal(details.samples[0].gpu.readbacks, 128);
    assert.equal(details.samples.at(-1).gpu.deformations, 1024);
    assert.equal(details.samples.at(-1).gpu.readbacks, 1024);
    assert(details.frameRows.some((row: { handlerMs: number }) => row.handlerMs > 60));
    return { before, diagnostic, actualPrivateOutputs: 128,
      actualReadbacksThroughTick158: 1024, longMeasurement: 'FIRST_ATTEMPT_TIMEOUT_RETRY_IN_PROGRESS',
      scope: 'Frozen cost failure baseline;9 source ticks only; no600-frame or parent qualification' };
  }
}], [contract, before, diagnostic, ...Object.keys(dependencies.metafile!.inputs),
  'scripts/engine/check-r15-studio-skin-kernel-baseline.ts'], () => artifacts);
