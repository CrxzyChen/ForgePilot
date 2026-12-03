"""Bind scalar accounting optimization to exact checks and all ordinary repeats."""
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
def include(p):hashes[str(p)]=sha(p)
def bind(mapping,archived=None):
    for p,h in mapping.items():
        if sha(p)==h:include(p)
        else:
            assert archived is not None and str(pathlib.Path(p).resolve()).lower() in archived,p
            snapshot=archived[str(pathlib.Path(p).resolve()).lower()]
            assert sha(snapshot)==h,p
            include(snapshot)
def check(p,count,status='PASS'):
    g=load(p);assert g['status']==status and len(g['cases'])==count
    assert g['skips']==g['changedInputs']==[]
    assert len(g['failures'])==(1 if status=='FAIL' else 0)
    assert all(c['status']==status for c in g['cases'])
    bind(g['hashes']);bind(g.get('artifactHashes',{}));include(p)
    return g
contract_path='docs/development/contracts/N08-TRANSFERRED-SCALAR-CHARGE.json'
contract=load(contract_path);before=load(contract['before'])
for row in before['sources']:
    assert sha(row['snapshot'])==row['sha256'];include(row['snapshot'])
include(contract_path);include(contract['before'])
work_path='artifacts/engine-functional/N08/transferred-scalar-charge/run-uKFEJd/result.json'
work=check(work_path,2)
details=work['cases'][0]['details']
assert details['ticks']==136 and details['actors']==32 and details['retiredResidency']==0
assert details['scalarEnumerationsBefore']==21511 and details['scalarEnumerationsAfter']==0 and details['avoidedScalarReads']==120142
assert details['exactBytesAndLogicalVisits'] and details['allFrameBytesPreserved']
assert work['cases'][1]['details']['comparisons']==107
check('artifacts/engine-functional/N08/transferred-charge/run-DDnlRN/result.json',2)
check('artifacts/engine-functional/R18/transferred-render-proof/run-bSN4ZJ/result.json',4)
check('artifacts/engine-functional/N08/advance-controller-delivery/run-5aa3Kg/result.json',3)
check('artifacts/r10-architecture/P68-01/run-hC4DXG/result.json',4)
port_path='artifacts/engine-product/N02/port-bounds-nuRuEL/result.json';port=load(port_path)
assert port['status']=='PASS' and len(port['cases'])==9 and all(c['status']=='PASS' for c in port['cases'])
bind(port['hashes']);include(port_path)
presentation_path='artifacts/r10-architecture/P66-02/run-jxYJYW/result.json';presentation=load(presentation_path)
assert presentation['status']=='FAIL' and len(presentation['failures'])==2
assert presentation['skips']==presentation['changedInputs']==[]
assert [c['status'] for c in presentation['cases']]==['PASS','FAIL','FAIL']
historical_path='artifacts/r10-architecture/P66-02/run-7F0nUB/result.json';historical=load(historical_path)
for report in [presentation,historical]:
    assert 'Voice components require' in report['cases'][1]['error']
    assert 'Audio components require their explicit supported audio selection.' in report['cases'][1]['error']
    assert '0 !== 1' in report['cases'][2]['error'] and 'PASS immutable projection reuse and isolation' in report['cases'][2]['error']
bind(presentation['hashes']);include(presentation_path);include(historical_path)
immutable_path='artifacts/r10-native-immutable-projection-v1/run-YUPFVW/result.json';include(immutable_path)
assert 'PASS immutable projection reuse and isolation' in pathlib.Path('artifacts/engine-product/N08/transferred-scalar-charge-immutable.log').read_text(encoding='utf8')
initial_failures=[]
for run,snapshot in [('run-oY4kLO','first-check.mjs'),('run-YAfW8n','second-check.mjs')]:
    p=f'artifacts/engine-functional/N08/transferred-scalar-charge/{run}/result.json';g=load(p)
    assert g['status']=='FAIL' and len(g['failures'])==1 and [c['status'] for c in g['cases']]==['FAIL','PASS']
    assert g['skips']==g['changedInputs']==[]
    archived={str((root/'scripts/engine-product/check-transferred-scalar-charge.mjs').resolve()).lower():pathlib.Path(contract['before']).parent/snapshot}
    bind(g['hashes'],archived);bind(g.get('artifactHashes',{}));include(p)
    initial_failures.append(dict(gate=p,error=g['cases'][0]['error']))
for name in ['tests','tests-final','tests-current','original-accounting','original-proof','port-bounds','typecheck','lint','presentation','guard','worker-regression','immutable']:
    include(root/f'artifacts/engine-product/N08/transferred-scalar-charge-{name}.log')

def stats(values):
    values=sorted(values)
    return dict(count=len(values),p50=values[math.ceil(len(values)*.5)-1],p95=values[math.ceil(len(values)*.95)-1],maximum=max(values))
