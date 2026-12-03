import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const hashes = {}, historical = [];
const snapshot = 'artifacts/engine-product/N08/json-syntax-before/workspace-json-diagnostics.ts';
assert.equal(hashFile(snapshot), '4b9e8ccb789236313f97ac3366337778162687a2e63b1a214412a0e5152548b8');
function bind(p, past = false) {
  const report = read(p); hashes[resolve(p)] = hashFile(p);
  for (const [source, expected] of Object.entries({...report.hashes,...report.artifactHashes})) {
    if (hashFile(source) === expected) hashes[resolve(source)] = expected;
    else {
      assert(past && resolve(source) === resolve('studio/workspace/workspace-json-diagnostics.ts') && expected === hashFile(snapshot), source);
      hashes[resolve(snapshot)] = expected; historical.push({receipt:p,source,snapshot,sha256:expected,scope:'HISTORICAL_REVISION_ONLY'});
    }
  }
  return report;
}
function gate(p, count) {
  const report = bind(p); assert.equal(report.status,'PASS'); assert.equal(report.cases.length,count);
  for (const key of ['failures','skips','changedInputs']) assert.deepEqual(report[key],[]);
  assert(report.cases.every(c=>c.status==='PASS')); return report;
}
const syntaxPath = 'artifacts/engine-functional/N08/json-syntax-allocation/run-HtxJpv/result.json';
const syntax = gate(syntaxPath,3);
assert.equal(syntax.cases[0].details.checked,177392);
const registryPath = 'artifacts/engine-functional/R16/workspace-json-diagnostics/run-lNvq5b/result.json'; gate(registryPath,3);
const registryMethodPath = 'artifacts/engine-product/N08/json-registry-regression-7vsc641d/specialization.json';
const registryMethod = bind(registryMethodPath);
assert.equal(hashFile(registryMethod.original),registryMethod.originalSha256);
assert.equal(hashFile(registryMethod.entry),registryMethod.generatedSha256);
// Python text-mode specialization normalizes CRLF for its exact edits. File
// hashes above still bind original bytes; normalize only the reversal check.
let reversed = readFileSync(registryMethod.entry,'utf8').replaceAll('\r\n','\n');
for (const edit of [...registryMethod.edits].reverse()) { assert.equal(reversed.split(edit.after).length,2); reversed = reversed.replace(edit.after,edit.before); }
assert.equal(reversed,readFileSync(registryMethod.original,'utf8').replaceAll('\r\n','\n')); assert.equal(registryMethod.assertionsChanged,false);
const deliveryPath = 'artifacts/engine-functional/R16/public-audio2-delivery/run-D9zgpp/result.json'; gate(deliveryPath,6);
const ordinaryPath = 'artifacts/engine-functional/N08/studio-main-allocation-rate/run-bxoQ7A/result.json';
const ordinary = gate(ordinaryPath,1); assert.equal(ordinary.cases[0].details.frames,360); assert.equal(ordinary.cases[0].details.staticPixelPairs,6);
const beforePath = 'artifacts/engine-product/N08/main-allocation-rate-1nnf31v2/main-allocation-rate-analysis.json';
const afterPath = 'artifacts/engine-product/N08/main-allocation-rate-swystk4z/main-allocation-rate-analysis.json';
const before = bind(beforePath,true), after = bind(afterPath);
const ancestry = report => report.nearestMappedProductAncestors.filter(r=>r.source.includes('workspace-json-diagnostics.ts')||r.source.includes('json-byte-syntax.ts'));
const failurePath = 'artifacts/engine-product/N08/studio-complete-group-failures-y9ru60ri/result.json';
const failure = bind(failurePath);
assert.equal(failure.status,'PROVEN_NUMERIC_FAILURES_WITH_OTHER_EVIDENCE_INCOMPLETE');
const currentFailurePath = 'artifacts/engine-product/N08/studio-complete-group-failures-y0m3w39q/result.json';
const currentFailure = bind(currentFailurePath);
assert.equal(currentFailure.status,'PROVEN_NUMERIC_FAILURES_WITH_OTHER_EVIDENCE_INCOMPLETE');
const currentGapPath = 'artifacts/engine-product/N08/studio-boundary-helper-gap-77b_knz7/result.json';
const currentGap = bind(currentGapPath);
assert.equal(currentGap.status,'BOUNDARY_ONLY_HELPERS_IDENTIFIED_NOT_QUALIFIED');
const matrixPath = resolve(process.argv[2]), matrix = bind(matrixPath);
assert.deepEqual(matrix.changedInputs,[]); assert.equal(matrix.environmentStable,true);
assert.equal(currentFailure.matrix,matrixPath); assert.equal(currentGap.matrix,matrixPath);
const windows = matrix.windows.map(w=>({repetition:w.collected.repetition,collection:w.collected.status,
  numeric:w.numeric.status,cycles:w.numeric.observedResourceAndWork?.cycles,
  frames:w.numeric.observedResourceAndWork?.completedFrames,failures:w.numeric.numeric?.failures,error:w.numeric.error}));
