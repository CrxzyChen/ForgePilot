"""Record mounted scheduling ownership and retained ordinary/timeline failures."""
import hashlib
import json
import pathlib
import sys
import tempfile

root=pathlib.Path.cwd()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
hashes={};archived={}
key=lambda p:str(pathlib.Path(p).resolve()).lower()
def include(p):hashes[str(p)]=sha(p)
for p in ['docs/development/contracts/N08-VIEWPORT-SCHEDULER-OWNER.json','docs/development/contracts/N08-VIEWPORT-CONTINUATION-OWNER.json']:
    c=read(p);include(p);include(c['before'])
    for row in read(c['before'])['sources']:
        assert sha(row['snapshot'])==row['sha256']
        archived[key(row['source']),row['sha256']]=row['snapshot'];include(row['snapshot'])
def bind(mapping):
    for p,h in mapping.items():
        if sha(p)==h:include(p)
        else:
            snapshot=archived.get((key(p),h));assert snapshot,p
            assert sha(snapshot)==h;include(snapshot)
def gate(path,count,status='PASS'):
    g=read(path);assert g['status']==status and len(g['cases'])==count
    assert g['skips']==g['changedInputs']==[]
    assert len(g['failures'])==sum(c['status']=='FAIL' for c in g['cases'])
    if status=='PASS':assert g['failures']==[]
    bind(g['hashes']);bind(g.get('artifactHashes',{}));include(path);return g
def raw_for(g):
    paths=[p for p in g['artifactHashes'] if pathlib.Path(p).name=='result.json' and pathlib.Path(p).parent.name.startswith('capture-')]
    assert len(paths)==1
    return pathlib.Path(paths[0]),read(paths[0])
def timeline(path,analysis_path):
    g=gate(path,1);a=read(analysis_path);bind(a['bindings']);include(analysis_path)
    raw_path,raw=raw_for(g);ledger=read(raw_path.parent/'ledger.json')['report']
    assert raw['measurement']['status']=='TIMELINE_CAPTURED' and len(a['negativeControls'])==7
    assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
    assert ledger['status']==ledger['completionClock']['status']=='COMPLETE' and ledger['omitted']==ledger['completionClock']['omitted']==0
    assert a['unfinished']==[] and a['unattributedCpuMs']==0
    return dict(gate=path,analysis=analysis_path,measurement=raw['measurement'],retirement=raw['retirement'],
        metrics={k:a[k] for k in ['schedulerWork','candidates','completed','firstPollReady','firstPollInPreparation','submitToFirstPollMs','submitToValidationMs','validationMs','rafStepsToFirstPoll','drawCpuMs','preparationCallbacks','preparationCpuMs','completedFrameCpuMs','pendingDraws']})
first=timeline('artifacts/engine-functional/N08/viewport-scheduler-owner-timeline/run-U2HALm/result.json','artifacts/engine-product/N08/studio-engine-profile-prepared-OVK1zz/capture-nG5lwZ/viewport-scheduler-owner-analysis.json')
final=timeline('artifacts/engine-functional/N08/viewport-scheduler-owner-timeline/run-sVRQak/result.json','artifacts/engine-product/N08/studio-engine-profile-prepared-Xqb0gi/capture-v5KaIn/viewport-scheduler-owner-analysis.json')
assert first['metrics']['schedulerWork']==dict(created=0,installed=141,uninstalled=141,cancelFrame=0,cancelTask=0)
assert final['metrics']['schedulerWork']==dict(created=0,installed=248,uninstalled=248,cancelFrame=0,cancelTask=22)
assert final['metrics']['completed']==final['metrics']['firstPollInPreparation']==49
assert final['metrics']['preparationCallbacks']==113
assert first['measurement']['runtimeStatus']==final['measurement']['runtimeStatus']=='paused'
assert first['measurement']['commits']==146 and final['measurement']['commits']==258
owner_path=sys.argv[1];owner=gate(owner_path,2)
assert owner['cases'][0]['details']['contentInstalls']==602 and owner['cases'][0]['details']['staleCallbackCalls']==0
assert owner['cases'][1]['details']['distinctEmptyOwnerTokens']
gate('artifacts/engine-functional/N08/presentation-scheduler/run-jatb1d/result.json',3)
gate('artifacts/engine-functional/R16/viewport-frame-source-unit/run-ZTqTGE/result.json',3)
overlap_path='artifacts/engine-functional/R15/studio-controller-prewarm/run-oAVJZm/result.json';overlap=gate(overlap_path,2)
browser=gate(overlap['cases'][0]['details']['path'],1)
assert browser['cases'][0]['details']['actualNormalFrames']==20
assert overlap['cases'][1]['details']['wholeFrameReferencesExact']
device_path='artifacts/engine-functional/N08/viewport-owner-device/run-yZBkYR/result.json';device=gate(device_path,2)
for case in device['cases']:
    d=case['details'];assert d['devicePixelsIdentical'] and d['trackedAfterClose']==0
    p=d['probe'];assert p['ownedSyncs']==p['blockingWaits']==p['readbacksBeforeReady']==0 and p['errors']==[]