assert len(sys.argv)==4,'Supply all three ordinary window gate reports'
windows=[]
for path in sys.argv[1:]:
    g=load(path);check(path,1,g['status'])
    raw_paths=[p for p in g['artifactHashes'] if pathlib.Path(p).name=='result.json' and pathlib.Path(p).parent.name.startswith('capture-')]
    assert len(raw_paths)==1
    raw_path=pathlib.Path(raw_paths[0]);folder=raw_path.parent;raw=load(raw_path);ledger=load(folder/'ledger.json')['report']
    assert raw['status']==g['status']
    assert ledger['status']==ledger['completionClock']['status']=='COMPLETE'
    assert ledger['omitted']==ledger['completionClock']['omitted']==0
    terminal=raw.get('exit') if raw['status']=='PASS' else raw.get('cleanupExit')
    assert terminal==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    clock={r['tick']:int(r['completedAtNs']) for r in ledger['completionClock']['commits']}
    last=max(clock);assert sorted(clock)==list(range(1,last+1)) and len(ledger['commits'])==last
    include(folder/'ledger.json');include(raw_path);include(folder.parent/'prepared.json')
    segments=[]
    for start in range(600,last,600):
        end=min(start+600,last)
        segments.append(dict(firstTick=start,lastTick=end,hertz=(end-start)*1e9/(clock[end]-clock[start])))
    row=dict(gate=path,raw=str(raw_path),status=raw['status'],progress=raw.get('progress'),overload=raw.get('failedRuntime',{}).get('hostScheduleOverload'),
        commits=last,omitted=0,normalExit=terminal,measurement=raw.get('measurement'),
        playback=dict(firstTick=2,lastTick=last,elapsedMs=(clock[last]-clock[2])/1e6,hertz=(last-2)*1e9/(clock[last]-clock[2]),
            simulationMs=stats(r['simulationMs'] for r in ledger['commits'] if r['tick']>=2),segments=segments,
            scope='Native completion intervals exclude paused bootstrapTick1; not GPU completion, presented frames or physical input latency.'))
    if raw['status']=='PASS':
        assert len(raw['negativeControls'])==12 and raw['retirement']['alive']==[]
        row['retirement']=raw['retirement'];row['negativeControls']=raw['negativeControls']
    else:
        assert raw['failedRuntime']['status']=='paused';include(folder/'failure.png')
    windows.append(row)
include(__file__)
record=dict(identity='n08-transferred-scalar-charge-progress/1',status='SCALAR_ACCOUNTING_REUSE_VERIFIED',qualification='NOT_RUN',
    implementation='Trusted detached-render freezing computes immutable scalar-only container bytes/count/height in the existing pass. A private weak proof replaces the membership-only WeakSet. Publication charge reuses it only when all original limits already fit; otherwise original traversal determines errors. Per-owner caching, exact logical visited counts, numeric/buffer admission, SDK and authoritative state remain unchanged.',
    work=details,negativeComparisons=107,originalChecks=dict(transferredAccounting=2,transferredProof=4,portBounds=9,workerEquivalenceAndMalformedReplies=3,architectureGuard=4),
    ordinaryWindows=windows,initialTestFailures=initial_failures,
    retainedPresentationGate=dict(gate=presentation_path,prior=historical_path,passed=1,failed=2,reasons=['Retained audio test expects Voice components require; current audio selection error says Audio components require.','Retained architecture wrapper expects immutable projection check to fail with0!==512; the unchanged underlying check now passes.'],currentImmutableProjection=immutable_path),
    limitations=['These are work counts in charging, not allocator/RSS or precise CPU savings. No additional strong references to DTOs or child graphs are retained by scalar proofs.',
        'All three ordinary attempts are retained, including failures. No selected successful repeat, averaged cadence or diagnostic observation establishes full workload/DPI/frame/input/long-run qualification.',
        'Failed early windows do not reach the final PID-birth and12 corruption checks; cleanup0 alone is not that acceptance.',
        'Hearing remains deferred; actual elevated terminal, heap sampling and other device holds remain. No installation/publication or user-client replacement.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='transferred-scalar-charge-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=load(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('transferred-scalar-charge-progress-' in p for p in task['evidence'])
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('复用已接收呈现数据冻结时的纯标量计费结果，仍保持原有字节数、逻辑访问计数、缓存与超限错误顺序。真实32角色136Tick跨速度变化对照减少21511次计费容器枚举和120142次标量读取；107项边界对照、原有传输证明/计费/端口/Worker状态与物理保存回归通过。保留新增夹具两次失败及两项历史呈现门禁断言冲突；同一当前源码的三次普通窗口完整结果见回执，未据工作量减少宣布性能验收。')
task['implementation']['remaining'][0]='依据三次完整保留的普通窗口记录继续处理吞吐波动与积压；区分长时停顿、V8 idle/native等待和可测的呈现/发布成本，保持60Hz/100ms及有序提交。不得择优窗口或用平均提交率代替全部负载/DPI/三次重复/完整帧/输入/长期资格；原有听音、堆采样与设备待验收保留。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=record['status'],work=details,windows=[{k:r[k] for k in ['status','commits','overload','playback']} for r in windows]),ensure_ascii=True))
