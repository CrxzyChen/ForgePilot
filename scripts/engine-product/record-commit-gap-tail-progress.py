"""Bind the current diagnostic and the architectural next action, not a performance promotion."""
from pathlib import Path
import datetime,hashlib,json,shutil,sys,tempfile

root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
cache={}
def sha(p):
    p=Path(p).resolve();key=(str(p),p.stat().st_size,p.stat().st_mtime_ns)
    if key not in cache:cache[key]=hashlib.sha256(p.read_bytes()).hexdigest()
    return cache[key]

if len(sys.argv)>1:
    path=Path(sys.argv[1]);record=read(path)
    aliases={str(Path(a['original']).resolve()):a for a in record['planSnapshots']}
    for p,h in record['hashes'].items():
        a=aliases.get(str(Path(p).resolve()))
        target=Path(a['snapshot']) if a and a['sha256']==h else Path(p)
        assert sha(target)==h,str(target)
    log=(base/'commit-gap-tail-planning.log').read_text(encoding='utf-8-sig')
    planning=json.JSONDecoder().raw_decode(log[log.index('{'):])[0]
    assert planning['status']=='PASS_PLAN_AND_ISOLATION' and planning['tasks']==27 and planning['acceptance']==81 and planning['accepted']==20
    final=dict(identity='n08-commit-gap-tail-final-verification/1',status=record['status'],progress=str(path.resolve()),
        progressSha256=sha(path),verifiedBindings=len(record['hashes']),productionChanged=False,productionAdopted=False,
        currentRuntime=record['currentRuntime'],qualification='NOT_RUN',planning=planning,
        currentPlanSha256=sha(root/'docs/development/ENGINE-PLAN.json'),
        remaining='Worker-owned continuous admission/control/publication architecture is not implemented. Existing full-frame, sustained throughput and device qualifications remain incomplete.')
    out=base/'commit-gap-tail-final-verification.json';out.write_text(json.dumps(final,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(out),bindings=len(record['hashes']),status=final['status'])))
    sys.exit(0)

hashes={}
def bind(p):
    p=Path(p).resolve();h=sha(p)
    if str(p) in hashes:assert hashes[str(p)]==h,str(p)
    hashes[str(p)]=h;return p
def bound(p):return read(bind(p))
def verify(entries):
    for p,h in entries.items():assert sha(p)==h,p;bind(p)

contract=bound(root/'docs/development/contracts/N08-COMMIT-GAP-TAIL.json')
verify(contract['sourceHashes'])
assert sha(contract['previous'])==contract['previousSha256']
previous=bound(contract['previous']);prior=bound(previous['progress'])
assert prior['productionAdopted'] is True
assert sha(prior['runtime']['path'])==prior['runtime']['sha256'];bind(prior['runtime']['path'])
assert sha(contract['ordinaryBaseline'])==contract['ordinaryBaselineSha256'];bound(contract['ordinaryBaseline'])
prepared_path=base/'studio-engine-profile-prepared-98wE2j/prepared.json'
prepared=bound(prepared_path)
for group in ['sourceHashes','artifactHashes','projectHashes']:verify(prepared[group])
raw_path=base/'studio-engine-profile-prepared-98wE2j/capture-OKDrqO/result.json'
raw=bound(raw_path)
assert raw['status']=='PASS' and raw['measurement']['drawCallbacks']==4200
assert raw['exit']==dict(code=0,signal=None) and raw['retirement']==dict(checked=13,alive=[])
assert len(raw['negativeControls'])==12 and raw['ledger']['report']['status']=='COMPLETE'
assert raw['ledger']['report']['omitted']==0
analysis=bound(raw_path.parent/'commit-gap-tail-analysis.json');verify(analysis['hashes'])
assert analysis['status']=='VALIDATED_DIAGNOSTIC' and len(analysis['negativeControls'])==6
assert len(analysis['rows'])==3600 and analysis['summary']['joinedPermits']==5400
host=bound(raw_path.parent/'host-wait-phases.json')
assert host['overflow']==host['gcOverflow']==host['activeOwner']==0 and not host['failures']
gates={}
for name,path,count in [
    ('window',root/'artifacts/engine-functional/N08/commit-gap-tail/run-f15mdp/result.json',1),
    ('observer',root/'artifacts/engine-functional/N08/host-wait-observer/run-v79NCO/result.json',3)]:
    value=bound(path)
    assert value['status']=='PASS' and len(value['cases'])==count and not value['failures'] and not value['skips'] and not value['changedInputs']
    verify(value['hashes']);verify(value['artifactHashes'])
    gates[name]=dict(path=str(path),cases=value['cases'])
constants=bound(base/'commit-gap-tail-electron-gc.json')
assert constants['exit']==0 and constants['data']['versions']==raw['startup']['versions']
assert constants['executable']==prepared['electron']
assert constants['sha256']==prepared['sourceHashes'][prepared['electron']]
assert sha(constants['executable'])==constants['sha256']
c=constants['data']['constants']
assert c['NODE_PERFORMANCE_GC_MAJOR']==4 and c['NODE_PERFORMANCE_GC_FLAGS_SCHEDULE_IDLE']==64
large=[host['gc'][i:i+5] for i in range(0,len(host['gc']),5) if host['gc'][i+1]>=10]
assert all(row[2]==4 and int(row[3])&64 for row in large)
over25=[r for r in analysis['rows'] if r['nativeGapMs']>25]
contained=[r['tick'] for r in over25 if r['mainContainedGcMs']>10]
prior_rpc=[r['tick'] for r in over25 if r['priorRpcGcOverlapMs']>10]
current_rpc=[r['tick'] for r in over25 if r['currentRpcGcOverlapMs']>10]
classification=dict(over25ms=len(over25),containedGcOver10ms=contained,priorRpcGcOver10ms=prior_rpc,
    currentRpcGcOver10ms=current_rpc,unionTicks=sorted(set(contained+prior_rpc+current_rpc)),
    largeGcAllWindow=len(large),largeGcKind='MAJOR',largeGcFlag='SCHEDULE_IDLE',
    scope='Temporal intersections, not proof every millisecond of GC delays a native deadline; prior RPC GC may occur outside the exact native completion interval.')
