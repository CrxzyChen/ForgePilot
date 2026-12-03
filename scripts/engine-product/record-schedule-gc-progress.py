"""Bind post-change timing evidence, preserving nested intervals and failures."""
import hashlib
import json
import math
import pathlib
import sys
import tempfile

root=pathlib.Path.cwd()
load=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
hashes={}
def bind(p,h=None):
    actual=sha(p)
    assert h is None or actual==h,p
    hashes[str(p)]=actual
def stats(values):
    values=sorted(values)
    assert all(math.isfinite(v) and v>=0 for v in values)
    return dict(samples=len(values),p50Ms=values[(len(values)-1)//2],p95Ms=values[math.ceil(len(values)*.95)-1],maxMs=values[-1])
def analyze(prepared_id,capture_id,gate_id):
    base=root/'artifacts/engine-product/N08'/('studio-engine-profile-prepared-'+prepared_id)
    capture=base/('capture-'+capture_id)
    gate_path=root/'artifacts/engine-functional/N08/studio-engine-profile-window'/('run-'+gate_id)/'result.json'
    gate=load(gate_path)
    assert gate['status'] in ['PASS','FAIL'] and gate['changedInputs']==gate['skips']==[]
    assert len(gate['cases'])==1 and len(gate['failures'])==(1 if gate['status']=='FAIL' else 0)
    assert gate['cases'][0]['status']==gate['status']
    for p,h in {**gate['hashes'],**gate['artifactHashes']}.items():bind(p,h)
    prepared=load(base/'prepared.json')
    assert prepared['profile']['objects']==1198 and prepared['profile']['total']==4200
    for p,h in {**prepared['sourceHashes'],**prepared['artifactHashes'],**prepared['projectHashes']}.items():bind(p,h)
    raw=load(capture/'result.json')
    ledger=load(capture/'ledger.json')['report']
    assert ledger['status']==ledger['completionClock']['status']=='COMPLETE'
    assert ledger['omitted']==ledger['completionClock']['omitted']==0
    assert len(ledger['commits'])==len(ledger['completionClock']['commits'])
    exit_receipt=raw.get('cleanupExit') if raw['status']=='FAIL' else raw.get('exit')
    assert exit_receipt==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    trace=load(capture/'schedule-timeline.json')
    assert trace['seen']==len(trace['rows'])+trace['overwritten']
    permits=[r for r in trace['rows'] if r[1]==1]
    start,end=min(r[2] for r in permits),max(r[3] for r in permits)
    rows=[r for r in trace['rows'] if r[2]>=start and r[3]<=end]
    groups={name:[r[3]-r[2] for r in rows if r[1]==int(k)] for k,name in trace['kinds'].items()}
    slow_acks=[]
    for row in rows:
        if row[1]!=2 or row[3]-row[2]<=10:continue
        overlaps=[]
        for gc in rows:
            if gc[1] not in [18,19]:continue
            overlap=max(0,min(row[3],gc[3])-max(row[2],gc[2]))
            if overlap:overlaps.append(dict(kind=trace['kinds'][str(gc[1])],startMs=gc[2],durationMs=gc[3]-gc[2],overlapMs=overlap,gcKind=gc[4]))
        slow_acks.append(dict(permit=row[4],startMs=row[2],endMs=row[3],durationMs=row[3]-row[2],gcOverlaps=overlaps))
    for p in [gate_path,base/'prepared.json',capture/'result.json',capture/'ledger.json',capture/'schedule-timeline.json']:bind(p)
    return dict(gate=str(gate_path),raw=str(capture/'result.json'),status=raw['status'],progress=raw.get('progress'),overload=raw.get('failedRuntime',{}).get('hostScheduleOverload'),commits=len(ledger['commits']),exit=exit_receipt,traceRows=len(trace['rows']),overwritten=trace['overwritten'],interval=[start,end],statistics={k:stats(v) for k,v in groups.items() if v},slowAcknowledgments=slow_acks,scope='Retained active permit interval only; nested phases overlap. GC absence does not identify another cause. Failed windows do not reach final PID/birth controls.')

post=analyze('PmhgLS','54AWUz','vyonPB')
gc=analyze(*sys.argv[1:])
for p in ['docs/development/contracts/N08-POST-LAYOUT-WORKER-TIMELINE.json','docs/development/contracts/N08-SCHEDULE-GC-TIMELINE.json','artifacts/engine-product/N08/worker-layout-progress-0lzn04qu/result.json','artifacts/engine-product/N08/gc-timeline-lint.log',__file__]:bind(p)
out=pathlib.Path(tempfile.mkdtemp(prefix='schedule-gc-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
record=dict(identity='n08-schedule-gc-progress/1',status='CAUSAL_INTERVALS_COLLECTED_NOT_QUALIFICATION',qualification='NOT_RUN',postLayout=post,gcDiagnostic=gc,hashes=hashes,limitations=['Instrumented windows remain separate from ordinary performance qualification. Unchanged workload and original failure assertion.', 'GC entries record V8 intervals, not exact process CPU or OS scheduling. Worker callbacks are asynchronous and final pending entries may be absent.', 'No source/product change after worker layout reuse; no assertion of timing improvement from these differing short startup windows.', 'Current main or Worker interval attribution needs causal evidence before changing allocation/admission/scheduling behavior. User hearing and elevated heap terminal deferrals remain.'])
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json'
plan=load(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('补齐布局复用后的有界推进/GC因果时间线；阶段诊断Tick32超载，完成确认30.9603ms与主线程心跳35.8233ms重叠，未先验归因为GC。独立GC窗口实际结果'+gc['status']+'、原生提交'+str(gc['commits'])+'，保留原始间隔、覆盖/丢失计数及失败，不替代完整性能资格。')
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),gc=gc),ensure_ascii=True))
