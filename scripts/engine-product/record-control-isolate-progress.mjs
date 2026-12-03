import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const hashes = {}, proofs = {}, caseCoverage = {};
function seal(path) { hashes[path] = hashFile(path); return read(path); }
function current(path) {
  const r = seal(path);
  for (const [p, h] of Object.entries({ ...r.hashes, ...r.artifactHashes })) { assert.equal(hashFile(p), h, p); hashes[p] = h; }
  return r;
}
function gate(name, path, count) {
  const r = current(path); assert.equal(r.status, 'PASS', name); assert.equal(r.cases.length, count);
  for (const field of ['failures', 'skips', 'changedInputs']) assert.deepEqual(r[field], [], name + ':' + field);
  assert(r.cases.every(c => c.status === 'PASS')); proofs[name] = path; caseCoverage[name] = r.cases.map(c => c.id); return r;
}
gate('sourceAndBundles', 'artifacts/engine-functional/N08/mcp-isolate-capacity/run-QBfDvB/result.json', 9);
const electron = gate('electronRuntime', 'artifacts/engine-functional/N08/mcp-isolate-capacity/run-IRiB7g/result.json', 3);
gate('output', 'artifacts/engine-functional/R17/P88-02-mcp-output-v2/run-DBc4Qx/result.json', 2);
gate('terminalOutput', 'artifacts/engine-functional/R17/P88-02-mcp-output-terminal/run-5gsHTW/result.json', 1);
gate('blockedReaderPing', 'artifacts/engine-functional/R17/P88-02-mcp-output-responsive/run-N66Qdy/result.json', 1);
gate('metadata', 'artifacts/engine-functional/R17/P88-02-mcp-wire/run-JIeOP9/result.json', 3);
gate('review', 'artifacts/engine-functional/R17/P88-02-mcp-wire-review/run-BBBZNk/result.json', 1);
for (const [name, path, count] of [
  ['activeRetirement', 'artifacts/engine-functional/r17-mcp-output-native/run-st37vpil/result.json', 3],
  ['workerFailure', 'artifacts/engine-functional/r17-mcp-output-native/run-1ty7uvcy/result.json', 1],
]) {
  const r = current(path); assert.equal(r.status, 'PASS_SCOPED_DELIVERY'); assert.equal(r.coverage.status, 'COMPLETE_SAMPLED_WINDOW');
  assert.deepEqual(r.coverage.unavailable, []); assert.deepEqual(r.coverage.late, []); assert.equal(r.retirement.status, 'OBSERVED_OWNERS_RETIRED');
  gate(name, r.actorReceipt, count); proofs[name + 'Os'] = path;
}
const memoryPath = 'artifacts/engine-functional/r17-control-memory/run-xn7f4_4q/result.json', memory = current(memoryPath);
assert.equal(memory.status, 'RECORDED'); assert.deepEqual(memory.changedInputs, []); assert.equal(memory.coverage.status, 'COMPLETE_SAMPLED_WINDOW');
for (const key of ['unavailable','late','overlong','skips']) assert.deepEqual(memory.coverage[key], []);
assert.equal(memory.retirement.status, 'OBSERVED_OWNERS_RETIRED');
const workload = gate('originalControlWorkload', memory.actorReceipt.path, 4);
const evaluationPath = 'artifacts/engine-functional/memory-v3-adoption/r17-evaluation-sewtm6lo/result.json', numeric = current(evaluationPath);
assert.equal(numeric.status, 'WITHIN_CONTROL_NUMERIC_ENVELOPE'); assert.deepEqual(numeric.errors, []);
assert.deepEqual(numeric.cells.map(c => c.preset), ['2d','3d','mixed']);
assert(numeric.cells.every(c => c.status === 'WITHIN_CONTROL_NUMERIC_ENVELOPE' && c.errors.length === 0));
const samplePath = Object.keys(workload.artifactHashes).find(p => p.endsWith('samples.json'));
const timings = read(samplePath).groups.filter(g => g.phase === 'measured' && ['forward','restore','query'].includes(g.kind));
assert.equal(timings.length, 9); assert(timings.every(g => g.n === 24 && g.failures === 0 && g.p95 <= 1000));
const beforePath = 'artifacts/engine-functional/memory-v3-adoption/r17-evaluation-7bwp3dig/result.json', before = seal(beforePath);
assert.equal(before.status, 'FAIL_CONTROL_NUMERIC_ENVELOPE');
const snapshotPath = 'artifacts/engine-product/N08/mcp-isolate-before/inputs.json', snapshots = seal(snapshotPath);
for (const s of Object.values(snapshots)) { assert.equal(hashFile(s.snapshot), s.sha256); hashes[s.snapshot] = s.sha256; }
assert.equal(hashFile('studio/server/engine-mcp-service.ts'), snapshots['studio/server/engine-mcp-server.ts'].sha256, 'Service body is a byte-identical move');
const preservedFailures = [beforePath,
  'artifacts/engine-functional/r17-mcp-output-native/run-67l0mtf_/result.json',
  'artifacts/engine-functional/R17/P87-01/run-7q5Oev/result.json',
  'artifacts/engine-functional/R17/P87-01/run-ZrXtaf/result.json',
];
for (const path of preservedFailures) seal(path);
// These source-reading checks only change the implementation's address. Their
// original semantic assertions and historical frozen-plan failure stay intact.
for (const name of ['check-p28-round05-contracts.ts','check-r17-authoring-contract.ts','check-r17-authoring-contract-v2.ts']) {
  const old = 'artifacts/engine-product/N08/mcp-source-address-before/' + name;
  const now = 'scripts/' + (name.startsWith('check-p28') ? '' : 'engine/') + name;
  assert.equal(readFileSync(now, 'utf8'), readFileSync(old, 'utf8').replace('studio/server/engine-mcp-server.ts', 'studio/server/engine-mcp-service.ts'));
  hashes[old] = hashFile(old); hashes[now] = hashFile(now);
}
const legacy = read(preservedFailures.at(-1)); assert.equal(legacy.status, 'FAIL');
assert.deepEqual(legacy.cases.map(c => c.status), ['PASS','PASS','PASS','FAIL']);
assert.match(legacy.cases[3].error, /docs\/design\/ENGINE-FUNCTIONAL-PLAN.json/);
const contract = 'docs/development/contracts/N08-MCP-ISOLATE-CAPACITY.md';
for (const p of [process.argv[1], contract, 'studio/server/engine-mcp-server.ts', 'studio/server/engine-mcp-service.ts']) hashes[p] = hashFile(p);
const out = mkdtempSync('artifacts/engine-product/N08/control-isolate-progress-'), resultPath = join(out, 'result.json');
writeFileSync(resultPath, JSON.stringify({ identity: 'engine-control-isolate-progress/1', plan: 'engine-product-development/1', task: 'N08-01', status: 'PARTIAL',
  qualification: 'NOT_RUN', acceptedTaskCriteria: [], proofs, caseCoverage, memory: memoryPath, numeric: evaluationPath,
  sourceWindow: { coverage: memory.coverage, retirement: memory.retirement, cells: numeric.cells.map(c => ({ preset: c.preset, status: c.status, peaksMiB: c.peaksMiB, growthRiskMiB: c.growthRiskMiB })) },
  timings: timings.map(({preset,kind,n,p95,budgetStatus}) => ({preset,kind,n,p95,budgetStatus})),
  electronNodeVersions: [...new Set(electron.cases.map(c => c.details.node))], preservedFailures, hashes,
  limitations: [
    'Source control window is within adopted v3 numeric limits. Whole N08-01, Studio tree, Player/runtime scopes, bundled control memory, observer equivalence and long-run qualification remain incomplete.',
    'Control measured forward P95 is 936.56/979.37/997.84 ms for 2d/3d/mixed. All are below the unchanged 1000 ms regression target; mixed has little headroom. This is not full performance qualification or 60 Hz host qualification.',
    'Worker limits cover the JavaScript VM only; native/external allocations and whole process/tree memory stay measured. No GC, warmup, workload or budget changes.',
    'Active Worker fault retires observed native descendants. No automatic replay or solver/external-I/O rollback is claimed; the structured failure requires durable-state reconciliation.',
    'Legacy source registration check is repaired by address only. The old frozen ENGINE-FUNCTIONAL-PLAN.json hash remains a preserved failing assertion; that revoked plan is not used to schedule or qualify new work.',
  ],
}, null, 2) + '\n');
const planPath = 'docs/development/ENGINE-PLAN.json', plan = read(planPath);
const task = plan.milestones.flatMap(m => m.tasks).find(t => t.id === 'N08-01'); assert.equal(task.status, 'IMPLEMENTING');
task.evidence = [...new Set([...task.evidence, contract, relative(resolve('.'), resolve(resultPath)).replaceAll('\\','/')])];
task.implementation = {
  completed: ['控制层常驻请求 Worker 已接入普通源码和打包入口，保留原协议、审批、撤销与 fd1 输出。', '2D/3D/mixed 原 8 次预热、24 次测量及恢复操作全部通过，100 ms 采样完整；控制进程增长风险 2.18/7.83/3.31 MiB，低于 20.48 MiB。', '源码、两种 bundle、随带 Electron/Node 的输入边界及退出，背压、活动取消、连接退出和 Worker 故障后的原生进程回收已验证。'],
  remaining: ['Studio 整体峰值与增长失败仍待修复、按原负载完成资格；控制层局部通过不完成本任务。', '打包控制层内存、观察开销/等价性、其他宿主域及长期资格待完成；mixed 控制操作 P95 接近 1 秒目标。'],
};
writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n');
console.log(JSON.stringify({ result: resultPath, status: 'PARTIAL', functionalCases: Object.values(caseCoverage).reduce((n,c) => n+c.length,0), numeric: numeric.status, taskStatus: task.status }));
