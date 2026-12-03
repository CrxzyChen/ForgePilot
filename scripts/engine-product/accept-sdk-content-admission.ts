import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const [sdkPath, contentPath, importsPath, parityPath, cachePath] = process.argv.slice(2);
assert(sdkPath && contentPath && importsPath && parityPath && cachePath, 'Pass SDK, content, imports, current parity and cache receipts');
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const hashes: Record<string, string> = {};
function bind(path: string) {hashes[path] = hashFile(path);}
function proof(path: string, count?: number) {
  const r = read(path); assert.equal(r.status ?? r.correctness, 'PASS', path);
  if (count !== undefined) assert.equal(r.cases.length, count, path);
  for (const key of ['failures', 'skips', 'changedInputs']) if (key in r) assert.deepEqual(r[key], [], path);
  if (r.cases) assert(r.cases.every((c: {status?: string}) => c.status === undefined || c.status === 'PASS'));
  for (const [p, h] of Object.entries({...r.inputHashes, ...r.hashes, ...r.artifactHashes}) as [string, string][]) {
    assert.equal(hashFile(p), h, p); hashes[p] = h;
  }
  bind(path); return r;
}
const sdk = proof(sdkPath, 11), content = proof(contentPath, 3), imports = proof(importsPath, 5), parity = proof(parityPath, 1);
proof(cachePath);
for (const preset of ['empty-2d', 'empty-3d', 'empty']) {
  const c = sdk.cases.find((c: {id: string}) => c.id === 'create-compile-execute-reopen-player-' + preset);
  assert.equal(c.details.systemCalls, 3); assert.equal(c.details.restarts, 2);
  assert.equal(c.details.player.ok, true); assert.equal(c.details.player.ticksExecuted, 3);
  assert.deepEqual(c.details.player.externalDependencies, []);
  assert.equal(sdk.cases.find((c: {id: string}) => c.id === 'historical-project-and-package-rejected-' + preset).details.playerExit, 1);
}
assert.equal(sdk.cases.find((c: {id: string}) => c.id === 'studio-semantic-sdk-start-input-step-stop').details.tick, 3);
assert.equal(content.cases[0].details.rejected.length, 7);
assert.equal(content.cases[1].details.ordinarySessionAdmission, 'REJECTED');
assert.equal(content.cases[2].details.sourceUnavailable, true);
assert.equal(content.cases[2].details.resources, 6);
assert.equal(content.cases[2].details.selectedScenes, 2);
assert.deepEqual(imports.cases[3].details.values, [7, 11]);
assert.equal(parity.cases[0].details.beforeAfter, 'IDENTICAL');
const baselinePath = 'artifacts/engine-product/N07/static-import-before/result.json', baseline = read(baselinePath);
assert.equal(read(baseline.failure).status, 'FAIL'); bind(baselinePath); bind(baseline.failure);
for (const item of Object.values(baseline.inputs) as Array<{snapshot: string; sha256: string}>) {
  assert.equal(hashFile(item.snapshot), item.sha256); bind(item.snapshot);
}
const rust = verifiedRustRegression(); Object.assign(hashes, rust.hashes, rust.binaries); bind(rust.report);
const contracts = ['docs/development/contracts/N07-SDK-CONTENT-ADMISSION.md', 'docs/development/contracts/N07-STATIC-IMPORT-ADMISSION.md', 'docs/development/contracts/N07-SDK-LAYER-EVIDENCE.md'];
for (const p of [import.meta.filename, ...contracts]) bind(p);
const out = mkdtempSync('artifacts/engine-product/N07/sdk-content-acceptance-'), path = join(out, 'result.json');
writeFileSync(path, JSON.stringify({identity: 'engine-sdk-content-acceptance/1', plan: 'engine-product-development/1', task: 'N07-01', status: 'PASS',
  acceptedCriteria: ['N07-01-A1', 'N07-01-A2', 'N07-01-A3'], evidence: {sdk: sdkPath, content: contentPath, imports: importsPath, parity: parityPath, cache: cachePath},
  subset: {sdk: 'game-sdk/2', templates: ['game-project/6', 'game-project/7', 'game-project/8'], closure: 'game-project/10 to native-player/16',
    fiveLayerScope: 'Declared selection, compilation, actual state callbacks, ordinary Studio registry and standalone Player content admission.'},
  preservedFailures: [baseline.failure, 'artifacts/r10-architecture/P65-03/run-ugMb3R/result.json'],
  hashes, failures: [], skips: [], changedInputs: [], ignoredUnaccepted: rust.ignored.length, qualification: 'NOT_RUN',
  limitations: ['Historical compiler fixture mismatch remains FAIL; current frozen before/after parity independently passes without changing that fixture/assertion.',
    'Player verification is headless; actual standalone window interactions are N07-03. Full capability matrix is N09-01.',
    'Dynamic imports remain guest-guarded; no static whole-program proof or SDK fallback.',
    'Listening, physical devices and numeric memory/performance qualification remain separate pending items. No installation or publication.'],
}, null, 2) + '\n');
const planPath = 'docs/development/ENGINE-PLAN.json', plan = read(planPath);
const task = plan.milestones.flatMap((m: {tasks: Array<{id: string}>}) => m.tasks).find((t: {id: string}) => t.id === 'N07-01');
task.status = 'DONE'; task.evidence = [path, ...contracts];
for (const a of task.acceptance) {a.status = 'PASS'; a.evidence = [path];}
writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n');
console.log(JSON.stringify({out, task: 'N07-01', status: 'PASS'}));
