"""Bind current wait attribution without claiming a performance optimization."""
from pathlib import Path
import datetime, hashlib, json, shutil, sys, tempfile

root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
cache={}
def sha(p):
    p=Path(p).resolve();key=(str(p),p.stat().st_size,p.stat().st_mtime_ns)
    if key not in cache:cache[key]=hashlib.sha256(p.read_bytes()).hexdigest()
    return cache[key]
if len(sys.argv)==3 and sys.argv[1]=='verify':
    path=Path(sys.argv[2]).resolve();record=read(path)
    aliases={(p['original'],p['sha256']):p['snapshot'] for p in record['planSnapshots']}
    for p,h in record['hashes'].items():assert sha(aliases.get((p,h),p))==h,p
    text=(base/'session-main-wait-planning.log').read_text(encoding='utf-8-sig')
    planning=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status']=='PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'],planning['acceptance'],planning['accepted'])==(27,81,20)
    result=dict(identity='n08-session-main-wait-final-verification/1',status=record['status'],
        progress=str(path),progressSha256=sha(path),verifiedBindings=len(record['hashes']),
        productionChanged=False,productionAdopted=False,currentRuntime=record['runtime'],
        qualification='NOT_RUN',planning=planning,remaining=record['next'])
    target=base/'session-main-wait-final-verification.json'
    target.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(target),bindings=len(record['hashes']),status=result['status'])))
    sys.exit(0)

assert len(sys.argv)==3,'Pass CPU-profile and no-profiler delivery capture results.'
hashes={}
def bind(p):
    p=Path(p).resolve();h=sha(p)
    assert str(p) not in hashes or hashes[str(p)]==h,p
    hashes[str(p)]=h;return p
def bound(p):return read(bind(p))
def verify(entries):
    for p,h in entries.items():
        assert sha(p)==h,p
        bind(p)
previous_path=base/'session-schedule-final-verification.json';previous=bound(previous_path)
assert sha(previous['progress'])==previous['progressSha256'];bound(previous['progress'])
verify({previous['currentRuntime']['path']:previous['currentRuntime']['sha256']})
contracts=[]
for name in ['N08-SESSION-MAIN-WAIT-PROFILE.json','N08-SESSION-WORKER-DELIVERY-WAIT.json']:
    c=bound(root/'docs/development/contracts'/name)
    verify(c['sourceHashes']);verify(c.get('evidence',{}));contracts.append(c)
gates={};analyses={};captures={}
for name,task,arg,analysis_name in [
    ('cpu','session-main-wait',sys.argv[1],'session-main-wait-analysis.json'),
    ('delivery','session-worker-delivery',sys.argv[2],'session-worker-delivery-analysis.json'),
]:
    raw_path=Path(arg).resolve();raw=bound(raw_path)
    assert raw['status']=='PASS' and raw['measurement']['drawCallbacks']==4200
    assert raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    census=bound(raw_path.parent/'owned.json')
    assert len(census)==len({(p['pid'],p['birth']) for p in census})
    assert raw['retirement']==dict(checked=len(census),alive=[])
    assert len(raw['negativeControls'])==12
    natives=raw['runningProcesses']['nativeIdentities']
    assert len(natives)==1 and '--host-schedule' not in natives[0]['args']
    assert raw['ledger']['report']['closed'] and raw['ledger']['report']['status']=='COMPLETE'
    assert raw['ledger']['report']['omitted']==0
    analysis=bound(raw_path.parent/analysis_name)
    assert analysis['status']=='VALIDATED_DIAGNOSTIC' and len(analysis['rows'])==3600
    assert len(analysis['negativeControls'])==9
    verify(analysis['hashes'])
    prepared=bound(raw_path.parent.parent/'prepared.json')
    for k in ['sourceHashes','artifactHashes','projectHashes']:verify(prepared[k])
    matches=[]
    for p in (root/f'artifacts/engine-functional/N08/{task}').glob('run-*/result.json'):
        g=read(p)
        if str(raw_path) in {str(Path(k).resolve()) for k in g.get('artifactHashes',{})}:matches.append(p)
    assert len(matches)==1
    gate=bound(matches[0])
    assert gate['status']=='PASS' and len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'
    assert gate['failures']==gate['skips']==gate['changedInputs']==[]
    verify(gate['hashes']);verify(gate['artifactHashes'])
    gates[name]=dict(path=str(matches[0]),cases=1,negativeControls=12,analysisNegativeControls=9)
    analyses[name]=analysis;captures[name]=raw
