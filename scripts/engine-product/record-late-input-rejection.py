"""Preserve both rejected candidates and prove restoration of the adopted path."""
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
    aliases={(s['original'],s['sha256']):s['snapshot'] for s in r['planSnapshots']}
    for p,h in r['hashes'].items():assert sha(aliases.get((p,h),p))==h,p
    text=(base/'late-input-rejection-planning.log').read_text(encoding='utf-8-sig')
    planning=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status']=='PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'],planning['acceptance'],planning['accepted'])==(27,81,20)
    final=dict(identity='n08-late-input-rejection-final/1',status=r['status'],progress=str(path),
        progressSha256=sha(path),verifiedBindings=len(r['hashes']),productionAdopted=False,
        restoredProduction=True,currentRuntime=r['runtime'],ordinaryPrepared=r['prepared'],
        qualification='NOT_RUN',planning=planning,currentPlanSha256=sha(root/'docs/development/ENGINE-PLAN.json'),
        remaining=r['next'])
    target=base/'late-input-rejection-final-verification.json'
    target.write_text(json.dumps(final,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(target),bindings=len(r['hashes']))));sys.exit(0)
assert len(sys.argv)==3,'Pass restored owner and Worker lifecycle gate result paths.'
hashes={};aliases={}
def bind(p):
    p=Path(p).resolve();h=sha(p);assert str(p) not in hashes or hashes[str(p)]==h
    hashes[str(p)]=h;return p
def bound(p):return read(bind(p))
def verify(entries):
    for p,h in entries.items():
        original=str(Path(p).resolve())
        target=original if sha(original)==h else aliases.get((original,h))
        assert target and sha(target)==h,original
        bind(target)
restore_path=base/'late-input-rejected-jyrvljz2/restoration.json';restored=bound(restore_path)
assert restored['status']=='RESTORED_ADOPTED_SOURCES_CANDIDATE_PRESERVED'
assert sum(r['changed'] for r in restored['rows'])==10
for r in restored['rows']:
    assert sha(r['source'])==r['restoreSha256']
    assert sha(r['restoreSnapshot'])==r['restoreSha256']
    assert sha(r['candidateSnapshot'])==r['candidateSha256']
    for p in [r['source'],r['restoreSnapshot'],r['candidateSnapshot']]:bind(p)
    aliases[(r['source'],r['candidateSha256'])]=r['candidateSnapshot']
for name in ['N08-LATE-INPUT-ADMISSION.json','N08-LATE-INPUT-IDLE-PUBLICATION.json',
    'N08-LATE-INPUT-PERSISTENCE-COVERAGE.json','N08-LATE-INPUT-ATOMIC-WAIT.json',
    'N08-LATE-INPUT-PERSISTENCE-FAULT-COVERAGE.json']:
    c=bound(root/'docs/development/contracts'/name)
    for r in c['snapshots']:
        assert sha(r['snapshot'])==r['sha256'];bind(r['snapshot'])
        aliases[(r['source'],r['sha256'])]=r['snapshot']
    verify(c.get('evidence',{}))
profile=bound(root/'docs/development/contracts/N08-LATE-INPUT-WAKE-PROFILE.json')
verify(profile['sourceHashes']);verify(profile['evidence'])
previous_path=base/'runtime-owner-timeline-final-verification.json';previous=bound(previous_path)
assert sha(previous['progress'])==previous['progressSha256'];bound(previous['progress'])
adoption_path=Path(previous['productionAdoption']);adoption=bound(adoption_path)
assert sha(adoption['progress'])==adoption['progressSha256']
adopted=bound(adoption['progress'])
for r in adopted['planSnapshots']:
    assert sha(r['snapshot'])==r['sha256']
    aliases[(r['original'],r['sha256'])]=r['snapshot']