gate('artifacts/r10-architecture/P68-01/run-YqkadG/result.json',4)
for name in ['viewport-scheduler-owner-check','viewport-scheduler-owner-browser','viewport-scheduler-owner-trace-capture','viewport-scheduler-owner-trace-analysis','viewport-scheduler-owner-ordinary',
    'viewport-continuation-owner-check','viewport-continuation-owner-browser','viewport-continuation-owner-typecheck','viewport-continuation-owner-lint',
    'viewport-continuation-owner-original-scheduler','viewport-continuation-owner-guard','viewport-continuation-owner-device','viewport-continuation-owner-device-lint',
    'viewport-continuation-owner-trace-capture','viewport-continuation-owner-trace-analysis','viewport-continuation-owner-ordinary']:
    include(root/f'artifacts/engine-product/N08/{name}.log')
include('docs/development/contracts/N08-VIEWPORT-SCHEDULER-OWNER-TIMELINE.json')
include('artifacts/engine-product/N08/presentation-continuation-progress-oe0s1a7l/result.json')
assert len(sys.argv)>=3,'Owner gate and every final ordinary attempt are required'
windows=[]
for path in ['artifacts/engine-functional/N08/studio-engine-profile-window/run-4biHDE/result.json',*sys.argv[2:]]:
    g=gate(path,1,read(path)['status']);raw_path,raw=raw_for(g);ledger=read(raw_path.parent/'ledger.json')['report']
    assert ledger['status']==ledger['completionClock']['status']=='COMPLETE' and ledger['omitted']==ledger['completionClock']['omitted']==0
    terminal=raw.get('exit') if raw['status']=='PASS' else raw.get('cleanupExit');assert terminal==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    if raw['status']=='PASS':assert raw['retirement']==dict(checked=13,alive=[]) and len(raw['negativeControls'])==12
    windows.append(dict(gate=path,raw=str(raw_path),status=raw['status'],measurement=raw.get('measurement'),progress=raw.get('progress'),overload=raw.get('failedRuntime',{}).get('hostScheduleOverload'),commits=len(ledger['commits']),omitted=0,normalExit=terminal,retirement=raw.get('retirement'),negativeControls=raw.get('negativeControls')))
include(__file__)
record=dict(identity='n08-viewport-owner-progress/1',status='MOUNTED_SCHEDULER_AND_CANDIDATE_OWNER_VERIFIED',qualification='NOT_RUN',
    implementation='One scheduler lives with the mounted viewport; committed effects replace only callbacks. Queued RAF/task dispatch uses the latest callback, no stale cleanup can remove a newer owner. Each mount has an empty private token; only that owner may advance its existing detached candidate. Preparation reads no newer resource closures, starts no candidate and crosses no draw-ready barrier. Current-content/resource/scope checks and publication remain on RAF, cold start retains original behavior.',
    timelines=dict(callbackOwnerOnly=first,mountedCandidateOwner=final),ordinaryWindows=windows,
    checks=dict(owner=owner_path,scheduler=3,frameSource=3,originalBrowserFrames=20,overlappingWholeFramePixels=True,device=device_path,actualDeviceContexts=2,typecheck='PASS',lint='PASS',architecture=4),
    limitations=['Initial owner-only implementation eliminated scheduler recreation but30of36preparation tasks returned idle because of content/epoch guards. Its overload and ordinary failure remain bound; the refinement uses the candidate mounted-owner identity.',
        'Final trace has49/49first polls in preparation, but48first polls were not ready. Submission-to-validation P95 remains about30.9ms and completed preparation+draw CPU P95 about21.4ms. This is not a performance win or full-frame acceptance.',
        'Final22queued task cancellations remain explicit; the scheduler cancels outstanding tasks at RAF/teardown. No queued RAF cancellation or scheduler creation occurred during248content replacements.',
        'Both instrumented runtime overloads and all ordinary attempts are preserved. Diagnostic collection PASS is not runtime performance PASS, and early ordinary cleanup does not prove final13PID/12corruption acceptance.',
        'V8/CPU callback intervals, zero-timeout GPU readiness and OS/compositor/input timing remain distinct. Hearing, actual administrator terminal/heap sampling and other device deferrals remain pending.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('viewport-owner-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='viewport-owner-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('视口调度器改为挂载期间复用，提交内容仅替换回调；候选续跑改用不含回调/资源引用的私有挂载所有者标识。602次替换、过期清理/退役与原帧源/调度检查通过，原两种上下文20帧和重叠完整像素、两种上下文缩放/真实设备恢复像素与零资源释放通过。最终短测248次内容替换无调度器重建或RAF取消，49/49候选首检发生在准备任务，但多数未就绪，合计CPU P95约21.4ms且仍积压；全部中间与普通窗口失败保留，未计性能验收。')
task['implementation']['remaining'][0]='继续定位普通入口积压和GPU候选提交/完成流水线：现已消除内容更新导致的调度器重建与续跑阻断，但49次首检仅1次就绪，提交至校验P95约30.9ms、合计CPU约21.4ms仍未达标。区分候选何时开始、GPU实际等待和渲染/发布成本，保持完整验证、冷启动/重叠画面/设备所有权与60Hz/100ms；完成全部负载/DPI/重复/真实呈现/输入/长期资格，保留听音、管理员堆采样和设备待验收。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes),windows=[dict(status=w['status'],commits=w['commits'],overload=w['overload']) for w in windows]),ensure_ascii=True))
