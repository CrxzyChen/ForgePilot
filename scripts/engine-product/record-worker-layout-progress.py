"""Record exact transport work, original regressions and independent window outcome."""
import hashlib
import json
import pathlib
import sys
import tempfile

root = pathlib.Path.cwd()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract_path = 'docs/development/contracts/N08-WORKER-CONTROLLER-LAYOUT.json'
contract = load(contract_path)
before = load(contract['before'])
snapshots = [r['snapshot'] for r in before['sources']]
snapshots += [str(p) for p in (root/'artifacts/engine-product/N08/worker-layout-first-failure').iterdir() if p.is_file()]
by_hash = {sha(p): p for p in snapshots}
hashes = {}
substitutions = []
def bind(p, expected=None):
    p = str(p)
    if expected is not None and sha(p) != expected:
        replacement = by_hash.get(expected)
        assert replacement, p
        substitutions.append(dict(source=p, snapshot=replacement, sha256=expected))
        p = replacement
    actual = sha(p)
    assert expected is None or actual == expected, p
    hashes[p] = actual
def gate(p, status, count, failed=0):
    report = load(p)
    assert report['status'] == status and report['changedInputs'] == report['skips'] == []
    assert len(report['cases']) == count and len(report['failures']) == failed
    assert sum(c['status'] == 'FAIL' for c in report['cases']) == failed
    assert sum(c['status'] == 'PASS' for c in report['cases']) == count-failed
    for source, h in {**report['hashes'], **report['artifactHashes']}.items(): bind(source, h)
    bind(p)
    return report

for p,h in before['hashes'].items(): bind(p,h)
checks = [
    ('artifacts/engine-functional/N08/worker-controller-layout/run-MRYPT5/result.json',4),
    ('artifacts/engine-functional/R15/worker-wire-buffer-ownership/run-wm37jZ/result.json',3),
    ('artifacts/engine-functional/R15/studio-worker-controller-wire/run-n1PALD/result.json',2),
]
reports = [gate(p,'PASS',count) for p,count in checks]
work = reports[0]['cases'][0]['details']
assert work['actors']==32 and work['fullValuesEqual'] and work['omittedRepeatedControllerMetadataBytes']==112397
failures = ['artifacts/engine-functional/N08/worker-controller-layout/run-zcZWlw/result.json','artifacts/engine-functional/N08/worker-controller-layout/run-3wVl2i/result.json']
for p in failures: gate(p,'FAIL',4,1)
window_gate, raw_path = sys.argv[1:]
raw = load(raw_path)
assert raw['status'] in ['PASS','FAIL']
gate(window_gate,raw['status'],1,0 if raw['status']=='PASS' else 1)
prepared_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-VIdjww/prepared.json'
prepared = load(prepared_path)
assert prepared['profile']['objects']==1198 and prepared['profile']['total']==4200
assert not any(prepared['profile'].get(k) for k in ['scheduleTimeline','queryTrace','presentationPhases'])
for p,h in {**prepared['sourceHashes'],**prepared['artifactHashes'],**prepared['projectHashes']}.items(): bind(p,h)
ledger_path = pathlib.Path(raw_path).parent/'ledger.json'
ledger = load(ledger_path)['report']
assert ledger['status']==ledger['completionClock']['status']=='COMPLETE'
assert ledger['omitted']==ledger['completionClock']['omitted']==0
assert len(ledger['commits'])==len(ledger['completionClock']['commits'])
exit_receipt=raw.get('exit') if raw['status']=='PASS' else raw.get('cleanupExit')
assert exit_receipt==dict(code=0,signal=None) and not raw.get('forcedCleanup')
window=dict(gate=window_gate,raw=raw_path,status=raw['status'],commits=len(ledger['commits']),progress=raw.get('progress'),measurement=raw.get('measurement'),overload=raw.get('failedRuntime',{}).get('hostScheduleOverload'),exit=exit_receipt)
if raw['status']=='PASS':
    assert len(raw['draws']['frames'])==4200 and len(raw['negativeControls'])==12
    assert raw['retirement']['checked']>0 and raw['retirement']['alive']==[]
    window.update(retirement=raw['retirement'],negativeControls=raw['negativeControls'])
else:
    window['retirement']='Normal cleanup only; failed window did not reach final PID/birth checks or12negative controls.'
for p in [contract_path,contract['before'],prepared_path,raw_path,ledger_path,__file__,*snapshots,
          'artifacts/engine-product/N08/worker-layout-typecheck.log','artifacts/engine-product/N08/worker-layout-typecheck-corrected.log',
          'artifacts/engine-product/N08/worker-layout-lint.log','artifacts/engine-product/N08/worker-layout-lint-corrected.log']:
    bind(p)
record=dict(identity='n08-worker-controller-layout-progress/1',status='WORKER_LAYOUT_REUSE_IMPLEMENTED_EXACT_TRANSPORT_VERIFIED',qualification='NOT_RUN',before=contract['before'],diagnostics=before['diagnostics'],checks=checks,exactWork=work,initialFailures=failures,window=window,sourceSubstitutions=substitutions,hashes=hashes,limitations=[
    'Only same-layout private controller metadata is omitted. All numeric buffers still transfer and undergo complete original admission. One256KiB bounded layout per side; changed identity/layout is full, cleanup clears, no numeric history.',
    '112397bytes is UTF8 JSON metadata representation work, not measured V8 structured-clone heap bytes or window speed. Ordinary window separately reports actual outcome; no unique-cause claim.',
    'Both causal diagnostic windows overloaded atTicks39and246. Intervals overlap and include scheduling delay. They are not CPU or qualification evidence.',
    'First two new test attempts used inadmissible catalog paths; fixtures corrected to existing animations/ rule without weakening validation. First typecheck required explicit never-return function declaration for narrowing. Diagnostic adapter dynamic Function creation replaced with source-bound generated module import after lint rejection; original code and failures preserved.',
    'All profile/DPI/repeats, complete GPU/OS presentation, input latency and sustained qualification remain incomplete. Hearing is user-deferred; heap tracing awaits an actually elevated terminal. No install/publication.'
])
out=pathlib.Path(tempfile.mkdtemp(prefix='worker-layout-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json'
plan=load(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['status']=record['status']
task['implementation']['completed'].append('Worker→主进程普通发送路径接入单份256KiB上限控制器布局复用；实际32角色初末帧值完全一致、每次省去112397字节JSON表示的重复元数据，保留全部数值校验与失败原子性。新增4项及原传输5项通过；因果诊断Tick39/246超载、初始夹具/类型/lint失败均保留。当前原规模4200窗口结果'+raw['status']+'，未扩展为完整帧资格。')
task['implementation']['remaining'][0]='继续当前Worker布局复用普通窗口与完整帧成本整改；保留原超载/呈现失败，完成全部负载/DPI/三次重复/真实呈现/输入/持续档案。保持60Hz、100ms保护、完整输出校验及原预算。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=record['status'],window=window),ensure_ascii=True))
