"""Bind sender attribution, immutable-label work and the separate ordinary window."""
import hashlib
import json
import pathlib
import sys
import tempfile

root=pathlib.Path.cwd()
load=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract_path='docs/development/contracts/N08-OWNED-LABEL-ADMISSION.json'
contract=load(contract_path)
before=load(contract['before'])
frozen={r['sha256']:r['snapshot'] for r in before['sources']}
hashes={}
substitutions=[]
def bind(p,h=None):
    p=str(p)
    if h is not None and sha(p)!=h:
        replacement=frozen.get(h)
        assert replacement,p
        substitutions.append(dict(source=p,snapshot=replacement,sha256=h))
        p=replacement
    actual=sha(p)
    assert h is None or actual==h,p
    hashes[p]=actual
def gate(p,count,status='PASS'):
    report=load(p)
    assert report['status']==status and report['changedInputs']==report['skips']==[]
    assert len(report['cases'])==count and all(c['status']==status for c in report['cases'])
    assert len(report['failures'])==(0 if status=='PASS' else 1)
    for file,h in {**report['hashes'],**report['artifactHashes']}.items():bind(file,h)
    bind(p)
    return report
checks=[
    ('artifacts/engine-functional/N08/owned-label-admission/run-7tIK88/result.json',3),
    ('artifacts/engine-functional/R15/worker-wire-buffer-ownership/run-HyTFvm/result.json',3),
    ('artifacts/engine-functional/N08/worker-controller-layout/run-QWZfSl/result.json',4),
    ('artifacts/engine-functional/R15/studio-controller-number-wire/run-7uh9bU/result.json',3),
]
reports=[gate(p,n) for p,n in checks]
work=reports[0]['cases'][0]['details']
assert [(r['sets'],r['iterations']) for r in work['results']]==[(768,2304),(0,768)]
assert reports[-1]['cases'][1]['details']['rejected']==2048
main_gate='artifacts/engine-functional/N08/studio-engine-profile-main-cpu/run-bjjq5c/result.json'
gate(main_gate,1)
folder=root/'artifacts/engine-product/N08/studio-engine-profile-prepared-P1sum4/capture-M7OECo'
diagnostic=load(folder/'result.json')
assert diagnostic['profileRuntime']['status']=='paused' and diagnostic['profileRuntime']['hostScheduleOverload']['tick']==28
assert diagnostic['retirement']['alive']==[] and diagnostic['exit']==dict(code=0,signal=None)
analysis=load(folder/'send-main-analysis.json')
assert analysis['statistics']['workerReplyPrepare']['maxMs']<1 and analysis['statistics']['workerPostMessage']['maxMs']<1
inference=load(folder/'send-main-clock-inference.json')
assert len(inference['anchors'])==27 and inference['uncertaintyMs']<.5
assert inference['gaps'][0]['containedSamples']==21 and inference['gaps'][0]['nodes'][0]['frame']['functionName']=='(idle)'
for record in [load(folder/'main-cpu-analysis.json'),analysis,inference]:
    for p,h in record.get('bindings',record.get('hashes',{})).items():bind(p,h)

window_gate,raw_path=sys.argv[1:]
raw=load(raw_path)
gate(window_gate,1,raw['status'])
prepared_path='artifacts/engine-product/N08/studio-engine-profile-prepared-b6EPJn/prepared.json'
prepared=load(prepared_path)
assert prepared['profile']['objects']==1198 and prepared['profile']['total']==4200
assert not any(prepared['profile'].get(k) for k in ['scheduleTimeline','queryTrace','presentationPhases'])
for p,h in {**prepared['sourceHashes'],**prepared['artifactHashes'],**prepared['projectHashes']}.items():bind(p,h)
ledger_path=pathlib.Path(raw_path).parent/'ledger.json'
ledger=load(ledger_path)['report']
assert ledger['status']==ledger['completionClock']['status']=='COMPLETE'
assert ledger['omitted']==ledger['completionClock']['omitted']==0
assert len(ledger['commits'])==len(ledger['completionClock']['commits'])
exit_receipt=raw.get('exit') if raw['status']=='PASS' else raw.get('cleanupExit')
assert exit_receipt==dict(code=0,signal=None) and not raw.get('forcedCleanup')
window=dict(gate=window_gate,raw=raw_path,status=raw['status'],progress=raw.get('progress'),commits=len(ledger['commits']),measurement=raw.get('measurement'),overload=raw.get('failedRuntime',{}).get('hostScheduleOverload'),exit=exit_receipt)
if raw['status']=='PASS':
    assert len(raw['draws']['frames'])==4200 and len(raw['negativeControls'])==12
    assert raw['retirement']['checked']>0 and raw['retirement']['alive']==[]
    window.update(retirement=raw['retirement'],negativeControls=raw['negativeControls'])