const out = mkdtempSync(resolve('artifacts/engine-product/N08/json-syntax-progress-')), path = join(out,'result.json');
hashes[resolve(process.argv[1])] = hashFile(process.argv[1]);
hashes[resolve('docs/development/contracts/N08-JSON-SYNTAX-ALLOCATION.md')] = hashFile('docs/development/contracts/N08-JSON-SYNTAX-ALLOCATION.md');
const result = {identity:'engine-json-syntax-progress/1',status:'PARTIAL',qualification:'NOT_RUN',
  syntax:{receipt:syntaxPath,checks:syntax.cases.map(c=>({id:c.id,details:c.details}))},registry:registryPath,registrySpecialization:registryMethodPath,
  delivery:deliveryPath,ordinaryLifetime:ordinaryPath,originalFailureSupplement:failurePath,
  currentCompleteGroupFailure:currentFailurePath,currentBoundaryHelperGap:currentGapPath,
  allocationDiagnostic:{before:beforePath,after:afterPath,beforeEstimatedBytes:before.estimatedSelfBytes,afterEstimatedBytes:after.estimatedSelfBytes,
    beforeAncestry:ancestry(before),afterAncestry:ancestry(after),mapping:after.sampleTreeCoverage,unassignedSampleBytes:after.unassignedSampleBytes,
    interpretation:'Sampled allocation traffic, not retained memory or qualification. Unmapped samples remain unassigned.'},
  matrix:{path:matrixPath,status:matrix.status,windows,notRunRepetitions:matrix.notRunRepetitions},hashes,historical};
writeFileSync(path,JSON.stringify(result,null,2)+'\n');
const planPath = 'docs/development/ENGINE-PLAN.json', plan = read(planPath);
assert.equal(plan.identity,'engine-product-development/1');
function find(value) {
  if (value && typeof value==='object') {
    if(value.id==='N08-01')return value;
    for(const child of Object.values(value)){const hit=find(child);if(hit)return hit;}
  }
}
const task = find(plan); assert.equal(task.status,'IMPLEMENTING'); assert(task.acceptance.every(c=>c.status==='NOT_RUN'));
for (const evidence of ['docs/development/contracts/N08-JSON-SYNTAX-ALLOCATION.md',failurePath,currentFailurePath,currentGapPath,path.replaceAll('\\','/').replace(resolve('.').replaceAll('\\','/')+'/','')])
  if (!task.evidence.includes(evidence)) task.evidence.push(evidence);
task.implementation.completed.push('文件列表的 JSON 语法状态改为字节扫描，避免生成完整文本与对象；177392 个差分、原文件列表三项回归和真实 Studio 三生命周期 360 帧/六组像素对比通过，保留完整内容哈希和缓存失效。');
task.implementation.remaining[0] = `旧第三窗口完整 DPI 1/1.5 分组斜率 36.09/46.66 MiB 超限，原始失败保留。字节语法优化后的新矩阵首窗完成 39 周期/4680 帧和 6097 次完整采样；完整 DPI 1.5 分组私有提交斜率仍为 33.95 MiB，超过 30.72 MiB，另有三个边界独有 git/conhost 进程未进入周期采样。矩阵保持 ${matrix.status}，第二/三窗按规则未运行；继续修复实际主线程堆扩张与整树增长，并补齐辅助进程生命周期证明。证据见 ${path.replaceAll('\\','/') }。`;
writeFileSync(planPath,JSON.stringify(plan,null,2)+'\n');
console.log(JSON.stringify({result:path,status:result.status,windows}));
