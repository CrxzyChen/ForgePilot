"""Record measured binary pose delivery; never promote this to full 60Hz qualification."""
from pathlib import Path
import datetime, hashlib, json, shutil, sys, tempfile

root=Path.cwd()
base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
cache={}
def sha(p):
    p=Path(p).resolve()
    key=(str(p),p.stat().st_size,p.stat().st_mtime_ns)
    if key not in cache:cache[key]=hashlib.sha256(p.read_bytes()).hexdigest()
    return cache[key]

if len(sys.argv)>1:
    path=Path(sys.argv[1]);record=read(path)
    aliases={str(Path(a['original']).resolve()):a for a in record['planSnapshots']}
    count=0
    for p,h in record['hashes'].items():
        candidate=Path(p);a=aliases.get(str(candidate.resolve()))
        if a and a['sha256']==h:candidate=Path(a['snapshot'])
        assert sha(candidate)==h,str(candidate)
        count+=1
    planning_text=(base/'binary-pose-planning.log').read_text(encoding='utf-8-sig')
    planning=json.JSONDecoder().raw_decode(planning_text[planning_text.index('{'):])[0]
    assert planning['status']=='PASS_PLAN_AND_ISOLATION' and planning['tasks']==27 and planning['acceptance']==81 and planning['accepted']==20
    final=dict(identity='n08-binary-pose-final-verification/1',status=record['status'],progress=str(path.resolve()),
        progressSha256=sha(path),verifiedBindings=count,productionAdopted=True,qualification='NOT_RUN',
        historicalPlanAliases=list(aliases),planning=planning,
        currentPlanSha256=sha(root/'docs/development/ENGINE-PLAN.json'),
        remaining='N08-02 IMPLEMENTING; original overload and stable60Hz/presentation qualification remain unresolved.')
    final_path=base/'binary-pose-final-verification.json'
    final_path.write_text(json.dumps(final,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(final_path),verifiedBindings=count,status=final['status'])))
    sys.exit(0)

hashes={}
def bind(p):
    p=Path(p).resolve();h=sha(p)
    if str(p) in hashes:assert hashes[str(p)]==h,str(p)
    hashes[str(p)]=h
    return p
def bound(p):return read(bind(p))
def verify(values,aliases=None):
    for p,h in values.items():
        target=Path(p).resolve()
        if aliases:target=Path(aliases.get((str(target),h),target))
        assert sha(target)==h,str(target)
        bind(target)

contract=bound(root/'docs/development/contracts/N08-BINARY-POSE-FRAME.json')
previous=bound(contract['previous'])
assert sha(contract['previous'])==contract['previousSha256']
bound(previous['progress'])
assert sha(contract['baselineRuntime'])==contract['baselineRuntimeSha256']
bind(contract['baselineRuntime'])
for row in contract['snapshots']:
    assert sha(row['snapshot'])==row['sha256'];bind(row['snapshot']);bind(row['source'])
baseline=bound(Path(contract['baseline'])/'baseline-host.json')
assert sha(baseline['bundle'])==baseline['sha256'];bind(baseline['bundle'])
old_sources={str(Path(s['source']).resolve()):s for s in contract['snapshots']}
for p,h in baseline['sources'].items():
    original=Path(p).resolve();row=old_sources.get(str(original))
    target=Path(row['snapshot']) if row else original
    assert sha(target)==h,str(target);bind(target)

build_path=base/'binary-pose-build-7gyw40vx/result.json'
built=bound(build_path)
assert built['status']=='PASS' and [len(r['cases']) for r in built['runs']]==[24,18,0]
for run in built['runs']:
    assert run['status']=='PASS' and run['exit']==0
    assert all(case[1]=='ok' for case in run['cases'])
    assert sha(run['log'])==run['logHash'];bind(run['log'])
verify(built['hashes']);verify(built['binaries'])