else:window['retirement']='Normal cleanup only; failed window did not reach final PID/birth or12negative controls.'
lint_path='artifacts/engine-product/N08/owned-label-lint.log'
lint=pathlib.Path(lint_path).read_text(encoding='utf8')
assert lint.count('error unicorn(no-new-array)')==2 and lint.count(': error ')==2
baseline_lint_path='artifacts/engine-product/N08/owned-label-lint-before-syntax.log'
baseline_lint=pathlib.Path(baseline_lint_path).read_text(encoding='utf8')
assert baseline_lint.count('error unicorn(no-new-array)')==2 and baseline_lint.count(': error ')==2
paths=[contract_path,contract['before'],prepared_path,raw_path,ledger_path,__file__,lint_path,baseline_lint_path,
       'artifacts/engine-product/N08/owned-label-lint-before.log','artifacts/engine-product/N08/owned-label-baseline.oxlintrc.json',
       'artifacts/engine-product/N08/owned-label-lint-new-rules.log','artifacts/engine-product/N08/owned-label-typecheck.log',
       'docs/development/contracts/N08-WORKER-SEND-TIMELINE.json',
       folder/'result.json',folder/'send-main-analysis.json',folder/'main-cpu-analysis.json',folder/'send-main-clock-inference.json']
for p in paths:bind(p)
record=dict(identity='n08-owned-label-progress/1',status='OWNED_LABEL_REUSE_IMPLEMENTED_EXACT_WORK_VERIFIED',qualification='NOT_RUN',before=contract['before'],checks=checks,exactWork=work,diagnostic=dict(gate=main_gate,runtimeStatus='paused',overloadTick=28,senderStatistics=analysis['statistics'],initialClockBracket=analysis['clock'],inference=str(folder/'send-main-clock-inference.json')),window=window,lint=dict(status='TWO_PREEXISTING_NO_NEW_ARRAY_FAILURES',newRuleChecks='PASS_WITH_ONLY_PREEXISTING_RULE_ALLOWED',baselineSyntaxOnly=baseline_lint_path,fullCurrent=lint_path),hashes=hashes,sourceSubstitutions=substitutions,limitations=[
    'Only internally allocated, frozen, value-checked label copies skip repeated generic string/duplicate/spread work. Requested sizes, caller iterators/copies, full numeric/identity/pose validation and all original memory bounds remain.',
    'Exact six-admission work counts are not timing or full-frame qualification. Current ordinary window result is independent of the sender profiler.',
    'Sender preparation and synchronous postMessage were under1ms in the diagnostic; it overloaded atTick28. Original53.9152ms profile-clock bracket remains. Source-bound27anchor inference narrows offset uncertainty below0.5ms and places21idle-labeled samples in the32.0843ms receive gap; it does not identify an OS/Electron cause.',
    'Targeted full lint still reports the same two preexisting new Array length rules. Original detached-snapshot lint also had resolution/type errors from its artifact location; a syntax-only baseline config separates the existing rules. Only the isolated rule-allowing run passes; no blanket lint pass claimed.',
    'All loads/DPI/repeats, GPU/real presentation/input and long-run qualification remain incomplete. Hearing deferred by user; heap tracing awaits actual elevated terminal. No installation/publication.'
])
out=pathlib.Path(tempfile.mkdtemp(prefix='owned-label-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json'
plan=load(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['status']=record['status']
task['implementation']['completed'].append('已证明私有不可变标签的准入复用接入普通数值路径，保留外部迭代/复制、全部数值及身份校验；实际32角色6次准入Set768→0、标签迭代2304→768且数值一致。新增及原回归13项通过，含原2048负例；保留两处原有lint规则失败。发送诊断Tick28超载，发送本身<1ms，源码区间对齐将32ms接收间隔归入V8 idle采样但未确定平台原因。当前4200原规模窗口结果'+raw['status']+'，未扩展为完整性能资格。')
task['implementation']['remaining'][0]='继续私有标签复用后的普通窗口/完整帧成本与平台接收间隔整改；保留所有原失败及未归因边界，完成全部负载/DPI/三次重复/真实呈现/输入/持续档案，保持60Hz与100ms保护。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=record['status'],window=window),ensure_ascii=True))
