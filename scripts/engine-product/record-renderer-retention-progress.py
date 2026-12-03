"""Record limited renderer samples, resource work and every supplied ordinary run."""
import hashlib
import json
import math
import pathlib
import sys
import tempfile

root=pathlib.Path.cwd()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract_path='docs/development/contracts/N08-RENDERER-RETENTION-LOOPS.json'
contract=read(contract_path);before=read(contract['before'])
hashes={}
def include(p):hashes[str(p)]=sha(p)
def bind(mapping):
    for p,h in mapping.items():
        if sha(p)==h:include(p)
        else:
            assert pathlib.Path(p).resolve()==pathlib.Path(before['source']).resolve(),p
            assert sha(before['snapshot'])==h,p
            include(before['snapshot'])
def gate(p,count):
    g=read(p)
    assert len(g['cases'])==count and g['skips']==g['changedInputs']==[]
    assert len(g['failures'])==sum(c['status']=='FAIL' for c in g['cases'])
    assert g['status']==('FAIL' if g['failures'] else 'PASS')
    bind(g['hashes']);bind(g.get('artifactHashes',{}));include(p)
    return g
bind(before['hashes'])
for p in [contract_path,contract['before'],before['snapshot'],__file__]:include(p)
work_path='artifacts/engine-functional/N08/renderer-retention/run-LNkMnE/result.json'
work=gate(work_path,2);assert work['status']=='PASS'
rows=work['cases'][0]['details']['frames']
assert [r['tick'] for r in rows]==[1,120,121,136]
assert all(r['beforeArrays']==2312 and r['afterArrays']==0 and r['beforeElements']==5761 and r['afterElements']==0 for r in rows)
negative=work['cases'][1]['details'];assert negative['comparisons']==72 and negative['rejections']==28
guard=gate('artifacts/r10-architecture/P68-01/run-AbThTF/result.json',4);assert guard['status']=='PASS'
for name in ['check','typecheck','lint','guard','budget','prepare','window','window-repeat']:
    include(root/f'artifacts/engine-product/N08/renderer-retention-{name}.log')
assert 'PASS combined GLB/object texture preflight' in (root/'artifacts/engine-product/N08/renderer-retention-budget.log').read_text(encoding='utf8')
def stats(values):
    values=sorted(values)
    return dict(count=len(values),p95=values[math.ceil(len(values)*.95)-1],maximum=max(values))
assert len(sys.argv)>=3,'Supply all ordinary attempts, including the first failure and repeat'
windows=[]
for path in sys.argv[1:]:
    g=gate(path,1)
    raw_paths=[p for p in g['artifactHashes'] if pathlib.Path(p).name=='result.json' and pathlib.Path(p).parent.name.startswith('capture-')]
    assert len(raw_paths)==1
    raw_path=pathlib.Path(raw_paths[0]);folder=raw_path.parent;raw=read(raw_path);ledger=read(folder/'ledger.json')['report']
    assert raw['status']==g['status']
    assert ledger['status']==ledger['completionClock']['status']=='COMPLETE'
    assert ledger['omitted']==ledger['completionClock']['omitted']==0
    terminal=raw.get('exit') if raw['status']=='PASS' else raw.get('cleanupExit')
    assert terminal==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    clock={r['tick']:int(r['completedAtNs']) for r in ledger['completionClock']['commits']}
    last=max(clock);assert sorted(clock)==list(range(1,last+1)) and len(ledger['commits'])==last
    include(folder/'ledger.json');include(raw_path);include(folder.parent/'prepared.json')
    row=dict(gate=path,raw=str(raw_path),status=raw['status'],progress=raw.get('progress'),overload=raw.get('failedRuntime',{}).get('hostScheduleOverload'),
        commits=last,omitted=0,normalExit=terminal,measurement=raw.get('measurement'),
        playback=dict(firstTick=2,lastTick=last,hertz=(last-2)*1e9/(clock[last]-clock[2]),
            simulationMs=stats(r['simulationMs'] for r in ledger['commits'] if r['tick']>=2),
            scope='Native completion intervals excluding paused bootstrap; not GPU/OS present or input latency.'))
    if raw['status']=='PASS':
        assert len(raw['negativeControls'])==12 and raw['retirement']==dict(checked=13,alive=[])
        row['retirement']=raw['retirement'];row['negativeControls']=raw['negativeControls']
        include(folder/'workbench.png')
    else:
        assert raw['failedRuntime']['status']=='paused';include(folder/'failure.png')
    windows.append(row)
record=dict(identity='n08-renderer-retention-progress/1',status='TRANSACTION_LOCAL_RETENTION_WORK_REDUCED',qualification='NOT_RUN',
    implementation='Ordinary renderer collects OBJ, texture and animated-instance retention keys directly into transaction-local Sets. Original collection/release stages, LOD admission, key ordering and ownership remain; no persistent cache or public protocol change.',
    diagnosticBefore=before['diagnostic'],work=rows,negativeComparisons=negative,ordinaryWindows=windows,
    checks=dict(typecheck='PASS',lint='PASS',architecture=4,resourceBudget='PASS'),
    limitations=['2312 fewer filter/flatMap/map output arrays per captured frame is a deterministic work count, not all allocations, RSS or a measured CPU speedup.',
        'The renderer profile contains one negative V8 interval. Weighted attribution failed and is preserved; source-mapped counts alone do not establish CPU percentages or a cause for pending draws.',
        'Diagnostic actual WebGL context identifies NVIDIA RTX3060 Laptop/ANGLE D3D11 at1280x720. This identifies that capture, not a second GPU or physical-presentation qualification.',
        'All ordinary attempts are retained; an early overload failure has cleanup evidence but did not reach final13PID/12corruption checks. No workload/DPI/three-repeat/frame/input/long-run acceptance is claimed.',
        'Hearing, actual administrator terminal/heap sampling and other explicit device deferrals remain pending.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('renderer-retention-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='renderer-retention-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('普通 renderer 的 OBJ、纹理及动画资源保留清单改为直接填充当帧 Set，保留原有释放阶段顺序、LOD 校验和所有权。四个实际帧各减少2312个数组流水线结果，72组资源/可见性对照含28组拒绝与类型、依赖、资源预算检查通过。前置15秒采样943提交/655完成绘制，实际WebGL为RTX3060 Laptop/ANGLE D3D11；一个负V8间隔使加权分析拒绝，保留原始失败与仅样本数分析。当前普通窗口全部尝试详见回执，不据工作量减少宣布性能通过。')
task['implementation']['remaining'][0]='继续定位普通入口积压和绘制节奏：当前资源遍历已减少临时数组，窗口失败仍保留，不能据工作量对照或单次成功宣称吞吐问题解决。保持60Hz/100ms、完整顺序提交与资源生命周期；依据当前源码实际采样区分发布冻结、呈现事务等待和宿主停顿，完成全部负载/DPI/重复/整帧/输入/长期资格，原有听音、管理员堆采样和设备待验收继续保留。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),status=record['status'],boundFiles=len(hashes),windows=[dict(status=r['status'],commits=r['commits'],overload=r['overload']) for r in windows]),ensure_ascii=True))
