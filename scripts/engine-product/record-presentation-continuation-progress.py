"""Bind final scheduling behavior, all retained failures and ordinary results."""
import hashlib
import json
import pathlib
import sys
import tempfile

root=pathlib.Path.cwd()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
hashes={};archived={}
def key(p):return str(pathlib.Path(p).resolve()).lower()
def include(p):hashes[str(p)]=sha(p)
contracts=['docs/development/contracts/N08-PRESENTATION-CONTINUATION.json','docs/development/contracts/N08-PRESENTATION-CONTINUATION-REFINEMENT.json','docs/development/contracts/N08-PRESENTATION-CONTINUATION-COLD-BOUNDARY.json']
for p in contracts:
    c=read(p);include(p);include(c['before'])
    for row in read(c['before'])['sources']:
        assert sha(row['snapshot'])==row['sha256']
        archived[key(row['source']),row['sha256']]=row['snapshot'];include(row['snapshot'])
analysis_script='scripts/engine-product/analyze-presentation-continuation-timeline.mjs'
analysis_old='artifacts/engine-product/N08/presentation-continuation-first-bvq91z1r/analyze-presentation-continuation-timeline.mjs'
archived[key(analysis_script),sha(analysis_old)]=analysis_old;include(analysis_old)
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
def timeline(path,analysis_path):
    g=gate(path,1);a=read(analysis_path);bind(a['bindings']);include(analysis_path)
    raw_paths=[p for p in g['artifactHashes'] if pathlib.Path(p).name=='result.json' and pathlib.Path(p).parent.name.startswith('capture-')];assert len(raw_paths)==1
    raw=read(raw_paths[0]);assert raw['measurement']['status']=='TIMELINE_CAPTURED'
    assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
    assert len(a['negativeControls'])==7
    return dict(gate=path,analysis=analysis_path,measurement=raw['measurement'],retirement=raw['retirement'],
        metrics={k:a[k] for k in ['rows','candidates','completed','firstPollReady','submitToFirstPollMs','submitToValidationMs','validationMs','rafStepsToFirstPoll','drawCpuMs','pendingDraws']},
        preparation={k:a[k] for k in ['preparationCallbacks','preparationCpuMs','completedFrameCpuMs','unattributedCpuMs','firstPollInPreparation'] if k in a},unfinished=a['unfinished'])
before=timeline('artifacts/engine-functional/N08/presentation-fence-timeline/run-0rKYQY/result.json','artifacts/engine-product/N08/studio-engine-profile-prepared-2QYfq6/capture-yjdJBT/presentation-fence-analysis.json')
first=timeline('artifacts/engine-functional/N08/presentation-continuation-timeline/run-3pG2lf/result.json','artifacts/engine-product/N08/studio-engine-profile-prepared-BmmNeF/capture-u8ayfW/presentation-continuation-analysis.json')
final=timeline('artifacts/engine-functional/N08/presentation-continuation-timeline/run-KmLAGc/result.json','artifacts/engine-product/N08/studio-engine-profile-prepared-SsD5EM/capture-jszuCY/presentation-continuation-analysis.json')
assert final['metrics']['completed']==164 and final['unfinished']==[]
assert final['preparation']['preparationCallbacks']==45 and final['preparation']['firstPollInPreparation']==14
assert final['measurement']['commits']==913 and final['measurement']['runtimeStatus']=='running'
scheduler_path='artifacts/engine-functional/N08/presentation-scheduler/run-w3CLRR/result.json';gate(scheduler_path,3)
overlap_path='artifacts/engine-functional/R15/studio-controller-prewarm/run-0cehlh/result.json';overlap=gate(overlap_path,2)
browser=gate(overlap['cases'][0]['details']['path'],1)
assert browser['cases'][0]['details']['actualNormalFrames']==20
assert overlap['cases'][1]['details']['wholeFrameReferencesExact']
for row in browser['cases'][0]['details']['reports']:
    p=row['probe'];assert p['unchangedComposedFrames']==9 and p['inputDispatches']>=10 and p['readbacksBeforeReady']==p['blockingWaits']==p['ownedSyncs']==0 and p['errors']==[]
pool=gate('artifacts/engine-functional/R15/controller-async-pool/run-kPrpf1/result.json',1)
assert len(pool['cases'][0]['details']['cases'])==10 and pool['cases'][0]['details']['ownedAfterClose']==0
gate('artifacts/r10-architecture/P68-01/run-DbStRq/result.json',4)
failed_overlap_path='artifacts/engine-functional/R15/studio-controller-prewarm/run-ZjbybE/result.json'
failed_overlap=gate(failed_overlap_path,2,'FAIL')
failed_browser_path='artifacts/engine-functional/R15/controller-async-viewport/run-bGyCIH/result.json';gate(failed_browser_path,1,'FAIL')
diagnostic_path='artifacts/engine-product/N08/preparation-failure-diagnostic-DLYock/probe/studio-failure.json';d=read(diagnostic_path)
assert d['status']=='FAIL' and 'NATIVE_CONTROLLER_VIEWPORT_REQUEST_INVALID' in d['error']
for directory in ['preparation-failure-diagnostic-79frSc','preparation-failure-diagnostic-DLYock']:
    folder=root/'artifacts/engine-product/N08'/directory
    for p in folder.rglob('*'):
        if p.is_file() and 'user-data' not in p.parts:include(p)
