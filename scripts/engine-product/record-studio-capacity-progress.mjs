import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

const hashes = {}, read = p => JSON.parse(readFileSync(p, 'utf8'));
function seal(p) { hashes[p] = hashFile(p); return read(p); }
function current(p) {
  const r = seal(p);
  for (const [path, hash] of Object.entries({ ...r.hashes, ...r.artifactHashes })) {
    assert.equal(hashFile(path), hash, path); hashes[path] = hash;
  }
  return r;
}
function gate(p, count) {
  const r = current(p); assert.equal(r.status, 'PASS'); assert.equal(r.cases.length, count);
  for (const key of ['failures', 'skips', 'changedInputs']) assert.deepEqual(r[key], []);
  assert(r.cases.every(c => c.status === 'PASS')); return r;
}
const mechanismPath = 'artifacts/engine-functional/N08/studio-renderer-capacity/run-qVtTDr/result.json';
gate(mechanismPath, 3);
const editorPath = 'artifacts/engine-functional/N08/studio-editor-capacity/run-hgVH3U/result.json';
const editor = gate(editorPath, 1).cases[0].details;
assert.equal(editor.cases.length, 3); assert(editor.cases.every(c => c.status === 'PASS' && c.details.appliedAndInverseRestored));
assert(editor.sourceRestored); assert.deepEqual(editor.errors, []);
const parityPath = 'artifacts/engine-functional/N08/studio-bounded-observer/run-WCWBav/result.json';
gate(parityPath, 1);
const matrixPath = 'artifacts/engine-product/N08/studio-memory-matrix-l0c5og0u/result.json';
const matrix = current(matrixPath); assert.equal(matrix.status, 'INCOMPLETE_OR_FAILED');
assert.equal(matrix.failure, 'NUMERIC_WINDOW_NOT_PASSED'); assert.deepEqual(matrix.changedInputs, []);
assert.equal(matrix.environmentStable, true); assert.deepEqual(matrix.notRunRepetitions, [3]);
assert.equal(matrix.windows.length, 2);
const windows = matrix.windows.map((row, i) => {
  assert.equal(row.collected.status, 'PASS_SAMPLED_WINDOW');
  const directory = row.collected.directory;
  for (const folder of [directory, join(directory, 'timeline')]) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.isFile() && /[.](json|jsonl|png)$/u.test(entry.name)) hashes[join(folder, entry.name)] = hashFile(join(folder, entry.name));
    }
  }
  const n = seal(join(directory, 'numeric-result.json'));
  assert.equal(n.status, i === 0 ? 'PASS_SCOPED_MEMORY_CHECKS' : 'FAIL_SCOPED_MEMORY_CHECKS');
  assert.deepEqual(n.numeric.errors, []);
  const timeline = seal(join(directory, 'timeline/final.json'));
  assert.equal(timeline.coverage, 'COMPLETE_SAMPLED_WINDOW');
  for (const key of ['unavailableSamples','skippedSlots','lateSamples','overlongSamples','identityFailures']) assert.equal(timeline[key], 0);
  const work = n.observedResourceAndWork;
  assert.equal(work.observedResourceAndWorkChecks, 'PASS'); assert.deepEqual(work.failures, []);
  assert.equal(work.cycles, 39); assert.equal(work.completedFrames, 4680);
  assert.equal(row.collected.staticPixelPairs.length, 6);
  return { repetition: i + 1, status: n.status, parent: n.parent, peaksMiB: n.numeric.peaksMiB,
    privateGrowth: n.numeric.groups.filter(g => g.metric === 'privateBytes').map(({dpi, indicesMiB, exceeded}) => ({dpi, indicesMiB, exceeded})),
    failures: n.numeric.failures, cycles: work.cycles, frames: work.completedFrames, closeMaxMs: work.closeMaxMs };
});
const bundledPath = 'artifacts/engine-functional/r17-control-memory/run-ckjg2b8j/result.json', bundled = current(bundledPath);
assert.equal(bundled.status, 'RECORDED'); assert.deepEqual(bundled.changedInputs, []);
assert.equal(bundled.coverage.status, 'COMPLETE_SAMPLED_WINDOW');
for (const key of ['unavailable', 'late', 'overlong', 'skips']) assert.deepEqual(bundled.coverage[key], []);
assert.equal(bundled.retirement.status, 'OBSERVED_OWNERS_RETIRED');
const actor = gate(bundled.actorReceipt.path, 4);
const numericPath = 'artifacts/engine-functional/memory-v3-adoption/r17-evaluation-s9tq_3ej/result.json', numeric = current(numericPath);
assert.equal(numeric.status, 'WITHIN_CONTROL_NUMERIC_ENVELOPE'); assert.deepEqual(numeric.errors, []);
assert.equal(numeric.cells.length, 3); assert(numeric.cells.every(c => c.status === 'WITHIN_CONTROL_NUMERIC_ENVELOPE'));
const timings = seal(Object.keys(actor.artifactHashes).find(p => p.endsWith('samples.json'))).groups
  .filter(g => g.phase === 'measured' && ['forward','restore','query'].includes(g.kind));