out=Path(tempfile.mkdtemp(prefix='binary-pose-progress-',dir=base))
# Preserve the exact failed test sources, reconstructed from the two reviewed
# fixture fixes and checked against each original gate's immutable hash.
delivery_source=root/'scripts/engine-product/check-binary-pose-delivery.mjs'
current=delivery_source.read_text(encoding='utf-8')
failed_sources=[]
for run,first in [('run-8Xqexh',True),('run-TlrJkP',False)]:
    path=root/'artifacts/engine-functional/N08/binary-pose-delivery'/run/'result.json'
    gate=bound(path);assert gate['status']=='FAIL' and not gate['skips']
    source=current.replace('values:new Uint8Array(wire.values.slice(0))','values:new Uint8Array(wire.values)')
    if first:
        source=source.replace('structuredClone(wire.observation).actors.map','wire.observation.actors.map')
        source=source.replace('assert.deepEqual(structuredClone(repeated),latest)','assert.deepEqual(repeated,latest)')
    saved=out/(run+'-delivery-source.mjs');saved.write_bytes(source.encode('utf-8'))
    expected=next(h for p,h in gate['hashes'].items() if Path(p).resolve()==delivery_source.resolve())
    assert sha(saved)==expected,run
    verify(gate['hashes'],{(str(delivery_source.resolve()),expected):saved})
    verify(gate['artifactHashes'])
    failed_sources.append(dict(gate=str(path),snapshot=str(saved),sha256=expected,
        failures=[c['id'] for c in gate['failures']],scope='Test fixture comparison/ownership errors, preserved; no production assertion removed.'))

gates={}
for name,relative,count in [
    ('client','binary-pose-client/run-ssT2uC',4),
    ('delivery','binary-pose-delivery/run-Iwgp6G',4),
    ('paired','binary-pose-borrow/run-MGnVqe',1),
    ('window','studio-engine-profile-window/run-MoHNTC',1),
    ('input','block128-production/run-sL6UNo',1)]:
    path=root/'artifacts/engine-functional/N08'/relative/'result.json'
    gate=bound(path)
    assert gate['status']=='PASS' and len(gate['cases'])==count and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    assert all(c['status']=='PASS' for c in gate['cases'])
    verify(gate['hashes']);verify(gate['artifactHashes'])
    gates[name]=dict(path=str(path),cases=gate['cases'])

paired=gates['paired']['cases'][0]['details']
assert paired['ticks']==1200 and paired['samples']==600 and paired['retired']==2 and paired['regressionFraction']<=.05
window=bound(base/'studio-engine-profile-prepared-Q2LIHk/capture-0pI801/result.json')
inputs=bound(base/'input-capture-page-prepared-Y9LkHM/capture-eeBdnD/result.json')
for value in [window,inputs]:
    assert value['status']=='PASS' and value['exit']==dict(code=0,signal=None)
    assert value['retirement']==dict(checked=13,alive=[])
    assert value['ledger']['report']['status']=='COMPLETE' and value['ledger']['report']['omitted']==0
assert len(window['negativeControls'])==12 and window['measurement']['drawCallbacks']==4200
assert inputs['negativeControls']==[]
input_measure=inputs['measurement']['input']
assert input_measure['samples']==120 and input_measure['budget']=='PASS' and input_measure['p95UpperBoundMs']<=100
assert inputs['webglContext']['preserveDrawingBuffer'] is True and inputs['webglContext']['desynchronized'] is False
for name in ['studio-engine-profile-prepared-Q2LIHk','input-composed-marker-prepared-oVl3jP','input-capture-page-prepared-Y9LkHM']:
    prepared=bound(base/name/'prepared.json')
    for group in ['sourceHashes','artifactHashes','projectHashes']:verify(prepared[group])
companion=bound(base/'binary-pose-player-companion-1_p_xyvf/result.json')
verify(companion['hashes']);verify(companion['binaries'])
for a in companion['historicalSourceAliases']:assert sha(a['snapshot'])==a['sha256'];bind(a['snapshot'])
for p in [
    root/'scripts/engine-product/build-binary-pose.py',root/'scripts/engine-product/check-binary-pose-client.mjs',
    delivery_source,root/'scripts/engine-product/check-binary-pose-paired.mjs',Path(__file__).resolve(),
    root/'studio/runtime-host/adapters/native-binary-pose-frame.ts',root/'docs/ENGINE-FRAMEWORK-WORKFLOW.md',
    root/'artifacts/r10-native-reply-frame-v1/run-K28gUX/result.json']:
    if p.exists():bind(p)
