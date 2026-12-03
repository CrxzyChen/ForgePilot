/** Bind a genuinely exercised ordinary build for the unchanged MCP workload.
 * This is provenance verification, not another UI/editor/performance test. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const candidatePath = resolve(process.argv[2]), proofPath = resolve(process.argv[3]);
const candidate = read(candidatePath), proof = read(proofPath);
assert.equal(candidate.identity, 'engine-studio-memory-candidate/1');
assert.equal(candidate.status, 'PREPARED_NOT_RUN'); assert.equal(proof.status, 'PASS');
assert.equal(proof.scope, 'ALLOCATION_RATE_DIAGNOSTIC_NOT_QUALIFICATION');
for (const key of ['failures', 'skips', 'changedInputs']) assert.deepEqual(proof[key], []);
assert.equal(proof.cases.length, 1); assert.equal(proof.cases[0].status, 'PASS');
const detail = proof.cases[0].details;
assert.equal(detail.cycles, 3); assert.equal(detail.frames, 360); assert.equal(detail.staticPixelPairs, 6);
const methodPath = join(dirname(detail.receipt), 'specialization.json'), method = read(methodPath);
assert.equal(resolve(method.appRoot), resolve(candidate.appRoot));
const bindings = {};
for (const collection of [candidate.sources, candidate.binaries, candidate.fixture, proof.hashes, proof.artifactHashes]) {
  for (const [p, h] of Object.entries(collection)) {
    if (Object.hasOwn(bindings, p)) assert.equal(bindings[p], h, p);
    assert.equal(hashFile(p), h, p); bindings[p] = h;
  }
}
for (const [p, h] of Object.entries(candidate.binaries)) assert.equal(method.binaries[p], h, p);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/control-candidate-binding-')), config = join(out, 'config.json');
await runEngineGate('N08', 'engine-product-development/1', 'studio-control-candidate-binding', 'ORDINARY_ENTRY_PROVENANCE_ONLY', [
  { id: 'actual-ui-audio-lifecycle-build-is-the-selected-control-bundle', run() {
    for (const relative of ['main/main.js', 'engine-mcp/server.js', 'compute-service/host.js', 'changeset-preview-worker/worker.js', 'workspace-lock-worker/worker.js']) {
      const p = join(candidate.appRoot, 'dist/electron', relative); assert.equal(hashFile(p), candidate.binaries[p]);
    }
    writeFileSync(config, JSON.stringify({ identity: 'engine-studio-control-candidate-binding/1', appRoot: candidate.appRoot,
      candidate: candidatePath, ordinaryEntryProof: proofPath, installed: false, activeClientReplaced: false,
      scope: 'Same ordinary build passed three complete UI200/audio32 lifetimes; no new editor capacity or numerical qualification claimed.' }, null, 2));
    return { appRoot: candidate.appRoot, proof: proofPath, config, cycles: 3, frames: 360, staticPixelPairs: 6, newWorkloadRun: false };
  } },
], [process.argv[1], 'docs/development/contracts/N08-NATIVE-CONTROL-MEMORY.md', candidatePath, proofPath, methodPath, ...Object.keys(bindings)], () => [config]);
