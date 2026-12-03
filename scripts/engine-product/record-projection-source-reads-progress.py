"""Bind exact eliminated projection reads and preserve ordinary failures."""
import concurrent.futures
import functools
import hashlib
import json
import os
import pathlib
import statistics
import tempfile

root=pathlib.Path.cwd();read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
key=lambda p:os.path.normcase(os.path.abspath(p))
@functools.lru_cache(maxsize=None)
def digest(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
sha=lambda p:digest(key(p));hashes={};archives={}
def include(p):hashes[str(p)]=sha(p)
before=root/'artifacts/engine-product/N08/projection-read-before-a797lcll/result.json'
for r in read(before)['sources']:
    assert sha(r['snapshot'])==r['sha256'];archives[(key(r['source']),r['sha256'])]=r['snapshot'];include(r['snapshot'])
include(before)
first=root/'artifacts/engine-product/N08/check-projection-source-reads-first.mjs'
archives[(key(root/'scripts/engine-product/check-projection-source-reads.mjs'),sha(first))]=str(first);include(first)
def bind(mapping):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(sha,[p for p in mapping if pathlib.Path(p).exists()]))
    for p,h in mapping.items():
        if pathlib.Path(p).exists() and sha(p)==h:include(p)
        else:
            archived=archives.get((key(p),h));assert archived and sha(archived)==h,(p,h);include(archived)
previous='artifacts/engine-product/N08/dynamic-native-trace-progress-ybe_pkpv/result.json'
prior=read(previous);bind(prior['hashes']);include(previous)
gates=[]
for task,run,statuses in [
    ('projection-source-reads','run-q3m9Rp',['FAIL','PASS','PASS']),
    ('projection-source-reads','run-qaThE9',['PASS']*3),
    ('input-composed-marker','run-fVUHch',['FAIL']),
    ('input-composed-marker','run-kkLFPb',['FAIL']),
]:
    path=root/f'artifacts/engine-functional/N08/{task}/{run}/result.json';g=read(path)
    assert [c['status'] for c in g['cases']]==statuses and g['skips']==g['changedInputs']==[]
    assert len(g['failures'])==statuses.count('FAIL')
    bind(g['hashes']);bind(g.get('artifactHashes',{}));include(path)
    gates.append(dict(path=str(path),status=g['status'],cases=g['cases']))
details=gates[1]['cases'][0]['details']
assert details['typeReads']==[70138,12538] and details['readWork'][1]['dynamicReads']==57600
assert [r['metadataWrites'] for r in details['readWork']]==[68940,0]
assert gates[1]['cases'][1]['details']['comparisons']==21 and gates[1]['cases'][1]['details']['sourceFailures']==5
regression=root/'artifacts/r10-native-render-work-v1/run-iXcZfo/result.json';r=read(regression)
assert r['correctness']=='PASS' and r['structuralAndRecovery'] and r['directAndWorkerRestore'] and r['stableOrderComparedEntries']==16384
bind({s['path']:s['sha256'] for s in r['sources']});include(regression)
windows=[]
for folder in ['capture-fIrNHQ','capture-WGlJ7h']:
    path=root/'artifacts/engine-product/N08/input-composed-marker-prepared-7o4Qyo'/folder
    r=read(path/'result.json');w=read(path/'cold-worker-analysis.json');n=read(path/'dynamic-native-analysis.json')
    assert r['status']=='FAIL' and r['inputs']==[] and r['cleanupExit']==dict(code=0,signal=None) and not r.get('forcedCleanup')
    assert len(w['negativeControls'])==5
    assert n['records']==(0 if folder=='capture-fIrNHQ' else 74)
    assert len(n['negativeControls'])==(0 if n['records']==0 else 5)
    bind(n['hashes']);include(path/'dynamic-native-analysis.json')
    selected=[v for v in w['pairs'] if 121<=v['tick']<=130]
    windows.append(dict(path=str(path/'result.json'),overload=r['failedRuntime']['hostScheduleOverload'],nativeRecords=n['records'],nativeSummary=n['summary'],workerDynamicMedian={k:statistics.median(v[k] for v in selected) for k in ['requestMs','projectionMs','poseCompletionMs','mainReplyMs','publishMs','permitMs']} if selected else None))
