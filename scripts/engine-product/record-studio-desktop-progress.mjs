import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const hashes = {}, historical = [];
const previousScript = 'artifacts/engine-product/N08/desktop-startup-method-4dyu7wpy/before-typescript-layout.py';
function bind(path, past = false) {
  const report = read(path); hashes[resolve(path)] = hashFile(path);
  for (const [source, expected] of Object.entries({ ...report.hashes, ...report.artifactHashes })) {
    if (hashFile(source) === expected) hashes[resolve(source)] = expected;
    else {
      assert(past && resolve(source) === resolve('scripts/engine-product/check-studio-desktop-startup.py'));
      assert.equal(hashFile(previousScript), expected);
      hashes[resolve(previousScript)] = expected;
      historical.push({ source, expected, snapshot: previousScript, receipt: path });
    }
  }
  return report;
}
const currentPath = resolve(process.argv[2]), current = bind(currentPath);
assert.equal(current.status, 'PASS'); assert.equal(current.cases.length, 1);
assert.equal(current.cases[0].status, 'PASS');
for (const key of ['failures','skips','changedInputs']) assert.deepEqual(current[key], []);
const details = current.cases[0].details;
assert.equal(details.cycles, 3); assert.equal(details.frames, 360); assert.equal(details.staticPixelPairs, 6);
assert.equal(details.startup.isPackaged, true);
assert.equal(details.startup.flags, '--max-semi-space-size=4');
assert.equal(details.startup.parent, details.bootstrapPid);
const failedPath = 'artifacts/engine-functional/N08/studio-desktop-startup/run-mJbd8B/result.json';
const failed = bind(failedPath, true);
assert.equal(failed.status, 'FAIL'); assert.equal(failed.cases.length, 1); assert.equal(failed.failures.length, 1);
const failureStatePath = 'artifacts/engine-product/N08/desktop-startup-workbench-c31iuyds/failure-state.json';
const state = read(failureStatePath);
assert(state.uiErrors.some(e => e.includes("Cannot find module 'typescript'")));
const preparationPath = 'artifacts/engine-product/N08/desktop-startup-method-gmaobexx/failure.json';
const preparation = read(preparationPath); assert.equal(preparation.status, 'FAIL_PREPARATION'); assert.equal(preparation.runtimeStarted, false);
for (const p of [process.argv[1],failureStatePath,preparationPath,'docs/development/contracts/N08-STUDIO-DESKTOP-STARTUP-JOURNEY.md']) hashes[resolve(p)] = hashFile(p);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-desktop-progress-')), path = join(out, 'result.json');
const result = {
  identity: 'engine-studio-desktop-startup-progress/1', status: 'PARTIAL', qualification: 'NOT_RUN',
  current: currentPath, cycles: details.cycles, frames: details.frames, staticPixelPairs: details.staticPixelPairs,
  startup: details.startup, preservedFailures: { preparation: preparationPath, missingLayoutDependency: failedPath, detail: failureStatePath },
  correction: 'Only fixture file selection and the existing packaged TypeScript dependency; product main, original workload and assertions unchanged.',
  limitations: ['Isolated test layout, not a packaged release or installation.', 'The candidate lacks the Codex vendor distribution; no Copilot acceptance.', 'Functional tree capture is rooted at Electron; native bootstrap-inclusive 100 ms numeric qualification remains NOT_RUN.', 'Human audio listening remains DEFERRED_BY_USER.'],
  hashes, historical,
};
writeFileSync(path, JSON.stringify(result, null, 2) + '\n');
const planPath = 'docs/development/ENGINE-PLAN.json', plan = read(planPath);
assert.equal(plan.identity, 'engine-product-development/1');
const task = plan.milestones.flatMap(m => m.tasks).find(t => t.id === 'N08-01');
assert.equal(task.status, 'IMPLEMENTING'); assert(task.acceptance.every(c => c.status === 'NOT_RUN'));
const evidence = relative(resolve('.'), path).replaceAll('\\','/');
for (const p of ['docs/development/contracts/N08-STUDIO-DESKTOP-STARTUP-JOURNEY.md',evidence]) if (!task.evidence.includes(p)) task.evidence.push(p);
task.implementation.completed.push('默认桌面启动布局经 release 原生程序、固定相邻 Electron 和真实打包模式完成三个 Workbench 生命周期、360 帧、六组精确像素对比及 UI/audio/原生资源回收。测试布局补齐现有 TypeScript 依赖后的结果通过，首次缺依赖失败与准备阶段目录连接问题均保留；不计作安装包、Copilot 或整树内存验收。');
task.implementation.remaining[0] = task.implementation.remaining[0].replace('仍需默认桌面布局完整 Workbench 验证及边界独有辅助进程证明', '默认桌面布局 Workbench 功能已通过；仍需边界独有辅助进程证明');
writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n');
console.log(JSON.stringify({ result: path, status: result.status, cycles: details.cycles, frames: details.frames }));
