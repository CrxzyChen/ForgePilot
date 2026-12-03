"""Retain only the measured candidate; verify evidence and unchanged qualification."""
from pathlib import Path
import datetime,hashlib,json,shutil,sys,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
if len(sys.argv)>1:
    progress_path=Path(sys.argv[1]).resolve();record=read(progress_path)
    aliases={r['original']:r for r in read(record['snapshots'])}
    used=[]
    for p,h in record['hashes'].items():
        if sha(p)==h:continue
        assert p in aliases,p
        a=aliases[p];assert sha(a['snapshot'])==h==a['sha256'];used.append(a)
    plan=read(root/'docs/development/ENGINE-PLAN.json')
    task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
    assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
    assert progress_path.relative_to(root).as_posix() in task['evidence']
    logs={}
    for name in ['live-controller-sync.log','live-controller-planning.log','live-controller-lint.log']:
        p=base/name;logs[str(p)]=sha(p)
    planning=[json.loads(s) for s in (base/'live-controller-planning.log').read_text(encoding='utf-8-sig').splitlines() if s.startswith('{"identity"')]
    assert len(planning)==1 and planning[0]['status']=='PASS_PLAN_AND_ISOLATION'
    assert (planning[0]['tasks'],planning[0]['acceptance'],planning[0]['accepted'])==(27,81,20)
    assert not (base/'live-controller-lint.log').read_text(encoding='utf-8-sig').strip()
    final=dict(identity='n08-live-controller-final-verification/1',status=record['status'],
        progress=str(progress_path),progressSha256=sha(progress_path),verifiedBindings=len(record['hashes']),
        productionAdopted=True,qualification='NOT_RUN',historicalPlanAliases=used,logs=logs,
        remaining='N08-02 IMPLEMENTING; original overload and full60Hz/presentation qualification remain unresolved.')
    p=base/'live-controller-final-verification.json';p.write_text(json.dumps(final,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(p),bindings=len(record['hashes']),status=record['status'])))
    raise SystemExit(0)
hashes={}
def bind(p):
    p=Path(p).resolve();hashes[str(p)]=sha(p);return p
def bound(p):return read(bind(p))
def verify(mapping):
    for p,h in mapping.items():
        assert sha(p)==h,p
        hashes[p]=h
previous_path=base/'native-thread-cost-final-verification.json';previous=bound(previous_path);bind(previous['progress'])
build_path=base/'live-controller-build-dg1d5vq5/result.json';built=bound(build_path)
assert built['status']=='PASS' and built['changedInputs']==[]
assert [len(r['cases']) for r in built['runs']]==[1,44,23,0]
for run in built['runs']:
    assert run['exit']==0 and run['status']=='PASS'
    assert all(s=='ok' for _,s in run['cases'])
    assert sha(run['log'])==run['logHash'];bind(run['log'])
verify(built['hashes']);verify(built['binaries'])
gates={}
for name,path in [
    ('paired',root/'artifacts/engine-functional/N08/live-controller-borrow/run-PHoiak/result.json'),
    ('window',root/'artifacts/engine-functional/N08/studio-engine-profile-window/run-4rMWsA/result.json'),
    ('input',root/'artifacts/engine-functional/N08/block128-production/run-1DIj89/result.json')]:
    gate=bound(path);assert gate['status']=='PASS' and len(gate['cases'])==1 and not gate['failures'] and not gate['skips']
    verify(gate['hashes']);verify(gate['artifactHashes']);gates[name]=dict(path=str(path),cases=gate['cases'])
paired=gates['paired']['cases'][0]['details']
assert paired['ticks']==1200 and paired['samples']==600 and paired['retired']==2 and paired['regressionFraction']<=.05
window_path=base/'studio-engine-profile-prepared-IvcSmY/capture-PbUz7q/result.json'
input_path=base/'input-capture-page-prepared-qCbfq4/capture-27OuK6/result.json'
window=bound(window_path);inputs=bound(input_path)
for value in [window,inputs]:
    assert value['status']=='PASS' and value['retirement']==dict(checked=13,alive=[])
    assert value['exit']==dict(code=0,signal=None)
    assert value['ledger']['report']['status']=='COMPLETE' and value['ledger']['report']['omitted']==0
assert len(window['negativeControls'])==12
assert window['measurement']['drawCallbacks']==4200
input_measure=inputs['measurement']['input']
assert input_measure['samples']==120 and input_measure['budget']=='PASS' and input_measure['p95UpperBoundMs']<=100
assert inputs['webglContext']['preserveDrawingBuffer'] is True and inputs['webglContext']['desynchronized'] is False
for name in ['studio-engine-profile-prepared-IvcSmY','input-composed-marker-prepared-p0cELm','input-capture-page-prepared-qCbfq4']:
    prepared=bound(base/name/'prepared.json')
    for group in ['sourceHashes','artifactHashes','projectHashes']:verify(prepared[group])
