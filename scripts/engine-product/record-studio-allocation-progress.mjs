import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

const read = p => JSON.parse(readFileSync(p, 'utf8')), hashes = {}, historicalBindings = [];
const snapshots = [
  'artifacts/engine-product/N08/publication-charge-before/runtime-publication-charge.ts',
  'artifacts/engine-product/N08/ui-backend-read-before/native-ui-backend-v2.ts',
  'artifacts/engine-product/N08/studio-memory-matrix-tf6syt5v/actor-before-lint.mjs',
];
const byHash = new Map(snapshots.map(p => [hashFile(p), p]));
function seal(p) { hashes[p] = hashFile(p); return read(p); }
function verify(p, historical = false) {
  const r = seal(p);
  for (const [source, hash] of Object.entries({ ...r.sourceHashes, ...r.hashes, ...r.artifactHashes })) {
    if (hashFile(source) === hash) hashes[source] = hash;
    else {
      assert(historical, source); const snapshot = byHash.get(hash); assert(snapshot, source);
      assert.equal(hashFile(snapshot), hash); hashes[snapshot] = hash;
      historicalBindings.push({ receipt: p, source, sha256: hash, snapshot, scope: 'HISTORICAL_REVISION_ONLY' });
    }
  }
  return r;
}
function gate(p, count, historical = false) {
  const r = verify(p, historical); assert.equal(r.status, 'PASS'); assert.equal(r.cases.length, count);
  for (const key of ['failures', 'skips', 'changedInputs']) if (key in r) assert.deepEqual(r[key], []);
  assert(r.cases.every(c => c.status === 'PASS')); return r;
}
const oldMatrixPath = 'artifacts/engine-product/N08/studio-memory-matrix-tf6syt5v/result.json';
const oldMatrix = verify(oldMatrixPath, true);
assert.equal(oldMatrix.status, 'INCOMPLETE_OR_FAILED'); assert.deepEqual(oldMatrix.notRunRepetitions, [3]);
assert.equal(oldMatrix.environmentStable, true); assert.deepEqual(oldMatrix.changedInputs, []);
assert.deepEqual(oldMatrix.windows.map(w => w.numeric.status), ['PASS_SCOPED_MEMORY_CHECKS', 'FAIL_SCOPED_MEMORY_CHECKS']);
for (const w of oldMatrix.windows) {
  assert.equal(w.collected.status, 'PASS_SAMPLED_WINDOW'); assert.equal(w.collected.staticPixelPairs.length, 6);
  assert.equal(w.numeric.observedResourceAndWork.cycles, 39); assert.equal(w.numeric.observedResourceAndWork.completedFrames, 4680);
  const final = seal(join(w.collected.directory, 'timeline/final.json')); assert.equal(final.coverage, 'COMPLETE_SAMPLED_WINDOW');
  for (const key of ['unavailableSamples', 'skippedSlots', 'lateSamples', 'overlongSamples', 'identityFailures']) assert.equal(final[key], 0);
}
const faultsPath = 'artifacts/engine-functional/N08/studio-observer-faults/run-KuFiRA/result.json'; gate(faultsPath, 2, true);
const faultActor = 'scripts/engine-product/check-studio-observer-faults.mjs';
assert.equal(readFileSync(snapshots[2], 'utf8').replace('.sort()', '.sort((a, b) => a.localeCompare(b))'), readFileSync(faultActor, 'utf8'));
hashes[faultActor] = hashFile(faultActor);
const faultCollectorPath = 'artifacts/engine-functional/r17-mcp-output-native/run-zmm0hnku/result.json';
const faultCollector = verify(faultCollectorPath, true);
assert.equal(faultCollector.status, 'PASS_SCOPED_DELIVERY'); assert.equal(faultCollector.coverage.status, 'COMPLETE_SAMPLED_WINDOW');
assert.equal(faultCollector.retirement.status, 'OBSERVED_OWNERS_RETIRED');
const preservedDiagnosticFailures = [
  'artifacts/engine-product/N08/observer-isolate-preflight-62d7b31e/failure.json',
  'artifacts/engine-functional/N08/studio-observer-faults/run-rXBUnE/result.json',
  'artifacts/engine-functional/r17-mcp-output-native/run-c8g0eh9a/result.json',
];
for (const p of preservedDiagnosticFailures) seal(p);
for (const p of ['artifacts/engine-product/N08/observer-isolate-preflight-62d7b31e/prepare-before.mjs',
  'artifacts/engine-product/N08/main-allocation-rate-svhrh219/analyzer-before.mjs']) hashes[p] = hashFile(p);