assert.equal(timings.length, 9); assert(timings.every(g => g.n === 24 && g.failures === 0 && g.p95 <= 1000));
const previousPath = 'artifacts/engine-product/N08/studio-memory-matrix-j0kg4hy4/result.json', previous = seal(previousPath);
assert.equal(previous.status, 'INCOMPLETE_OR_FAILED'); assert.deepEqual(previous.notRunRepetitions, [2, 3]);
const previousScript = 'D:\\game-creator\\scripts\\engine-product\\measure-studio-memory-candidate.py';
const snapshot = 'artifacts/engine-product/N08/studio-observer-before/measure-studio-memory-candidate.py';
assert.equal(hashFile(snapshot), previous.hashes[previousScript]); hashes[snapshot] = hashFile(snapshot);
const failures = [previousPath,
  'artifacts/engine-functional/N08/studio-renderer-capacity/run-PlTaRY/result.json',
  'artifacts/engine-functional/N08/studio-renderer-capacity/run-krLOxa/result.json'];
for (const path of failures) seal(path);
const contracts = ['N08-STUDIO-RENDERER-CAPACITY.md','N08-STUDIO-BOUNDED-OBSERVER.md','N08-STUDIO-EDITOR-CAPACITY.md']
  .map(name => 'docs/development/contracts/' + name);
for (const p of [...contracts, process.argv[1]]) hashes[p] = hashFile(p);
const out = mkdtempSync('artifacts/engine-product/N08/studio-capacity-progress-'), path = join(out, 'result.json').replaceAll('\\', '/');
writeFileSync(path, JSON.stringify({ identity: 'engine-studio-capacity-progress/1', plan: 'engine-product-development/1', task: 'N08-01',
  status: 'PARTIAL_WITH_PRESERVED_FAILURE', acceptedTaskCriteria: [], qualification: 'NOT_RUN',
  proofs: {mechanismPath, editorPath, parityPath, matrixPath, bundledPath, numericPath}, windows,
  editor: {cases: editor.cases, sourceRestored: true, visualReview: 'Three current screenshots inspected; complete review controls and Monaco content present'},
  bundled: {coverage: bundled.coverage, retirement: bundled.retirement,
    cells: numeric.cells.map(({preset, peaksMiB, growthRiskMiB}) => ({preset, peaksMiB, growthRiskMiB})),
    timings: timings.map(({preset,kind,n,p95}) => ({preset,kind,n,p95}))},
  preservedFailures: failures, hashes,
  limitations: ['Studio repetition 2 fails the adopted whole-tree private slope guard; repetition 1 alone cannot qualify it. Repetition 3 NOT_RUN.',
    'Bounded observer preserves bytes/work/assertions but does not establish zero observer overhead or a product allocation fix.',
    'Renderer nursery mechanism, three editor capacity journeys, and source/bundled control windows pass only their scoped checks.',
    'CPU, complete frame/input, other host scopes and long-run qualification remain incomplete. No forced GC, budget or workload reduction.'],
}, null, 2) + '\n');
const planPath = 'docs/development/ENGINE-PLAN.json', plan = read(planPath);
const task = plan.milestones.flatMap(m => m.tasks).find(t => t.id === 'N08-01'); assert.equal(task.status, 'IMPLEMENTING');
task.evidence = [...new Set([...task.evidence, ...contracts, path])];
task.implementation.completed.push(
  'Studio 普通入口的渲染器 nursery 容量设置已验证安装运行时行为；三个完整编辑审阅/批准/应用/逆向恢复容量场景通过，含 16 文件和总计 6 MiB。',
  '有界观察记录与当前 39 周期、79 次进程观察的完整字节及断言等价；实际两窗口均完成 4680 帧、资源回收、静态像素及 100 ms 完整采样。',
  '打包 MCP 的 2D/3D/mixed 原负载和恢复通过；971 次采样完整、所属进程退出，最大增长风险 8.00 MiB，前向操作 P95 553–649 ms。');
task.implementation.remaining = [
  'Studio 有界观察两窗口中首轮通过、第二轮整树私有提交斜率 38.11/31.10 MiB 超过 30.72 MiB；第三轮按预设规则未运行，继续修复与完成三独立父进程资格。',
  '观察开销/方法等价性、其他宿主域、CPU/完整帧/输入和长期资格仍未完成；源码 mixed 控制操作 P95 接近原 1 秒目标。'];
writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n');
console.log(JSON.stringify({result: path, status: 'PARTIAL_WITH_PRESERVED_FAILURE', taskStatus: task.status}));