assert len(over25)==25 and len(contained)==6 and len(prior_rpc)==13 and not current_rpc
assert len(classification['unionTicks'])==19

for p in [
    Path(__file__).resolve(),root/'scripts/engine-product/prepare-commit-gap-tail.mjs',
    root/'scripts/engine-product/capture-commit-gap-tail.mjs',root/'scripts/engine-product/analyze-commit-gap-tail.py',
    root/'scripts/engine-product/host-wait-observer.mjs',
    base/'commit-gap-tail-analysis-first-source.py',
    root/'docs/development/ENGINE-DEVELOPMENT.md',root/'docs/design/R16-MEASUREMENT-CONTRACT.json']:
    bind(p)
for name in ['prepare','capture','analysis','analysis-owned','observer']:bind(base/f'commit-gap-tail-{name}.log')

summary=(
    "当前binary-pose版本新增有界宿主阶段/GC诊断，生产源码和二进制未改。普通诊断窗口5401提交/"
    "4200绘制、12负控、暂停和13进程回收通过；按owner/epoch/permit/Tick精确连接5400个许可，"
    "固定热身后3600间隔。宿主阶段量测3项、分析6负控通过；首次wrong-tick负控误改手动首Tick，"
    "修正为有owner的连续Tick后拒绝，原失败和源码保留。当前最长间隔62.5578ms，模拟仅3.1505ms；"
    "前次回执返回至下一chunk开始的严格包围区间53.9804ms，其中完成写入至下一许可53.8288ms、"
    "同主线程GC交集36.4714ms。记账平均0.0994ms，complete排队平均0.00875ms，不是主要耗时。"
    "25个>25ms间隔中，6个在严格包围区间与>10ms主GC重叠，另13个与前次RPC等待中的>10ms"
    "主GC重叠；后13个不能精确定位到原生完成前后，6个剩余长间隔也未归因。实测Electron44.1.1/"
    "Node24.19.0常量与启动版本/二进制匹配，全窗口>=10ms的GC均为major+SCHEDULE_IDLE，"
    "不据总GC占比排除其尾延迟影响，也不把全部重叠时间当可消除等待。未改GC策略。"
    "主线程当前仍逐Tick接时钟许可、派发Worker和发送complete，编辑器主GC可阻断这条必等链；"
    "下一步优先把连续调度与权威推进放入会话Worker，主线程保留有界控制/观察边界。"
    "提交完成间隔还包含模拟耗时变化，P95=18.0636ms本身不是新增的60Hz失败门槛；既定持续"
    "吞吐、完整帧P95<=16.7ms、输入P95<=100ms、60分钟/设备资格原样保留。平均59.999458Hz"
    "和本次诊断PASS不证明全部资格，绘制间隔P95仍33.4ms。呈现配置不改，无新输入或人工"
    "无闪烁验收。N08-02保持IMPLEMENTING、验收NOT_RUN，旧过载及听音/管理员堆待验收不撤销。"
)
remaining=(
    "已测明主线程逐Tick许可/派发/complete链会受idle major GC阻断：本轮最长62.5578ms中"
    "53.8288ms位于complete写入至下一许可，GC交集36.4714ms；25个>25ms间隔有19个伴随"
    ">10ms主GC（6个严格包围、13个前次RPC中，仅时序重叠）。不要继续优先压缩平均0.0994ms"
    "记账或0.00875ms complete队列，也不要仅关GC/改阈值。下一步设计并实现Worker拥有连续"
    "Tick准入/推进的普通路径，复用共用原生HostSchedule，消除每Tick必等主线程回执；主线程"
    "仅作有界控制与观察。实现前冻结输入有效Tick、可靠事件/审计确认、有限在途提交/背压、"
    "暂停/单步/保存/恢复/换场景/关闭/Worker复用、已知与未知失败结果；新边界要显式版本化。"
    "用受控主线程阻塞和真实普通窗口证明权威推进不再逐Tick等待主线程，同时完整状态、输入、"
    "生命周期等价，保持1198/32actor、100ms债务保护、不闪烁呈现配置。不能只做独立快循环"
    "基准或增大缓冲后声称集成完成。持续提交与完整帧资格按原规范分别验证，提交完成间隔"
    "P95不是另设资格门槛；未归因长间隔和旧过载继续保留。"
)
out=Path(tempfile.mkdtemp(prefix='commit-gap-tail-progress-',dir=base));snapshots=[]
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/parent/name
        if p.exists():
            dest=out/'before'/parent/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,dest)
            snapshots.append(dict(original=str(p),snapshot=str(dest),sha256=sha(dest)))
record=dict(identity='n08-commit-gap-tail-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='MAIN_THREAD_GC_EXPOSED_IN_REQUIRED_TICK_HANDOFF',productionChanged=False,productionAdopted=False,
    qualification='NOT_RUN',previous=contract['previous'],previousProgress=previous['progress'],
    currentRuntime=prior['runtime'],summary=summary,next=remaining,gates=gates,
    measurements=analysis['summary'],classification=classification,largest=analysis['largest'],
    analysis=str(raw_path.parent/'commit-gap-tail-analysis.json'),hashes=hashes,planSnapshots=snapshots)
result=out/'result.json';result.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),status=record['status'])))