const profilePaths = [
  ['artifacts/engine-functional/N08/studio-main-allocation-rate/run-HfNWjo/result.json', 'artifacts/engine-product/N08/main-allocation-rate-svhrh219/main-allocation-rate-analysis.json'],
  ['artifacts/engine-functional/N08/studio-main-allocation-rate/run-FXGW9I/result.json', 'artifacts/engine-product/N08/main-allocation-rate-x3m_7fu_/main-allocation-rate-analysis.json'],
  ['artifacts/engine-functional/N08/studio-main-allocation-rate/run-3UvGA0/result.json', 'artifacts/engine-product/N08/main-allocation-rate-1nnf31v2/main-allocation-rate-analysis.json'],
];
const profiles = profilePaths.map(([p, a], i) => {
  const g = gate(p, 1, i < 2); assert.equal(g.cases[0].details.frames, 360); assert.equal(g.cases[0].details.staticPixelPairs, 6);
  const analysis = verify(a, i < 2); assert.equal(analysis.qualification, 'NOT_RUN');
  return { gate: p, analysis: a, estimatedSelfBytes: analysis.estimatedSelfBytes,
    sampleTreeCoverage: analysis.sampleTreeCoverage, unassignedSampleBytes: analysis.unassignedSampleBytes,
    chargeAncestors: analysis.nearestMappedProductAncestors.filter(r => r.source.includes('runtime-publication-charge.ts')),
    backendAncestors: analysis.nearestMappedProductAncestors.filter(r => r.source.includes('native-ui-backend-v2.ts')) };
});
const chargePath = 'artifacts/engine-functional/N08/publication-charge-allocation/run-RtEywW/result.json';
const charge = gate(chargePath, 2); assert.equal(charge.cases[0].details.scenarios, 8);
const portsPath = 'artifacts/engine-product/N02/port-bounds-9gIXuW/result.json'; gate(portsPath, 9);
const backendPath = 'artifacts/engine-functional/N08/ui-backend-read-allocation/run-NRyjAk/result.json';
const backend = gate(backendPath, 4); assert.equal(backend.cases[1].details.checkpoints, 19);
const allocationTotals = Object.fromEntries(['baseline', 'candidate'].map(name => {
  const p = `artifacts/engine-product/N08/ui-backend-read-HKBc6Q/${name}-allocation.json`;
  assert.equal(backend.artifactHashes[resolve(p)], hashFile(p)); const r = seal(p);
  return [name, { estimatedAllBytes: r.estimatedAllBytes, estimatedBackendBytes: r.estimatedBackendBytes }];
}));
assert(allocationTotals.candidate.estimatedAllBytes < allocationTotals.baseline.estimatedAllBytes);
const admissionPath = 'artifacts/engine-product/N02/ui-admission-3TzHS3/result.json'; gate(admissionPath, 3);
const nativeIdentityPath = process.argv[3] ? resolve(process.argv[3]) : null;
if (nativeIdentityPath) {
  const identity = gate(nativeIdentityPath, 13);
  assert.equal(identity.scope, 'IDENTITY_ADMISSION_ONLY_NOT_CONTROL_COLLECTION');
}
const matrixPath = resolve(process.argv[2]), matrix = verify(matrixPath);
assert.equal(matrix.environmentStable, true); assert.deepEqual(matrix.changedInputs, []);
assert(matrix.windows.length > 0);
const gapPath = process.argv[4] ? resolve(process.argv[4]) : null, gap = gapPath ? verify(gapPath) : null;
if (gap) {
  assert.equal(gap.status, 'BOUNDARY_ONLY_HELPERS_IDENTIFIED_NOT_QUALIFIED');
  assert.equal(resolve(gap.matrix), matrixPath); assert.equal(gap.sourceUnchanged, true);
  assert.equal(gap.originalFailurePreserved, true); assert.equal(gap.workloadRerun, false);
}
const windows = matrix.windows.map(w => {
  if (w.collected.status !== 'PASS_SAMPLED_WINDOW') {
    assert.notEqual(matrix.status, 'PASS_SCOPED_MEMORY_CHECKS');
    return { repetition: w.collected.repetition, status: w.collected.status,
      failure: w.collected.failure, directory: w.collected.directory, completeWorkAccepted: false };
  }
  assert.equal(w.collected.status, 'PASS_SAMPLED_WINDOW'); assert.equal(w.collected.staticPixelPairs.length, 6);
  const n = seal(join(w.collected.directory, 'numeric-result.json'));
  if (n.status === 'INCOMPLETE_EVIDENCE') {
    const diagnosed = gap?.windows.find(r => r.repetition === w.collected.repetition);
    assert(diagnosed); assert.deepEqual(diagnosed.originalNumeric, n);
    assert.equal(diagnosed.originalWork.observedResourceAndWorkChecks, 'PASS');
    assert.deepEqual(diagnosed.originalWork.failures, []);
    assert.equal(diagnosed.originalWork.cycles, 39); assert.equal(diagnosed.originalWork.completedFrames, 4680);
    return { repetition: diagnosed.repetition, status: n.status, error: n.error, cycles: 39, frames: 4680,
      completeSamples: diagnosed.completeSamples, missingOwners: diagnosed.missingOwners,
      observedPeaks: diagnosed.observedPeakIncludingBoundaries, numericQualification: 'INCOMPLETE_EVIDENCE' };
  }
  assert.equal(n.observedResourceAndWork.cycles, 39); assert.equal(n.observedResourceAndWork.completedFrames, 4680);
  assert.deepEqual(n.observedResourceAndWork.failures, []); assert.deepEqual(n.numeric.errors, []);
  return { repetition: n.repetition, status: n.status, peaksMiB: n.numeric.peaksMiB, failures: n.numeric.failures,
    groups: n.numeric.groups, cycles: 39, frames: 4680 };
});
const contracts = ['N08-STUDIO-OBSERVER-ISOLATE.md', 'N08-STUDIO-OBSERVER-FAULT-CARDINALITY.md',
  'N08-STUDIO-MAIN-ALLOCATION-RATE.md', 'N08-PUBLICATION-CHARGE-ALLOCATION.md', 'N08-UI-BACKEND-READ-ALLOCATION.md', 'N08-NATIVE-CONTROL-MEMORY.md']
  .map(p => 'docs/development/contracts/' + p);