for name in ['presentation-fence-prepare-first','presentation-fence-prepare','presentation-fence-capture','presentation-fence-analysis',
    'presentation-continuation-capture','presentation-continuation-analysis','presentation-continuation-cold-fixed-capture','presentation-continuation-cold-fixed-analysis',
    'presentation-continuation-overlap','presentation-continuation-overlap-final','presentation-continuation-typecheck-cold-fixed','presentation-continuation-lint-current',
    'presentation-continuation-pool','presentation-continuation-guard-current','presentation-scheduler-check-current','preparation-failure-diagnostic','preparation-failure-diagnostic-final','presentation-continuation-ordinary']:
    include(root/f'artifacts/engine-product/N08/{name}.log')
include('artifacts/engine-product/N08/fence-timeline-build-adapter-PRESERVED-FIRST.mjs')
include('docs/development/contracts/N08-PRESENTATION-FENCE-TIMELINE.json');include('docs/development/contracts/N08-PRESENTATION-CONTINUATION-TIMELINE.json')
assert len(sys.argv)>1,'Supply every final-source ordinary attempt'
windows=[]
for path in sys.argv[1:]:
    g=gate(path,1,read(path)['status']);raw_paths=[p for p in g['artifactHashes'] if pathlib.Path(p).name=='result.json' and pathlib.Path(p).parent.name.startswith('capture-')];assert len(raw_paths)==1
    raw_path=pathlib.Path(raw_paths[0]);raw=read(raw_path);ledger=read(raw_path.parent/'ledger.json')['report']
    assert ledger['status']==ledger['completionClock']['status']=='COMPLETE' and ledger['omitted']==ledger['completionClock']['omitted']==0
    terminal=raw.get('exit') if raw['status']=='PASS' else raw.get('cleanupExit');assert terminal==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    if raw['status']=='PASS':assert raw['retirement']==dict(checked=13,alive=[]) and len(raw['negativeControls'])==12
    windows.append(dict(gate=path,raw=str(raw_path),status=raw['status'],measurement=raw.get('measurement'),progress=raw.get('progress'),overload=raw.get('failedRuntime',{}).get('hostScheduleOverload'),commits=len(ledger['commits']),omitted=0,normalExit=terminal,retirement=raw.get('retirement'),negativeControls=raw.get('negativeControls')))
include(__file__)
record=dict(identity='n08-presentation-continuation-progress/1',status='BOUNDED_EXISTING_CANDIDATE_CONTINUATION_VERIFIED',qualification='NOT_RUN',
    implementation='Existing controller candidates may advance by at most two inter-RAF preparation tasks. The first yields to an event-loop task; second waits4ms. A private generator barrier keeps clears/draw/overlay/publication in RAF. Continuation permission is granted by compatible ordinary RAF admission; cold start remains RAF-only until a validated picture exists. Same shaders, full validation, timeout, ownership and authoritative60Hz/100ms remain.',
    timelines=dict(before=before,firstAttempt=first,final=final),ordinaryWindows=windows,
    checks=dict(scheduler=scheduler_path,overlap=overlap_path,actualViewportFrames=20,exactOverlappingPictures=True,poolCases=10,typecheck='PASS',lint='PASS',architecture=4),
    retainedFailures=dict(coldOverlap=failed_overlap_path,coldBrowser=failed_browser_path,diagnostic=diagnostic_path,
        firstDiagnostic='Malformed nested Windows log path in diagnostic-only helper caused a main-process logging failure. Its four owned Electron PID/birth identities were recorded and force-retired; no ordinary acceptance claimed. Corrected diagnostic retained the first Pending surfaced as failure:NATIVE_CONTROLLER_VIEWPORT_REQUEST_INVALID status.',
        firstTimeline='Original-input epoch comparison incorrectly canceled three compatible candidates. The first report cannot distinguish cancellation from capture-end waits; its unfinished records are preserved. Final admission uses current continuation permission and reports zero unfinished candidates.',
        firstBuild='Diagnostic wrapper initially failed JavaScript string quoting before build; original script and error log retained.'),
    limitations=['Final short trace includes45preparation tasks in aggregate completed-frame CPU. P95 about20.1ms remains above the16.7ms target; no performance acceptance follows.',
        'Only14of164first polls occurred in preparation. Before/after traces have different durations before overload and are not paired timing trials; no unique GPU/scheduler cause or speedup claim.',
        'Native commit cadence, CPU preparation/draw callbacks, GPU availability and actual OS/compositor/physical-input measurements remain distinct. Ordinary callback CPU alone excludes preparation tasks.',
        'Listening, actual elevated terminal/heap sampling and other device deferrals remain. No installation/publication or user-client replacement.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('presentation-continuation-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='presentation-continuation-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('普通视口加入已有GPU候选的有界帧间续跑，每RAF间最多两次任务，完整校验后仍由RAF统一清屏/绘制/发布；冷启动保持原路径。修正并保留首次相容候选取消和冷启动状态回归，两种上下文20个原始视口场景、重叠121/135Tick完整画面像素、10项GPU池输出/故障和调度取消上限检查通过。最终15秒记录913提交、164候选完整校验与45次准备任务；合计CPU P95仍约20.1ms，普通窗口结果全部保留，不记性能达标。')
task['implementation']['remaining'][0]='继续解决普通入口积压与完成帧成本：有界续跑最终仅14/164候选首次在准备任务检查，合计CPU P95仍约20.1ms；需定位频繁内容/效果重建和实际发布/呈现工作，不能仅凭RAF回调耗时或单次窗口通过验收。保持完整候选、冷启动/重叠画面/输入与生命周期规则及60Hz/100ms预算，继续全部负载/DPI/重复/真实呈现/输入/长期资格；听音、管理员堆采样与设备待验收保留。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes),windows=[dict(status=w['status'],commits=w['commits'],overload=w['overload']) for w in windows]),ensure_ascii=True))
