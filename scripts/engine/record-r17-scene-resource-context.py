"""Verify scoped Scene evidence and register it without changing formal admission."""
import copy
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional'
CACHE={}
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    p=Path(p).resolve();s=p.stat();key=(str(p),s.st_size,s.st_mtime_ns)
    if key not in CACHE:
        with p.open('rb') as f:CACHE[key]=hashlib.file_digest(f,'sha256').hexdigest()
    return CACHE[key]
def ref(p):
    p=Path(p).resolve();return dict(path=p.relative_to(ROOT).as_posix(),sha256=sha(p))
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

assert len(sys.argv)==3,'workbench result and prepared.json required'
paths={
    'workbench':Path(sys.argv[1]),
    'host':BASE/'R17/scene-resource-context/run-g9AbKs/result.json',
    'projection':BASE/'R17/scene-resource-projection/run-RALZoo/result.json',
    'lifecycle':BASE/'R17/scene-resource-lifecycle/run-idJAyb/result.json',
    'inheritedComponentNavigation':BASE/'R17/mesh-source-document/run-t02IIs/result.json',
    'checks':BASE/'r17-scene-resource-context/checks-5rdpafjg/result.json',
}
checks=read(paths['checks']);log=Path(next(c['log'] for c in checks['cases'] if c['id']=='actual-dependency-guard'))
paths['dependencyGuard']=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',log.read_text(encoding='utf8')).group(1).strip())/'result.json'
records={};bindings={}
for name,path in paths.items():
    d=read(path);assert d['status']=='PASS' and not any(d.get(k) for k in ['failures','skips','changedInputs']),name
    assert d['cases'] and all(c['status']=='PASS' for c in d['cases']),name
    for field in ['hashes','artifactHashes']:
        for p,h in d.get(field,{}).items():assert sha(p)==h,(name,p);bindings[p]=h
    for c in d['cases']:
        if 'log' in c:assert sha(c['log'])==c['sha256']
    records[name]=d;bindings[str(path)]=sha(path)
    print(json.dumps(dict(verified=name,cases=len(d['cases']))),flush=True)
assert {k:len(d['cases']) for k,d in records.items()}==dict(workbench=1,host=24,projection=24,lifecycle=1,inheritedComponentNavigation=26,checks=5,dependencyGuard=4)
controlled=records['lifecycle']['cases'][0]['details'];assert len(controlled['cases'])==12 and all(c['status']=='PASS' for c in controlled['cases'])
assert len(controlled['calls'])==14
assert records['workbench']['scope']=='ACTUAL_WORKBENCH_SCENE_RESOURCES'
raw=next(p for p in records['workbench']['artifactHashes'] if p.endswith('observations.json'))
rows=read(raw);assert len(rows)==1
def verify_journey(row):
    assert row['status']=='PASS'
    for k in ['sceneGeometryReady','staleSceneModelRejected','sceneRefreshRecovered','staleComponentRejected','realUnrelatedDirtyBufferPreserved','projectCloseRetired','imageBlobReleased','sourceUnchanged']:assert row[k],k
    assert row['actualScenePixels']['silhouettes']==5 and row['actualScenePixels']['green']>500
    assert len(row['componentLocations'])==2 and len(row['locations'])==2
    assert row['locations'][0]['readonly'] and row['locations'][0]['image'] is None
    assert row['locations'][1]['decodedPixelsMatchSource']
    for location in row['locations']:assert sha(Path(row['root'])/location['path'])==location['hash']
    stopped=row['stopped'];assert stopped['graceful'] and not stopped['forced'] and stopped['exitCode']==0 and stopped['closeWitness']['teardownComplete']
    assert row['reopened']['state']=='IDLE' and row['reopened']['sessionId'] is None
    assert row['afterDiagnostic']['runtime']==row['before']['runtime']
    assert row['applicationExit']==dict(code=0,signal=None)
verify_journey(rows[0])
negatives=[]
for mode in ['missing-geometry','wrong-pixels','stale-accepted','refresh-failed','forced-exit','draft-lost']:
    r=copy.deepcopy(rows[0])
    if mode=='missing-geometry':r['sceneGeometryReady']=False
    elif mode=='wrong-pixels':r['actualScenePixels']['silhouettes']=4
    elif mode=='stale-accepted':r['staleSceneModelRejected']=False
    elif mode=='refresh-failed':r['sceneRefreshRecovered']=False
    elif mode=='forced-exit':r['stopped']['forced']=True
    else:r['realUnrelatedDirtyBufferPreserved']=False
    try:verify_journey(r)
    except AssertionError:negatives.append(mode)
    else:raise AssertionError(mode)
prepared_path=Path(sys.argv[2]);prepared=read(prepared_path)
assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
    for p,h in prepared[field].items():assert sha(p)==h,(field,p);bindings[p]=h
baseline=[]
for run,reason in [('run-UKCL3H','Actual preload has no Scene resource context port.'),('run-VaEKOx','Corrected DOM assertion observes ordinary GLB mesh missing in actual Scene viewport before production repair.')]:
    p=BASE/'R17/scene-resource-workbench'/run/'result.json';d=read(p)
    assert d['status']=='FAIL' and len(d['failures'])==1 and not d['changedInputs']
    checked=[]
    for source,frozen in d['sourceSnapshots'].items():
        if any(source.replace('\\','/').endswith(n) for n in ['Workbench.tsx','preload.ts','R17-SCENE-RESOURCE-CONTEXT-v1.json','check-r17-scene-resource-workbench.mjs']):
            assert sha(p.parent/frozen)==d['hashes'][source];checked.append(source)
    assert len(checked)==4
    baseline.append(dict(evidence=ref(p),reason=reason,frozenSourcesVerified=checked))
