"""Seal the exact owner timeline and preserve the adopted production baseline."""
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
    path=Path(sys.argv[2]).resolve();r=read(path)
    aliases={(x['original'],x['sha256']):x['snapshot'] for x in r['planSnapshots']}
    for p,h in r['hashes'].items():assert sha(aliases.get((p,h),p))==h,p
    text=(base/'runtime-owner-timeline-planning.log').read_text(encoding='utf-8-sig')
    planning=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status']=='PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'],planning['acceptance'],planning['accepted'])==(27,81,20)
    final=dict(identity='n08-runtime-owner-timeline-final/1',status=r['status'],progress=str(path),
        progressSha256=sha(path),verifiedBindings=len(r['hashes']),productionChanged=False,
        currentRuntime=r['runtime'],productionAdoption=r['previous'],qualification='NOT_RUN',
        planning=planning,currentPlanSha256=sha(root/'docs/development/ENGINE-PLAN.json'),remaining=r['next'])
    target=base/'runtime-owner-timeline-final-verification.json'
    target.write_text(json.dumps(final,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(target),bindings=len(r['hashes']))));sys.exit(0)
assert len(sys.argv)==2
hashes={}
def bind(p):
    p=Path(p).resolve();h=sha(p)
    assert str(p) not in hashes or hashes[str(p)]==h
    hashes[str(p)]=h;return p
def bound(p):return read(bind(p))
def verify(entries):
    for p,h in entries.items():assert sha(p)==h,p;bind(p)
previous_path=base/'runtime-owner-final-verification.json';previous=bound(previous_path)
assert sha(previous['progress'])==previous['progressSha256']
bound(previous['progress'])
runtime=previous['currentRuntime'];assert sha(runtime['path'])==runtime['sha256'];bind(runtime['path'])
for name in ['N08-RUNTIME-OWNER-TIMELINE.json','N08-RUNTIME-OWNER-TIMELINE-COLLECTOR.json']:
    c=bound(root/'docs/development/contracts'/name);verify(c.get('sourceHashes',{}));verify(c.get('evidence',{}))
path=Path(sys.argv[1]).resolve();raw=bound(path)
assert raw['status']=='PASS' and raw['exit']==dict(code=0,signal=None)
assert not raw.get('forcedCleanup') and not raw.get('logOverflow')
census=bound(path.parent/'owned.json')
assert census and len(census)==len({(p['pid'],p['birth']) for p in census})
assert raw['retirement']==dict(checked=len(census),alive=[])
assert raw['ledger']['report']['status']=='COMPLETE' and raw['ledger']['report']['closed'] and raw['ledger']['report']['omitted']==0
assert raw['measurement']['input']['samples']==120 and not raw['negativeControls']
assert raw['webglContext']['preserveDrawingBuffer'] is True and raw['webglContext']['desynchronized'] is False
analysis=bound(path.parent/'runtime-owner-timeline-analysis.json')
assert analysis['status']=='VALIDATED_DIAGNOSTIC' and analysis['samples']==120
assert len(analysis['negativeControls'])==8 and analysis['previousTickRequestInFlightAtInput']==120
verify(analysis['hashes'])
matches=[]
for p in (root/'artifacts/engine-functional/N08/runtime-owner-timeline').glob('run-*/result.json'):
    if str(path) in {str(Path(k).resolve()) for k in read(p).get('artifactHashes',{})}:matches.append(p)
assert len(matches)==1
g=bound(matches[0]);assert g['status']=='PASS' and len(g['cases'])==1 and g['cases'][0]['status']=='PASS'
assert not g['failures'] and not g['skips'] and not g['changedInputs']
verify(g['hashes']);verify(g['artifactHashes'])
prepared=bound(path.parent.parent/'prepared.json')
for key in ['sourceHashes','artifactHashes','projectHashes']:verify(prepared[key])
for name in ['runtime-owner-timeline-build.log','runtime-owner-timeline-marker.log',
    'runtime-owner-timeline-page.log','runtime-owner-timeline-capture.log']:
    bind(base/name)
for name in ['capture-runtime-owner-timeline.mjs','record-runtime-owner-timeline.py']:
    bind(root/'scripts/engine-product'/name)
summary=(
    "Worker架构后补齐普通120输入的Node线程精确时间线；严格同PID/同timeOrigin，按auditId、inputSequence、目标Tick匹配，"
    "120/120样本及8项破坏负控通过。均值：主线程到Worker0.3447ms、输入准入0.1590ms、"
    "接受到派发6.7574ms、派发到原生回执17.9029ms、回执到编码0.0612ms、编码至主线程接收1.3897ms、"
    "主线程投影与发布3.3374ms，合计29.9524ms；编码/发送自身0.8456ms与传递区间重叠，不能再相加。"
    "该输入Tick的账本模拟均值3.3229ms，其余等待14.5801ms仍包含原生定时、传输与回执，不能等同驱动时间。"
    "120次输入均在前一Tick请求在途时到达。源码确认请求携带输入后才在原生session_schedule.admit中等待deadline，"
    "因此提前固定输入是下一项针对性优化方向。诊断窗口P95上界99.0871ms/max132.537ms保留，不替代生产98.2261ms基线。"
    "原未插桩采集器在启动前因44处诊断编辑拒绝运行，已保留；专用适配器逐项校验额外补丁，并保留原3处编辑和120像素/退出断言。"
    "生产代码未改，不新增60Hz资格。"
)
remaining=(
    "下一步设计并验证较晚的输入封装/准入边界，缩短当前接受到派发6.76ms加定时回执17.90ms的链路。"
    "优先让输入在原生截止时刻前仍能被拥有者接收，而非先固定空Tick再睡眠。"
    "先冻结可信调度提示/截止边界、旧会话与暂停停止的取消屏障；不得凭主线程缓存猜目标Tick、"
    "新增逐Tick双往返、提前执行、放宽100ms欠账或丢弃可靠事件。保留共享HostSchedule和无头无时钟语义。"
    "先以隔离候选测输入与Tick节奏，生命周期和完整普通窗通过后才采用；仍保持防闪烁设置。"
    "N08-02仍IMPLEMENTING；Player资格、N06听音、N08管理员堆采样待验收不变。"
)
out=Path(tempfile.mkdtemp(prefix='runtime-owner-timeline-progress-',dir=base));snapshots=[]
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/parent/name
        if p.exists():
            q=out/'before'/parent/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q)
            snapshots.append(dict(original=str(p),snapshot=str(q),sha256=sha(q)))
r=dict(identity='n08-runtime-owner-timeline-progress/1',status='OWNER_INPUT_AND_PUBLICATION_WAITS_MEASURED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),productionChanged=False,
    previous=str(previous_path),previousSha256=sha(previous_path),runtime=runtime,qualification='NOT_RUN',
    summary=summary,next=remaining,analysis=str(path.parent/'runtime-owner-timeline-analysis.json'),
    diagnosticInput=raw['measurement']['input'],hashes=hashes,planSnapshots=snapshots)
result=out/'result.json';result.write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(result),bindings=len(hashes))))