verify(adopted['hashes'])
runtime=adoption['currentRuntime'];assert sha(runtime['path'])==runtime['sha256']
gate_results={}
def check_gate(path,count,failed=0):
    g=bound(path)
    assert len(g['cases'])==count and g['status']==('FAIL' if failed else 'PASS')
    assert len(g['failures'])==failed and sum(c['status']=='FAIL' for c in g['cases'])==failed
    assert sum(c['status']=='PASS' for c in g['cases'])==count-failed
    assert not g['skips'] and not g['changedInputs']
    verify(g['hashes']);verify(g.get('artifactHashes',{}))
    return dict(path=str(Path(path).resolve()),cases=count,failed=failed)
for task,run,count,failed in [
    ('session-schedule-owner','AKpudP',8,0),('session-schedule-owner','VtugC5',9,0),
    ('session-schedule-native','z2bKe8',4,0),('runtime-owner-lifecycle','x1LVcm',11,0),
    ('session-schedule-render-lifecycle','YJpnId',6,0),
    ('session-schedule-persistence-lifecycle','N0SVIh',6,1),
    ('session-schedule-persistence-lifecycle','7wQBT5',6,1),
    ('session-schedule-persistence-lifecycle','C2KO6o',6,0),
]:
    p=root/f'artifacts/engine-functional/N08/{task}/run-{run}/result.json'
    gate_results[task+'/'+run]=check_gate(p,count,failed)
gate_results['restored-owner']=check_gate(sys.argv[1],4)
gate_results['restored-worker']=check_gate(sys.argv[2],10)
build=bound(base/'late-input-build-99i9tl5t/result.json')
assert build['status']=='PASS' and not build['changedInputs']
verify(build['hashes']);verify(build['binaries'])
assert len(build['runs'])==3
for i,r in enumerate(build['runs']):
    assert r['status']=='PASS' and r['exit']==0 and sha(r['log'])==r['logHash'];bind(r['log'])
    if i<2:assert len(r['cases'])==[24,22][i] and all(c[1]=='ok' for c in r['cases'])
captures={}
for name,relative,task,run in [
    ('timerWindow','studio-engine-profile-prepared-tqV5FJ/capture-2DM3Je/result.json','session-schedule-window','e4mov3'),
    ('timerInput','input-capture-page-prepared-II981W/capture-CXyHqN/result.json','block128-production','6ph9TY'),
    ('wakeDiagnostic','studio-engine-profile-prepared-oEP8fE/capture-nzU1kx/result.json','late-input-wake-window','zXGSSq'),
    ('atomicWindow','studio-engine-profile-prepared-doofQ1/capture-caLr0Q/result.json','session-schedule-window','HVlQra'),
]:
    p=base/relative;raw=bound(p)
    assert raw['status']=='PASS' and raw['exit']==dict(code=0,signal=None)
    assert not raw.get('forcedCleanup') and not raw.get('logOverflow')
    census=bound(p.parent/'owned.json')
    assert census and len(census)==len({(x['pid'],x['birth']) for x in census})
    assert raw['retirement']==dict(checked=len(census),alive=[])
    ledger=raw['ledger']['report']
    assert ledger['closed'] and ledger['status']=='COMPLETE' and ledger['omitted']==0
    if name=='timerInput':
        assert raw['measurement']['input']['samples']==120 and raw['negativeControls']==[]
        assert raw['webglContext']['preserveDrawingBuffer'] is True and raw['webglContext']['desynchronized'] is False
    else:assert raw['measurement']['drawCallbacks']==4200 and len(raw['negativeControls'])==12
    prepared=bound(p.parent.parent/'prepared.json')
    for key in ['sourceHashes','artifactHashes','projectHashes']:verify(prepared[key])
    gate_results[name]=check_gate(root/f'artifacts/engine-functional/N08/{task}/run-{run}/result.json',1)
    captures[name]=raw['measurement']