for name in ['studio-engine-profile-prepared-XFLa2x','input-composed-marker-prepared-7o4Qyo']:
    path=root/f'artifacts/engine-product/N08/{name}/prepared.json';r=read(path)
    for field in ['sourceHashes','artifactHashes','projectHashes']:bind(r[field])
    include(path)
for p in (root/'artifacts/engine-product/N08').glob('projection-read-*.log'):include(p)
for name in ['types','lint-final']:
    assert not (root/f'artifacts/engine-product/N08/projection-read-{name}.log').read_text(encoding='utf8').strip()
for p in ['scripts/engine-product/check-projection-source-reads.mjs','docs/development/contracts/N08-PROJECTION-SOURCE-READS.json',
    'studio/workspace/runtime-control-service.ts','studio/runtime-host/native-host-scheduler.ts']:
    include(root/p)
include(__file__)
record=dict(identity='n08-projection-source-reads-progress/1',status='WORK_REDUCTION_IMPLEMENTED_ORDINARY_QUALIFICATION_FAILED',qualification='NOT_RUN',previous=previous,
    gates=gates,regression=str(regression),windows=windows,supersededMutableArtifacts=prior['supersededMutableArtifacts'],
    findings='Moved componentTypes enumeration behind the already admitted dynamic mesh branch and reused private metadata only when all overwritten fields match. Actual450Tick/451complete state-render-audio-UI comparison:70138to12538type reads,exactly57600dynamic branch calls removed;68940to0metadata writes on this unchanged-metadata fixture. Existing sort/changed-row assertions retained,21boundary comparisons include rename and signed-zero order,5source failures/recoveries and fresh owner checks pass. Ordinary unchanged windows failTick22and137;zero input samples. Last Tick121..130 projection2.77155ms,posecompletion2.20625ms,mainreply2.2897ms,publish2.89445ms,permit20.0645ms; previous same slice projection2.6056ms,permit19.4709ms. No stable end-to-end benefit established by sequential noisy samples.',
    failures=['Initial diagnostic Proxy counted constructor reads only because later update receives the real world. Preserved run-q3m9Rp and wrapper source; full comparisons and boundary cases passed,exact read assertion failed0versus57600. Fixed instrumentation at both exact componentTypes call sites without changing worlds or production semantics; original exact equality assertion then passes.',
      'Both ordinary600warmup120input captures retain the100ms guard and full workload;first never reached native trace window,second has37native pairs. No fabricated input or missing-tail samples.'],
    next='Continue N08-02. In addition to native simulation/pose and remaining JS admission costs, inspect the measured serialized permit critical path: RuntimeControlService scheduler callback awaits #advance through #emit/#publish; NativeHostScheduler sends complete only after that promise resolves. This is code inspection,not a proven scheduling fix. Any overlap change must first freeze ordered commits,publication backlog limits,pause/save/failure/lifecycle behavior and retain shared native scheduling/budgets; do not merely acknowledge unvalidated work or skip publications.',
    limitations=['Exact reduced work does not establish60Hz,full-frame,input,GPUorOS-present qualification. Dynamic timings include bounded native stderr instrumentation.',
      'Inherited historical debug Player binary supersession remains explicit;no new claim of verification for the missing older bytes.',
      'Listening remains user-deferred;actual elevated heap terminal unavailable. No install/publication/client replacement.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('projection-source-reads-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='projection-source-reads-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('减少Worker投影重复分配：450Tick完整状态/画面/音频/UI一致，组件类型枚举70138→12538，恰好减少57600次动态分支枚举；不变元数据写入68940→0。新增重命名/负零排序对照后21项边界比较、5项失败恢复及原有渲染回归通过。初次计数代理漏掉后续实际world调用的失败保留，改用源码调用点计数后原精确断言通过。普通窗口仍在Tick22/137过载，不能据工作量减少宣称性能达标。')
task['implementation']['remaining'][0]='继续N08-02整改，当前run-kkLFPb在Tick137过载：Tick121–130投影2.77155ms、姿态完成2.20625ms、主进程准入2.2897ms、发布2.89445ms、整体20.0645ms，无输入样本。已减少57600次类型枚举和68940次元数据重建，但无稳定端到端收益。除模拟/姿态与准入热点外，检查调度确认等待主进程发布的串行路径；任何并行化须先冻结提交顺序、发布积压、暂停/保存/失败/退出边界，不得确认未验证工作、漏发布或修改既定预算。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes)),ensure_ascii=True))
