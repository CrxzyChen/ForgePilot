"""Record the explicit-flush trigger, rejected guard and exact restoration."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};aliases={};used=[]
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
spec=read(root/'docs/development/contracts/N08-FEEDBACK-FLUSH-GUARD.json')
candidate=read(base/'feedback-flush-candidate-snapshot.json')
aliases[(spec['source'],spec['sourceSha256'])]=spec['snapshot']
aliases[(spec['source'],candidate['candidateSha256'])]=candidate['candidate']
alias_paths=[base/'feedback-flush-fixture-update-85rqmas7/aliases.json',base/'feedback-flush-withdrawn-replay-pm985dea/aliases.json']
for p in alias_paths:
    for source,row in read(p).items():aliases[(source,row['sha256'])]=row['snapshot']
def bind(p,h=None):
    p=pathlib.Path(p).resolve();actual=hashes.get(str(p)) or sha(p)
    if h is not None and actual!=h:
        snapshot=aliases.get((str(p),h));assert snapshot,(str(p),h,actual)
        assert sha(snapshot)==h
        used.append(dict(source=str(p),sha256=h,snapshot=snapshot));return bind(snapshot,h)
    hashes[str(p)]=actual;return p
def bound(p):
    p=bind(p);r=read(p)
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for f,h in r.get(key,{}).items():bind(f,h)
    return r
def gate(task,run,status='PASS',count=1,phase='N08'):
    p=root/'artifacts/engine-functional'/phase/task/run/'result.json';g=bound(p)
    assert g['status']==status and len(g['cases'])==count and all(c['status']==status for c in g['cases'])
    assert not g['changedInputs'] and not g['skips'] and len(g['failures'])==(0 if status=='PASS' else count)
    return str(p),g

diagnostics=[]
for task,run,n,passes in (
    ('foreign-feedback-stages','run-Z6setM',10,{'default','settled-buffer','unbind-before-read','empty-feedback'}),
    ('foreign-feedback-flush','run-W83uH4',6,{'unbind-around-flush','unbind-before-fence'}),
):
    p,g=gate(task,run);rows=g['cases'][0]['details']['rows'];assert len(rows)==n
    for row in rows:
        expected='PASS' if row['variant'] in passes else 'FAIL'
        assert row['outcome']['status']==expected
        assert row['contextLost']==(expected=='FAIL')
    diagnostics.append(dict(gate=p,scope='Observation collection only; failing outcomes remain failures',rows=rows))
failed_readback,failed=gate('certificate-readback-isolation','run-FORu38','FAIL')
assert 'MORPH_CERTIFICATE_STATUS' in failed['failures'][0]['error']
functional=[]
for task,run,count,phase in (
    ('feedback-flush-guard','run-NQo0Yp',1,'N08'),
    ('feedback-flush-failures','run-ea4W28',8,'N08'),
    ('draw-fence-idle','run-Tq8ll6',4,'N08'),
    ('controller-candidate-fence','run-aOFQ8G',1,'R15'),
    ('certificate-copy-integration','run-QCWxor',1,'N08'),
    ('render-worker-picture-window','run-thluNJ',2,'N08'),
    ('feedback-flush-guard-replay','run-BAyA5Y',1,'N08'),
    ('feedback-flush-failures-replay','run-tJvVlS',8,'N08'),
    ('draw-fence-idle','run-lqw2Rl',4,'N08'),
):
    p,g=gate(task,run,count=count,phase=phase);details=[c['details'] for c in g['cases']]
    if task in ('feedback-flush-guard','feedback-flush-guard-replay'):
        rows=details[0]['rows'];assert len(rows)==10
        for row in rows:
            assert row['outcome']['status']=='PASS' and not row['contextLost'] and row['restored'] is True
            assert row['ownedAfterClose']==0 and row['allocated']==row['deleted']
    if task=='certificate-copy-integration':
        d=details[0];assert len(d['cases'])==10 and len(d['faults'])==12 and len(d['allocationPattern'])==10
        assert d['ownedAfterClose']==0 and d['allocated']==d['deleted']==322
    if task=='controller-candidate-fence':
        d=details[0];assert len(d['cases'])==11 and d['ownedAfterClose']==d['syncsAfterClose']==0
    if task=='render-worker-picture-window':
        d=details[0];assert d['actualPngEqual'] and d['pointerEqual'] and d['devicePngEqual'] and d['ownedAfterClose']==0
    functional.append(dict(gate=p,cases=count,details=details,scope='Candidate correctness / withdrawn explicit replay, except final restored idle unit gate'))
extra_replay,_=gate('gpu-morph-withdrawn-replay','run-gZ5jeS')

inputs=[]
for folder,run,label in (
    ('input-capture-page-prepared-CeFBve/capture-Wpsd6P','run-jmHmnB','control'),
    ('input-capture-page-prepared-l4doCU/capture-V9cUnm','run-RVFUi4','candidate1'),
    ('input-capture-page-prepared-l4doCU/capture-yIs7HW','run-r69MdI','candidate2'),
):
    d=base/folder;raw=bound(d/'result.json');a=bound(d/'input-latency-analysis.json');bound(d.parent/'prepared.json');p,_=gate('input-diagnostics-off',run)
    assert raw['exit']==dict(code=0,signal=None) and raw['retirement']==dict(checked=13,alive=[])
    assert len(raw['inputs'])==120 and len(a['negativeControls'])==5
    value=a['upperBoundMs']['p95'];inputs.append(dict(label=label,raw=str(d/'result.json'),analysis=str(d/'input-latency-analysis.json'),gate=p,p95Ms=value,budget='PASS' if value<=100 else 'FAIL',negativeControls=5,retirement=raw['retirement']))
control=inputs[0]['p95Ms'];assert inputs[1]['p95Ms']<=100 and inputs[1]['p95Ms']<=control+5
assert inputs[2]['p95Ms']>100 and inputs[2]['p95Ms']>control+5
assert sha(spec['source'])==spec['sourceSha256'] and sha(candidate['candidate'])==candidate['candidateSha256']
comparison=bound(base/'feedback-flush-build-comparison.json');assert comparison['compared']==1050 and comparison['productionDiffs']==[spec['source']]
for name in ('N08-FOREIGN-FEEDBACK-STAGES.json','N08-FOREIGN-FEEDBACK-FLUSH.json','N08-CERTIFICATE-READBACK-ISOLATION.json','N08-FEEDBACK-FLUSH-GUARD.json'):
    bound(root/'docs/development/contracts'/name)
for name in ('check-foreign-feedback-stages.mjs','check-foreign-feedback-flush.mjs','check-certificate-readback-isolation.mjs','check-feedback-flush-guard.mjs','check-feedback-flush-failures.mjs','check-draw-fence-idle.mjs'):
    bind(root/'scripts/engine-product'/name)
for p in alias_paths:bind(p)
for p in aliases.values():bind(p)
bound(base/'feedback-flush-candidate-snapshot.json')
bind(pathlib.Path(candidate['candidate']).parent/'control-preflight-source-mismatch.log')
for pattern in ('foreign-feedback-stages-*.log','foreign-feedback-flush-*.log','certificate-readback-isolation-*.log','feedback-flush-*.log'):
    for p in base.glob(pattern):
        if p.name!='feedback-flush-progress-record.log':bind(p)
for name in ('foreign-feedback-stages-lint.log','foreign-feedback-flush-lint.log','certificate-readback-isolation-lint.log','feedback-flush-lint.log','feedback-flush-type.log','feedback-flush-replay-lint.log'):
    assert not (base/name).read_text(encoding='utf8').strip()
bind(__file__)
record=dict(identity='n08-feedback-flush-progress/1',status='EXPLICIT_FLUSH_TRIGGER_ISOLATED_GUARD_CORRECTNESS_PASSED_INPUT_REJECTED_EXACT_RESTORE',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    diagnostics=diagnostics,failedReadbackIsolation=failed_readback,functional=functional,extraWithdrawnReplayNotProduction=extra_replay,inputs=inputs,
    decision='REJECT_SECOND_CANDIDATE_INPUT_BUDGET_AND_REGRESSION_THRESHOLD',productionChanged=False,productionSource=spec['source'],productionSha256=spec['sourceSha256'],candidate=candidate,comparison=comparison,
    findings=[
        'Ten stage controls: foreign/default indexed feedback, large buffer, skin-only, certificate-only and drain-skin fail with context lost after100ms. Allocation settled before binding, empty feedback, default and unbinding before creating/flushing the fence pass. These are diagnostic fences, not ordinary latency samples.',
        'Six further original-source controls: unbinding only around explicit gl.flush or before fence creation succeeds. Unbinding around fenceSync alone or only before polling fails; explicit initial CPU bytes and getBufferParameter before binding do not prevent failure. Exact hardware/driver root cause is not claimed, but the explicit flush/binding trigger is reproducible.',
        'Read-method private feedback isolation failed and was not installed. Guarding explicit flush passes ten real GL scenarios, including nonzero default indexed slot1, with exact state restoration and zero resources. Eight ownership/error cases, original11actual-fence and4idle checks, current10production lifecycle cases+12faults, and2real window cases pass. Inspected actual game PNG; pixel/pointer/device parity retained.',
        'Ordinary120input control91.0758ms, firstcandidate95.8356ms, secondcandidate132.0286ms. All have original5negative controls and13retirement checks. Second candidate exceeds100ms and control+5ms; gate collection PASS does not override the failed input budget. No retry for green and no causal claim that the whole40.95ms difference equals new query cost.',
        'Candidate source exactSHA archived; original fence coordinator restored byte-for-byte. Frozen candidate replays are explicitly labelled withdrawn, not current production. Default runtime, publication,0/4ms schedule and synchronizedpreserved context remain original. Only the idle test double was extended with bounded GL state queries; its original assertions remain.',
    ],
    limitations=['Full frame/input/device profile qualification remains open; A1/A2/A3NOT_RUN. N06 listening and N08-01 privileged heap deferrals unchanged.','The inactive foreign feedback failure remains in restored production, confined to the tested nondefault-state fixture; ordinary captures do not prove every foreign state safe.','No production latency improvement or fresh human flicker acceptance claimed.'],
    next='Measure the rejected guard default-path binding/getIndexedParameter/active-query wall cost before another fix. Avoid adding per-frame driver queries blindly. Preserve the explicit-flush foreign-state regression; pursue framework-owned submission state reuse to reduce repeated checks while keeping generic state restoration and the non-flickering presentation path.',
    sourceAliases=used,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='feedback-flush-progress-',dir=base));p=out/'result.json';p.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('feedback-flush-progress-' in e for e in task['evidence']);shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('将非默认TF失败继续拆为10阶段+6flush对照：仅显式gl.flush期间解除外部未活动反馈绑定即可避免设备丢失，单独fenceSync/轮询时解除无效；回读隔离候选仍失败。flush定点guard通过10实际GL恢复/零回收、8异常所有权、原11栅栏+4idle、当前生产10生命周期+12故障、2图像窗口。普通输入120×3：基线P9591.0758、候选95.8356/132.0286ms，第二轮超过100ms及基线+5ms，拒绝采用并精确恢复原class；各原5控制/13回收保留。候选转明确撤回重放，未把诊断PASS作资格；N08验收未推进。')
task['implementation']['remaining'][0]='保持原防闪烁生产路径；非默认TF失败已定位到显式flush绑定组合，定点guard虽功能通过但第二普通输入132.0286ms失败，已精确撤回。下一步先测撤回guard新增默认绑定/getIndexedParameter/活动查询成本，再优化框架所有的提交状态复用，避免每帧增加驱动往返；保留cold/default-indexed/active/error回归和所有原预算。完整帧/普通输入及各档案资格继续，A1/A2/A3仍NOT_RUN，N06/N08-01暂缓不变。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(p),bindings=len(hashes),aliases=len(used),productionChanged=False,inputP95Ms=[x['p95Ms'] for x in inputs])))
