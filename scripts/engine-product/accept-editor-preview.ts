import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
const [path, guardPath] = process.argv.slice(2); assert(path && guardPath, 'Pass current integration and dependency-guard receipts');
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const hashes: Record<string, string> = {};
const proofs = [path, guardPath].map(p => {
  const r = read(p); assert.equal(r.status, 'PASS'); assert.equal(r.cases.length, 4);
  assert(r.cases.every((c: {status: string}) => c.status === 'PASS'));
  for (const field of ['failures', 'skips', 'changedInputs']) if(field in r) assert.deepEqual(r[field], []);
  for(const [f, h] of Object.entries({...r.hashes, ...r.artifactHashes}) as [string, string][]) {assert.equal(hashFile(f), h, f); hashes[f] = h;}
  hashes[p] = hashFile(p); return r;
});
assert.equal(proofs[0].cases[1].details.negatives, 7);
assert.deepEqual(proofs[0].cases[2].details.values, [13, 23, 13]);
assert.equal(proofs[0].cases[3].details.ticks, 60);
const failedPath = 'artifacts/engine-functional/N07/editor-preview-integration/run-R0cH0U/result.json', failed = read(failedPath);
const snapshot = 'artifacts/engine-functional/N07/editor-preview-integration/run-R0cH0U/check-editor-preview-integration.ts';
assert.equal(failed.status, 'FAIL'); assert.equal(failed.failures.length, 1);
assert.equal(hashFile(snapshot), failed.hashes[resolve('scripts/engine-product/check-editor-preview-integration.ts')]);
const contract = 'docs/development/contracts/N07-EDITOR-PREVIEW-INTEGRATION.md';
for(const p of [import.meta.filename, failedPath, snapshot, contract]) hashes[p] = hashFile(p);
const out = mkdtempSync('artifacts/engine-product/N07/editor-preview-acceptance-'), receipt = join(out, 'result.json');
writeFileSync(receipt, JSON.stringify({identity: 'engine-editor-preview-acceptance/1', plan: 'engine-product-development/1', task: 'N07-02', status: 'PASS',
  acceptedCriteria: ['N07-02-A1', 'N07-02-A2', 'N07-02-A3'], evidence: {integration: path, dependencies: guardPath},
  hashes, failures: [], skips: [], changedInputs: [], preservedFailure: failedPath, qualification: 'NOT_RUN',
  limitations: ['AI path is actual ChangeSet preview/approval/apply, using a test-owned approval and project; no external model request or user-project write.',
    'Restart is explicit; existing compiled worlds retain their prior execution identity while source edits await restart.',
    'Hot-path observation covers parent project-source reads/scans, compiler work and workspace snapshots, combined with real TS/Cargo dependency checks. Not system-wide I/O or performance qualification.',
    'Initial failure was probe access to component.value at the wrong DTO level; original report and exact probe preserved. No production behavior changed for this task.',
    'N06 listening remains deferred by the user. Device and N08 qualifications remain open.'],
}, null, 2) + '\n');
const planPath = 'docs/development/ENGINE-PLAN.json', plan = read(planPath);
const task = plan.milestones.flatMap((m: {tasks: Array<{id: string}>}) => m.tasks).find((t: {id: string}) => t.id === 'N07-02');
task.status = 'DONE'; task.evidence = [receipt, contract]; for(const a of task.acceptance) {a.status = 'PASS'; a.evidence = [receipt];}
writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n'); console.log(JSON.stringify({out, status: 'PASS', task: 'N07-02'}));