wake=bound(base/'studio-engine-profile-prepared-oEP8fE/capture-nzU1kx/late-input-wake-analysis.json')
assert wake['status']=='VALIDATED_DIAGNOSTIC' and len(wake['rows'])==3600 and len(wake['negativeControls'])==6
assert wake['summary']['nativeGapsOver25ms']==wake['summary']['over25WithWakeLatenessOver5ms']==277
verify(wake['hashes'])
for name in ['late-input-restored-owner.log','late-input-restored-lifecycle.log','late-input-restored-typecheck.log']:
    bind(base/name)
bind(__file__)
summary=(
    "实现并验证迟输入封装候选：原生resume相对截止提示、Worker取消保护、等待期间发布已提交帧，"
    "后又验证Atomics.waitAsync候选。Rust24会话/22进程适配、9调度、4真实协议、11Worker生命周期、6展示和6存档通过；"
    "两项原存档故障场景因不再偶发逾期而未触发，原FAIL保留，加入明确25ms逾期刺激后原断言通过。"
    "但性能反驳采用：setTimeout候选输入均值74.46->66.44ms/P95上界98.2261->93.6325ms，"
    "max107.1772->140.3993ms；完整窗Tick间隔P95=22.6409/max32.2243ms，劣于基线17.6834/max21.3243ms。"
    "诊断3600间隔+6负控：277/277个>25ms间隔伴随>5ms晚醒，晚醒P95=11.9709ms，空闲发布P95=2.3777ms；"
    "此区间包含Worker任务/GC/定时调度，未独占归因OS定时器。原子等待普通窗仍P95=23.4830/max34.9758ms，"
    "平均59.998469Hz不能掩盖Tick尾部回归，未再花成本测其120输入。两候选均REJECTED_NOT_ADOPTED。"
    "已保存全部候选源与构建，按起始快照精确恢复10个修改文件到已采用的控制Worker基线，"
    "重新验证原4调度+10Worker生命周期及类型检查。原生产控制Worker/释放信用仍保留，"
    "不闪烁配置、已有失败和所有待验收边界不变。"
)
remaining=(
    "下一步优先设计并实现原生自主推进与有界输入/控制信箱，使原生HostSchedule在自己的准入边界收取输入，"
    "不再要求Worker每Tick准时醒来、封装并往返一次请求。不得继续通过重复微调Worker定时毫秒值代替架构工作。"
    "先冻结输入实际Tick/序号归属、异步提交与回执排序、可靠事件信用、暂停/停止/恢复与旧会话退休屏障；"
    "保持单一原生世界、共享HostSchedule、无头确定性、原有100ms欠账与失败会话规则。"
    "复用现有编译、姿态二进制协议、输入释放/审计和存档语义，集成普通Studio后验证完整窗口和120输入。"
    "当前生产仍为已采用的studio-runtime-owner/1 + engine-session-schedule/1，runtime为7e6485a6…；"
    "N08-02仍IMPLEMENTING，Player资格、N06听音和N08管理员堆采样待验收。"
)
out=Path(tempfile.mkdtemp(prefix='late-input-rejection-progress-',dir=base));snapshots=[]
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/parent/name
        if p.exists():
            q=out/'before'/parent/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q)
            snapshots.append(dict(original=str(p),snapshot=str(q),sha256=sha(q)))
r=dict(identity='n08-late-input-rejection-progress/1',status='CANDIDATES_REJECTED_ADOPTED_WORKER_RESTORED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),productionAdopted=False,restoredProduction=True,
    previous=str(previous_path),previousSha256=sha(previous_path),adoptedProduction=str(adoption_path),
    runtime=runtime,prepared=adoption['ordinaryPrepared'],restoration=str(restore_path),qualification='NOT_RUN',
    summary=summary,next=remaining,gates=gate_results,candidates=captures,wakeDiagnostic=wake['summary'],
    hashes=hashes,planSnapshots=snapshots)
result=out/'result.json';result.write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(result),bindings=len(hashes))))