for name in ['build','client','client-corrected','typecheck','lint','legacy-client','legacy-frame','delivery',
    'delivery-corrected','delivery-owned-oracle','paired','paired-identity','prepare','window','input-prepare','pixel-prepare','input']:
    bind(base/f'binary-pose-{name}.log')

summary=(
    "普通Studio合并Tick已显式采用native-animation-pose-binary-f64/1：NBF1有界长度帧携带结构化"
    "JSON回执/语义布局和完整LE f64数值体，移除每Tick压缩、Base64、解压；仍作一次独立数值副本"
    "与完整身份/资源/数值校验，不引入跨Tick缓存或额外往返。分片/长度/版本/尾部/超时/退出失败"
    "关闭连接、禁止回退重试；已知提交后的姿态错误保留账本并退休会话。Rust会话24项、进程18项、"
    "新宿主4+4项及既有客户端/帧回归通过，涵盖最大963072字节、signed zero、晚段非有限数值、"
    "6组真实已提交错误、15组解码负控、12组部分帧生命周期。冻结旧宿主/旧运行时与候选1200Tick"
    "完整状态、f64画面、UI、音频、物理存档一致，600测量样本平均回执"
    f"{paired['meanReceiptMs'][0]:.4f}→{paired['meanReceiptMs'][1]:.4f}ms，本次减少约{-paired['regressionFraction']*100:.2f}%。"
    "普通窗口5411提交/4200绘制通过，12负控、暂停和13进程回收；平均59.997656Hz，"
    "提交间隔P95=18.6483ms/max62.1614ms，绘制起始间隔P95=33.4ms，仍非稳定60Hz/60FPS。"
    f"120输入P95上界={input_measure['p95UpperBoundMs']:.4f}ms/max={input_measure['maxUpperBoundMs']:.4f}ms，"
    "100ms P95预算通过；含capturePage PNG观察耗时，不是物理键盘/扫描输出。新格式不保证更低"
    "输入P95：上一轮为87.4718ms。呈现配置未改，用户此前无闪烁反馈不扩展为本轮新人工验收。"
    "首轮Node语法不支持、测试Buffer/Uint8Array比较及共享对照副本、路径与哈希身份混淆的失败"
    "均保留；未删原断言或放宽预算。Player仅沿用编译/图像预检伴随程序，不声称新Player资格。"
    "N08-02仍IMPLEMENTING、全部验收NOT_RUN，原3172Tick过载失败继续有效。"
)
remaining=(
    "姿态二进制帧已进入普通合并Tick，勿再重复规划移除该路径的压缩/Base64/解压。"
    "保留完整准入、单请求顺序、失败会话和已知/未知提交边界；继续测量并缩短原生模拟/姿态与"
    "Worker提交消费中的必等调用，针对重复转换和交接调整，而非仅移动校验或改观察口径。"
    "本轮7.6290→7.0089ms成对回执及窗口/输入预算通过不证明稳定60Hz：提交P9518.6483ms、"
    "绘制间隔P9533.4ms，原过载原因仍待解决。保持1198/32actor、100ms保护及不闪烁呈现配置；"
    "N06听音、N08管理员堆等待验收继续保留。后续对照使用本轮binary-pose构建及完整源码绑定。"
)
snapshots=[]
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/parent/name
        if p.exists():
            dest=out/'before'/parent/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,dest)
            snapshots.append(dict(original=str(p),snapshot=str(dest),sha256=sha(dest)))
candidate=next(p for p in built['binaries'] if p.endswith('game-runtime.exe'))
record=dict(identity='n08-binary-pose-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='RETAINED_BINARY_POSE_DELIVERY_60HZ_UNQUALIFIED',productionChanged=True,productionAdopted=True,qualification='NOT_RUN',
    previous=contract['previous'],previousProgress=previous['progress'],summary=summary,next=remaining,
    runtime=dict(path=candidate,sha256=built['binaries'][candidate],buildReceipt=str(build_path)),
    paired=paired,window=window['measurement'],input=input_measure,gates=gates,failedTestSources=failed_sources,
    visualScope='Renderer configuration unchanged; earlier user no-flicker observation retained, no new manual observation claimed.',
    playerScope=companion['scope'],hashes=hashes,planSnapshots=snapshots)
result=out/'result.json';result.write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),status=record['status'])))
