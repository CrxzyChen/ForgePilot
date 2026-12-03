import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const hashes = {};
function bind(path) {
  const report = read(path);
  hashes[resolve(path)] = hashFile(path);
  for (const [source, expected] of Object.entries({ ...report.hashes, ...report.artifactHashes })) {
    assert.equal(hashFile(source), expected, source);
    hashes[resolve(source)] = expected;
  }
  return report;
}
function gate(path, count) {
  const report = bind(path);
  assert.equal(report.status, 'PASS');
  assert.equal(report.cases.length, count);
  assert(report.cases.every(c => c.status === 'PASS'));
  for (const key of ['failures', 'skips', 'changedInputs']) assert.deepEqual(report[key], []);
  return report;
}
const paths = {
  build: 'artifacts/engine-product/N08/studio-launcher-build-y9tIAj/result.json',
  mechanism: 'artifacts/engine-functional/N08/studio-startup-capacity-review/run-MKNWWo/result.json',
  lifecycle: 'artifacts/engine-functional/N08/studio-launcher-lifecycle/run-hSpmsn/result.json',
  workbench: 'artifacts/engine-functional/N08/studio-startup-workbench/run-aaWrpe/result.json',
  editor: 'artifacts/engine-functional/N08/studio-startup-editor-capacity/run-Ohmpaf/result.json',
  rust: 'artifacts/r10-architecture/rust-regression/run-wgIT6Q/result.json',
  architecture: 'artifacts/r10-architecture/P68-01/run-IC4GHV/result.json',
  delivery: 'artifacts/engine-functional/R16/public-audio2-delivery/run-XOZVmn/result.json',
};
const build = bind(paths.build);
assert.equal(build.status, 'BUILT_NOT_QUALIFIED');
assert.equal(hashFile(build.executable), build.binarySha256);
assert.equal(hashFile(build.releaseExecutable), build.releaseSha256);
assert.equal(build.installed, false); assert.equal(build.published, false);
const mechanism = gate(paths.mechanism, 2);
assert.equal(mechanism.cases[0].details.workloadRerun, false);
assert.equal(mechanism.cases[0].details.originalFailurePreserved, true);
const lifecycle = gate(paths.lifecycle, 3);
const workbench = gate(paths.workbench, 1).cases[0].details;
assert.equal(workbench.cycles, 3); assert.equal(workbench.frames, 360); assert.equal(workbench.staticPixelPairs, 6);
const editor = gate(paths.editor, 1).cases[0].details.cases;
assert.deepEqual(editor.map(c => [c.details.files, c.details.bytesPerFile]), [[1,262144],[16,131072],[2,3145728]]);
assert(editor.every(c => c.status === 'PASS' && c.details.appliedAndInverseRestored));
const rust = bind(paths.rust);
assert.equal(rust.status, 'PASS'); assert.deepEqual(rust.changedInputs, []);
assert(rust.runs.every(r => r.exit === 0));
const cases = rust.runs.flatMap(r => r.cases);
const passed = cases.filter(c => c.status === 'ok').length;
const ignored = cases.filter(c => c.status.startsWith('ignored')).length;
assert.equal(passed, 1044); assert.equal(ignored, 131); assert.equal(cases.length, passed + ignored);
gate(paths.architecture, 4); gate(paths.delivery, 6);
const contracts = ['docs/development/contracts/N08-STUDIO-STARTUP-CAPACITY.md', 'docs/development/contracts/N08-STUDIO-STARTUP-SPACE-OBSERVATION.md'];
for (const path of [process.argv[1], ...contracts, 'package.json', 'scripts/launch-studio.mjs', 'scripts/studio-startup-layout.mjs', 'scripts/package-studio-windows.mjs']) hashes[resolve(path)] = hashFile(path);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-startup-progress-'));
const path = join(out, 'result.json');
const result = {
  identity: 'engine-studio-startup-progress/1', status: 'PARTIAL', qualification: 'NOT_RUN', paths,
  mechanism: mechanism.cases.map(c => c.details), lifecycle: lifecycle.cases.map(c => c.details),
  workbench: { cycles: workbench.cycles, frames: workbench.frames, staticPixelPairs: workbench.staticPixelPairs, memoryScope: workbench.memoryScope },
  editor, visualInspection: { screenshots: ['one-inline-boundary.png','sixteen-medium-files.png','two-large-complete-files.png'], result: 'Review dialog, complete file list and diff visible in all three actual captures.' },
  rust: { passed, failed: 0, ignored, baselineCoverage: rust.baselineCoverage },
  remaining: ['Bootstrap-inclusive 100 ms whole-tree numeric collection and explicit runtime-child identity admission.', 'Boundary-only SCM helper lifecycle proof without synthetic periodic values.', 'Default desktop-layout complete ordinary Workbench journey.', 'Native MCP actual Electron control VM numeric qualification.'],
  previousFailure: 'artifacts/engine-product/N08/studio-complete-group-failures-y0m3w39q/result.json',
  previousFailurePreserved: true, installed: false, published: false, hashes,
};
writeFileSync(path, JSON.stringify(result, null, 2) + '\n');
const planPath = 'docs/development/ENGINE-PLAN.json', plan = read(planPath);
assert.equal(plan.identity, 'engine-product-development/1');
const task = plan.milestones.flatMap(m => m.tasks).find(t => t.id === 'N08-01');
assert.equal(task.status, 'IMPLEMENTING'); assert(task.acceptance.every(c => c.status === 'NOT_RUN'));
const evidence = relative(resolve('.'), path).replaceAll('\\', '/');
for (const p of [...contracts, evidence]) if (!task.evidence.includes(p)) task.evidence.push(p);
const completed = 'Studio 开发入口和 Windows 默认启动布局接入原生启动程序，在主 V8 初始化前设置 nursery 参数；真实开发/桌面布局机制、启动错误和退出传播、普通 Workbench 三生命周期 360 帧/六组像素、三种完整编辑容量场景通过。Rust 1044 通过、131 原有忽略保留。物理空间峰值不同的原始检查失败保留，并以原始捕获补充审查，不作为整树内存资格。';
if (!task.implementation.completed.includes(completed)) task.implementation.completed.push(completed);
task.implementation.remaining[0] += ` 原生启动机制已实现并完成真实功能验证（${evidence}）；新链路整树数值采集尚未运行，必须从暂停启动的原生根进程开始纳入其内存，并以 PID/出生时间/映像绑定实际 Electron 子进程；仅该已验证中间层可进入 SCM 祖先链。仍需默认桌面布局完整 Workbench 验证及边界独有辅助进程证明，不能复用旧直接 Electron 窗口宣称新入口合格。`;
writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n');
console.log(JSON.stringify({ result: path, status: result.status, rust: { passed, ignored }, qualification: result.qualification }));