prior_path=BASE/'r17-mesh-upload-workbench/workbench-audit-e37s26ty/audit.json';prior=read(prior_path)
for p,h in prior['protected'].items():assert sha(p)==h
limitations=[
    'Read-only authored Scene metadata is not full project compilation, resource-byte admission or complete runtime parity. Actual GLB worker hash/decode and five real triangle silhouettes are separately verified; raw diagnostic GLB hex preview remains explicitly undecoded.',
    'Selected material DTOs preserve all ten fields and three image slots through the shared policy; this slice does not qualify every visual material combination, authored animation/socket behavior, runtime render identity or template migration.',
    'Host limits and one pending slot are boundary tests, not performance qualification. Drag lifecycle verifies no repeated IPC; no p95, memory calibration or observer overhead qualification is claimed.',
    'Scene/project/refresh stale responses are tested with the actual hook and preload under controlled metadata responses. Full Workbench verifies actual native bytes, geometry, stale model refresh, diagnostic navigation, normal exit and project reopen. Do not relabel controlled scene switching as full-app scene-switch coverage.',
    'Original 48 tasks/192 cases, formal33/48, R16 dependency and all original NOT_RUN statuses remain. Second physical audio output is DEFERRED_NOT_RUN; R16 memory qualification and R17/R18 original whole-round qualification remain unresolved.'
]
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentSceneResourceContext' not in status
out=Path(tempfile.mkdtemp(prefix='context-audit-',dir=BASE/'r17-scene-resource-context'))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
audit=dict(identity='r17-scene-resource-context-audit/1',status='SCOPED_SCENE_RESOURCE_CONTEXT_VERIFIED',contract=ref(ROOT/'docs/design/R17-SCENE-RESOURCE-CONTEXT-v1.json'),prior=ref(prior_path),
    evidence={k:ref(p) for k,p in paths.items()},prepared=ref(prepared_path),failureBaselines=baseline,
    preservedHarnessFailure=dict(evidence=ref(BASE/'R17/scene-resource-workbench/run-R2xsl1/result.json'),reason='Initial selector used a boolean instead of numeric resource count and looked for render tick on the parent rather than its canvas; corrected before production edits, original failure retained.'),
    preservedLintFailure=dict(evidence=ref(BASE/'r17-scene-resource-context/checks-ryxq5nlf/result.json'),reason='Controlled test main floating promise explicitly marked void; final checks pass.'),
    counts=dict(hostBoundaryCases=24,projectionAndReceiptCases=24,actualHookLifecycleCases=12,inheritedComponentNavigationCases=26,fullWorkbenchJourneys=1,actualMeshSilhouettes=5,actualGreenPixels=rows[0]['actualScenePixels']['green'],dependencyGuardCases=4),
    auditNegativeControls=negatives,visualInspection=dict(status='INSPECTED',geometry='Five green GLB triangles visible in actual Scene canvas; changed model shows hash error; restored model and refresh recover geometry.',source='Raw model hex, decoded image and diagnostic component focus remain distinct flows.'),
    budgetAssessment=dict(status='BOUNDS_TESTED_NOT_PERFORMANCE_QUALIFIED',source='Shared catalog1024 entries/1MiB and scene catalog256 entries reused. Dedicated reader additionally caps scene4MiB, aggregate64MiB, response2MiB, one pending request and one current context.',work='Metadata only, explicit refresh/saved scene changes; no Tick reads. Context key memoized, native semantic index built once per projection. No latency or memory threshold inferred from successful boundary reads.'),
    hashes=bindings,protected=prior['protected'],recorder=ref(Path(__file__)),limitations=limitations,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit)
entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limitations,qualification='NOT_RUN',formalAdmission=False)
status['currentSceneResourceContext']=entry;assembly['references']['sceneResourceContext']=entry
note='Scene资源上下文已局部交付：按当前Game SDK所选manifest读取资源目录，精确绑定保存场景与资源版本，异步过期结果丢弃；真实工作台显示五个GLB模型并验证变更拒绝/刷新恢复，诊断定位、未保存脚本与项目释放保持通过。宿主24、投影/回执24、实际hook生命周期12、继承组件导航26项及类型/lint/UI/依赖检查通过。此修复不代表完整编辑器/运行时一致性、所有材质/动画组合或性能资格，正式33/48不变。'
assembly['remainingWork']['functional-closure']+=' '+note
case_ids=['P88-01-C4','P89-01-C1','P89-01-C3']
for case in assembly['cases']:
    if case['id'] in case_ids:case['reconciliation']+=' '+note
status['next']='继续控制器/动态几何、内部/UI资源成本归因与原始功能/性能资格；Scene原生资源缺口已完成本范围接线，完整编辑器/运行时一致性仍按原案例验收。R16正式依赖、第二真实音频输出暂缓、数值门槛与原始案例保持，正式33/48不变。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading+newline+'\n2026-10-13 R17 Scene资源上下文：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentSceneResourceContext')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('sceneResourceContext');mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in case_ids:assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],counts=audit['counts'],formalAdmission=False)),flush=True)