for p in [Path(__file__).resolve(),base/'session-main-wait-build.log',base/'session-main-wait-window.log',
    base/'session-worker-delivery-build.log',base/'session-worker-delivery-window.log']:
    bind(p)
cpu=analyses['cpu'];delivery=analyses['delivery'];s=delivery['summary']
largest=delivery['largest'][0]
summary=(
    "会话内调度采用后，补充同负载普通窗口主线程分段、CPU采样和无CPU分析器的Worker回执时间戳。"
    "两窗均4200绘制/600热身/3600间隔、12负控、完整账本及全部已观测进程正常退出；"
    "各9项分析负控通过。第一窗CPU分析器启动耗64.7357ms，会影响相邻Tick，不能把该尾部当生产故障。"
    f"无CPU分析器窗口，主线程从前次回执入口到下一派发前平均{s['mainEnclosedMs']['mean']:.4f}ms/"
    f"P95={s['mainEnclosedMs']['p95']:.4f}ms；上一帧发布平均{s['phases']['priorPublication']['mean']:.4f}ms。"
    f"同PID且严格相同timeOrigin下，Worker发送前至主线程接收平均{s['workerDeliveryMs']['mean']:.4f}ms/"
    f"P95={s['workerDeliveryMs']['p95']:.4f}ms/max={s['workerDeliveryMs']['maximum']:.4f}ms；"
    f"{s['over25msCount']}个>25ms提交间隔中{s['over25msWithPreviousDeliveryOver10ms']}个的前次回执传递超过10ms。"
    f"最大间隔Tick{largest['tick']}={largest['nativeGapMs']:.4f}ms，前次传递"
    f"{largest['previousDeliveryMs']:.4f}ms，主GC交集{largest['previousDeliveryGcMs']:.4f}ms。"
    "发送区间包括Worker序列化、传输和主线程排队，GC交集不是独占因果证明。CPU采样主开销为消息发送、"
    "展示字段展开/准入和GC，不能据总等待直接认定全为驱动或审计。生产代码未变，"
    "保留上一轮输入P95上界96.3001ms基线、防闪烁设置及全部失败；不新增60Hz资格声明。"
)
remaining=(
    "下一步实现并集成由Worker拥有连续Tick准入和输入队列的普通路径，主线程只发控制与接收有界投影，"
    "消除收到每Tick回执后才能再派发的依赖；不要继续优先微调已测为亚毫秒的审计记账。"
    "优先复用现有运行控制逻辑及输入释放、记录、保存/加载和场景代际语义，避免仅为无输入夹具预发空Tick。"
    "先冻结有效输入Tick由谁分配、可靠事件信用/有界积压、暂停/停止/替换/失败及旧会话退休屏障。"
    "以受控主线程阻塞证明Worker推进不再逐Tick等待主线程，并保留原生100ms欠账保护与未知结果失败处理。"
    "然后测普通窗口的完整帧、输入与长期稳定性；1198对象/32角色和不闪烁呈现设置不变。"
    "N08-02仍IMPLEMENTING；Player性能资格、N06实际听音及N08管理员堆采样待验收边界不变。"
)
out=Path(tempfile.mkdtemp(prefix='session-main-wait-progress-',dir=base));snapshots=[]
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/parent/name
        if p.exists():
            dest=out/'before'/parent/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,dest)
            snapshots.append(dict(original=str(p),snapshot=str(dest),sha256=sha(dest)))
record=dict(identity='n08-session-main-wait-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='COLOCATED_SCHEDULE_MAIN_DELIVERY_WAIT_MEASURED',productionChanged=False,productionAdopted=False,
    previous=str(previous_path),previousSha256=sha(previous_path),runtime=previous['currentRuntime'],
    qualification='NOT_RUN',summary=summary,next=remaining,gates=gates,delivery=s,
    largest=largest,cpu=cpu['profile'],
    cpuProfilerLimitation='Startup64.7357ms may affect both current and following native gap; never use this run as an uninstrumented performance result.',
    hashes=hashes,planSnapshots=snapshots)
result=out/'result.json';result.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),status=record['status'])))