companion=bound(base/'live-controller-player-companion-qwzbh407/result.json')
assert len(companion['historicalSourceAliases'])==3
for a in companion['historicalSourceAliases']:assert sha(a['snapshot'])==a['sha256']
contract_path=root/'docs/development/contracts/N08-LIVE-CONTROLLER-BORROW.json';contract=bound(contract_path)
for row in contract['snapshots']:
    assert sha(row['snapshot'])==row['sha256'];bind(row['snapshot']);bind(row['source'])
for p in [
    root/'scripts/engine-product/build-live-controller-borrow.py',
    root/'scripts/engine-product/check-live-controller-borrow.mjs',Path(__file__).resolve(),
    base/'live-controller-build-aq_2k37f/cargo-0.log',
    base/'live-controller-build-aq_2k37f/runs.json']:
    bind(p)
for name in ['build','build-fixtures','paired','prepare','prepare-corrected','window','input-prepare','pixel-prepare','input','lint']:
    bind(base/f'live-controller-{name}.log')
summary=(
    "保留控制器活跃阶段只读借用：控制器状态/参数、动作状态、变形检查沿原view/read_ref校验读取"
    "当前Tick值，去除4处整组件Value副本路径；动作seek也即时借用。控制器只缓存源准入的"
    "最多8个参数字段名，解码直接读已完整校验的字段，不构造临时参数JSON，不缓存状态或跳过"
    "值/程序验证。旧解码差分1项、原动画44项、会话23项均通过，覆盖同Tick写入、暂停/速度/"
    "过渡/事件、错误和恢复。1200Tick成对完整状态/画面/UI/音频/物理存档一致，600样本回执mean "
    f"{paired['meanReceiptMs'][0]:.4f}→{paired['meanReceiptMs'][1]:.4f}ms，"
    f"本轮约减少{-paired['regressionFraction']*100:.2f}%，不作为稳定收益保证。"
    "普通入口5283提交/4200绘制PASS，提交平均59.999649Hz、间隔P9518.0863ms、max47.877ms，"
    "绘制起始间隔P9533.3ms；12负控、暂停和13进程回收通过。120输入P95上界"
    f"{input_measure['p95UpperBoundMs']:.4f}ms，100ms预算PASS，含capturePage观察开销、不是物理输入/扫描输出。"
    "源路径、预算、负载及不闪烁配置保留；新Player运行资格未声称，旧Player仅作编译预检并绑定"
    "原源码快照。初始隔离夹具缺失和旧预检源码绑定失败保留。旧长窗过载仍未解决，N08-02"
    "保持IMPLEMENTING、全部验收NOT_RUN。"
)
remaining=(
    "控制器当前值借用和字段名复用已进入普通运行源码，勿重复把这些副本消除算作新进展。"
    "按当前成本继续减少每Tick必须完成的原生姿态/宿主转换或控制交接，先量化主要等待边界，"
    "保留实时写入可见性、权威顺序、输入/事件、暂停保存替换和失败回执。候选窗口及120输入"
    "通过只支持本次保留；提交间隔P9518.0863ms、绘制间隔P9533.3ms和原3172Tick过载仍"
    "不支持稳定60Hz/60FPS。下一轮使用本次实际新二进制及源码绑定，不能继续把旧"
    "clock-candidate-runtime当当前运行时。保留1198/32actor、100ms保护、不闪烁配置，"
    "N06听音和N08管理员堆待验收边界。"
)
out=Path(tempfile.mkdtemp(prefix='live-controller-progress-',dir=base));snapshots=[]
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/parent/name
        if p.exists():
            dest=out/'before'/parent/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,dest)
            snapshots.append(dict(original=str(p),snapshot=str(dest),sha256=sha(dest)))
snapshot_path=out/'plan-snapshots.json';snapshot_path.write_text(json.dumps(snapshots,indent=2),encoding='utf-8')
candidate=next(p for p in built['binaries'] if p.endswith('game-runtime.exe'))
record=dict(identity='n08-live-controller-progress/1',status='RETAINED_LIVE_VALUE_BORROW_60HZ_UNQUALIFIED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous_path),previousProgress=previous['progress'],
    productionChanged=True,productionAdopted=True,qualification='NOT_RUN',summary=summary,next=remaining,
    runtime=dict(path=candidate,sha256=built['binaries'][candidate],buildReceipt=str(build_path)),
    paired=paired,window=window['measurement'],input=input_measure,gates=gates,
    visualScope='Presenter source and actual context configuration unchanged; earlier user no-flicker report is not a new manual observation.',
    playerScope=companion['scope'],hashes=hashes,snapshots=str(snapshot_path))
result=out/'result.json';result.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),status=record['status'])))