for (const p of [...contracts, ...snapshots, process.argv[1]]) hashes[p] = hashFile(p);
const out = mkdtempSync('artifacts/engine-product/N08/studio-allocation-progress-'), output = join(out, 'result.json').replaceAll('\\', '/');
writeFileSync(output, JSON.stringify({ identity: 'engine-studio-allocation-progress/1', plan: 'engine-product-development/1', task: 'N08-01',
  status: 'PARTIAL', acceptedTaskCriteria: [], qualification: 'NOT_RUN',
  fixes: { publicationCharge: { receipt: chargePath, differentialScenarios: 8, allocation: charge.cases[1].details, portsPath },
    backendRead: { receipt: backendPath, cases: backend.cases, admissionPath, allocationTotals } }, profiles,
  currentMatrix: { path: matrixPath, status: matrix.status, windows, notRunRepetitions: matrix.notRunRepetitions },
  boundaryOnlyHelperGap: gapPath,
  nativeControlPreparation: { identityReceipt: nativeIdentityPath, actualControlCollection: 'NOT_RUN' },
  observerExperiment: { status: 'NOT_ADOPTED_AS_MEMORY_REMEDY', matrix: oldMatrixPath, faultsPath, faultCollectorPath,
    scope: 'Separate allocation diagnostics only; all observer memory remains in the owned process tree.',
    actorMaintenance: 'Exact default ASCII-name sort replaced with explicit localeCompare; preimage and old actual OS results preserved, no rerun claimed.' },
  historicalBindings, preservedDiagnosticFailures, hashes,
  limitations: ['Allocation sampling estimates cumulative traffic, not retained memory or qualification.',
    'Prior failed matrices and incomplete sample-tree attribution remain explicit; no favorable unchanged retry.',
    'Prior bundled control numerical windows used Node CLI. Native launcher / installed Electron control VM numerical qualification remains NOT_RUN.',
    'Full N08 memory/CPU/frame/input and long-duration qualification remain incomplete; audio listening stays deferred by user.'],
}, null, 2) + '\n');
const planPath = 'docs/development/ENGINE-PLAN.json', plan = read(planPath);
const task = plan.milestones.flatMap(m => m.tasks).find(t => t.id === 'N08-01'); assert.equal(task.status, 'IMPLEMENTING');
task.evidence = [...new Set([...task.evidence, ...contracts, output])];
task.implementation.completed.push(
  '发布字节计量去除逐节点结果对象：8 组差分及原 9 项边界检查通过；固定负载和普通 Studio 三生命周期均观测到分配下降，保留完整记账与校验。',
  'UI 后端身份哈希复用单个异步读取回调，保持 64 KiB、完整哈希和取消/回收边界；19 取消位置及变更/I/O 负例通过，普通入口 360 帧和六组像素对比通过。',
  '观察器 Worker 实验第二窗口仍失败，明确不采纳为内存修复；保留两轮完整负载、故障退出证据及原失败，不将诊断当资格。');
task.implementation.remaining = [
  `当前两项产品分配修复后的 Studio 固定矩阵为 ${matrix.status}；已运行 ${windows.length}/3 独立父进程，结果见 ${output}。未取得完整产品资格。`,
  '既有 source/bundle 控制内存窗口使用 Node CLI；需补齐普通原生 MCP 启动器及随带 Electron 控制 VM 的数值资格，按真实子进程计量，不以启动器代替。',
  '其他宿主域、CPU/完整帧/输入和长期资格继续归各自验收项；历史失败保持可追踪。'];
writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n');
console.log(JSON.stringify({ result: output, taskStatus: task.status, matrixStatus: matrix.status }));
