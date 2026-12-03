"""Bind ordinary autonomous-Tick evidence, retaining failures and device limits."""
from pathlib import Path
import datetime, hashlib, json, shutil, statistics, sys, tempfile

root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
cache={}
def sha(path):
    p=Path(path).resolve();key=(str(p),p.stat().st_size,p.stat().st_mtime_ns)
    if key not in cache:cache[key]=hashlib.sha256(p.read_bytes()).hexdigest()
    return cache[key]

if len(sys.argv)==3 and sys.argv[1]=='verify':
    path=Path(sys.argv[2]).resolve();r=read(path)
    for p,h in r['hashes'].items():assert sha(p)==h,p
    text=(base/'run-loop-ordinary-planning.log').read_text(encoding='utf-8-sig')
    planning=json.JSONDecoder().raw_decode(text[text.index('{'):])[0]
    assert planning['status']=='PASS_PLAN_AND_ISOLATION'
    assert (planning['tasks'],planning['acceptance'],planning['accepted'])==(27,81,20)
    target=base/'run-loop-ordinary-final-verification.json';assert not target.exists()
    final=dict(identity='n08-run-loop-ordinary-final/1',status=r['status'],progress=str(path),progressSha256=sha(path),
        verifiedBindings=len(r['hashes']),ordinarySourceAdopted=True,installedClientChanged=False,
        currentRuntime=r['currentRuntime'],window=r['window'],input=r['input'],gates=r['gates'],
        qualification='NOT_RUN',planning=planning,currentPlanSha256=sha(root/'docs/development/ENGINE-PLAN.json'),next=r['next'])
    target.write_text(json.dumps(final,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(dict(result=str(target),bindings=len(r['hashes']))));sys.exit(0)

out=Path(tempfile.mkdtemp(prefix='run-loop-ordinary-progress-',dir=base));snapshots=[];mutable={}
for parent in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-PLAN.json','ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','RESET-RECORD.md']:
        p=root/parent/name
        if p.exists():
            q=out/'before'/parent/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q)
            mutable[str(p.resolve())]=q;snapshots.append(dict(original=str(p),snapshot=str(q),sha256=sha(q)))
hashes={};historical={};resolutions=[]
def bind(path):
    p=Path(path).resolve();p=mutable.get(str(p),p);hashes[str(p)]=sha(p);return p
def bound(path):return read(bind(path))
def verify(entries,label):
    for original,h in entries.items():
        p=Path(original).resolve()
        if sha(p)!=h:
            p=historical.get((str(p),h));assert p is not None,(label,original,h)
            resolutions.append(dict(receipt=label,original=original,snapshot=str(p),sha256=h))
        assert sha(p)==h,(label,original);bind(p)

bind(__file__)
for name in ['N08-RUN-LOOP-CONTROLLER.json','N08-RUN-LOOP-ORDINARY.json','N08-RUN-LOOP-OBSERVATION-RETIREMENT.json']:
    c=bound(root/'docs/development/contracts'/name)
    for s in c['snapshots']:
        assert sha(s['snapshot'])==s['sha256'];bind(s['snapshot'])
        historical[(str(Path(s['source']).resolve()),s['sha256'])]=Path(s['snapshot'])

controller=[('P0CfZq',8,2,0),('Ypv91B',8,2,0),('3WaTYW',10,1,0),('IruHF2',10,1,0),
    ('2TDjde',10,0,0),('iOttmq',11,0,0),('mAnFME',13,1,0),('wWOq1J',13,0,0),
    ('ZBgTcK',14,1,0),('ADVrt9',14,0,1),('77ZIYz',15,0,0)]
for run,_,_,_ in controller:
    p=root/f'artifacts/engine-functional/N08/run-loop-controller/run-{run}/result.json';g=read(p)
    for source,relative in g.get('sourceSnapshots',{}).items():
        h=g['hashes'][source];target=p.parent/relative;assert sha(target)==h
        historical[(str(Path(source).resolve()),h)]=target

gates={}
def gate(key,path,count,failures=0,changed=0):
    p=bind(path);g=read(p)
    assert g['status']==('FAIL' if failures or changed else 'PASS'),key
    assert len(g['cases'])==count and len(g['failures'])==failures,key
    assert sum(c['status']=='PASS' for c in g['cases'])==count-failures,key
    assert not g.get('skips',[]) and len(g.get('changedInputs',[]))==changed,key
    verify(g['hashes'],str(p));verify(g.get('artifactHashes',{}),str(p))
    gates[key]=dict(path=str(p),status=g['status'],cases=count,failures=failures,changedInputs=g.get('changedInputs',[]))
    return g
for run,count,failures,changed in controller:
    gate('controller-'+run,root/f'artifacts/engine-functional/N08/run-loop-controller/run-{run}/result.json',count,failures,changed)
gate('legacy-lifecycle',root/'artifacts/engine-functional/N08/session-schedule-persistence-lifecycle/run-uWmOE2/result.json',6)
gate('architecture',root/'artifacts/r10-architecture/P68-01/run-148PGk/result.json',4)
for key,task,run,failures in [('window-before-cold-fix','session-schedule-window','GUAzcm',0),
    ('input-missing-marker','block128-production','RWz4ZW',1),('input-missing-observer','block128-production','JqQ7HS',1),
    ('input-before-cold-fix','block128-production','V0ZWqp',0),('window','session-schedule-window','3tO01l',0),
    ('input','block128-production','MS6Iar',0)]:
    gate(key,root/f'artifacts/engine-functional/N08/{task}/run-{run}/result.json',1,failures)

previous=bound(base/'run-loop-input-persistence-final-verification.json')
assert sha(previous['progress'])==previous['progressSha256'];bind(previous['progress'])
built=bound(base/'native-run-loop-build-cvar3hkh/result.json');assert built['status']=='PASS' and not built['changedInputs']
verify(built['hashes'],'native-build');verify(built['binaries'],'native-build')
for run,count in zip(built['runs'],[24,28,0]):
    assert run['status']=='PASS' and run['exit']==0 and len(run['cases'])==count
    assert all(s=='ok' for _,s in run['cases']);assert sha(run['log'])==run['logHash'];bind(run['log'])
runtime=next(p for p in built['binaries'] if p.endswith('game-runtime.exe'))
window_path=base/'studio-engine-profile-prepared-4VFBfK/capture-p4Vxl7/result.json'
input_path=base/'input-capture-page-prepared-5sWadm/capture-5AXt8z/result.json'
w=bound(window_path);i=bound(input_path)
for state in [w,i]:
    assert state['status']=='PASS' and state['exit']['code']==0 and not state['retirement']['alive']
    assert state['initial']['nativeInputPolicy']['version']=='native-studio-input-queue/3'
    assert len(state['runningProcesses']['nativeIdentities'])==1
    assert '--run-loop' in state['runningProcesses']['nativeIdentities'][0]['args']
    assert state['ledger']['report']['status']=='COMPLETE'
assert len(w['negativeControls'])==12 and w['measurement']['drawCallbacks']==4200
assert w['measurement']['profile']['objects']==1198 and w['measurement']['commitWindow']['intervals']==3600
assert i['inputSummary']['samples']==120 and i['inputSummary']['budget']=='PASS' and len(i['inputs'])==120
audit=i['finalRuntime']['nativeInput'];assert (audit['accepted'],audit['applied'],audit['rejected'],audit['unconfirmed'],audit['queued'],audit['inFlight'])==(120,120,0,0,0,0)
assert i['webglContext']['preserveDrawingBuffer'] and not i['webglContext']['desynchronized']
window=dict(path=str(window_path),**w['measurement'],retirement=w['retirement'])
input_summary=dict(path=str(input_path),**i['inputSummary'],meanUpperBoundMs=statistics.mean(row['upperBoundMs'] for row in i['inputs']),retirement=i['retirement'])
lint=bound(base/'run-loop-ordinary-lint.json');assert lint['exitCode']==0 and not lint['diagnostics'] and lint['files']==9
typecheck=bind(base/'run-loop-controller-integration-typecheck-11.log').read_text(encoding='utf-8-sig')
assert 'tsc --noEmit' in typecheck and 'error TS' not in typecheck
observation=bound(base/'run-loop-controller-user-observation-20261021.json')
assert observation['answer']=='没有闪烁' and observation['qualification']=='USER_OBSERVATION_ONLY'
for name in ['run-loop-controller-integration-architecture-final.log','run-loop-ordinary-final-build.log',
    'run-loop-ordinary-final-window.log','run-loop-ordinary-final-input.log']:
    bind(base/name)

summary=(
    '普通Electron入口已显式选择native-run-loop/1，经既有控制Worker连接自主原生Tick；连续推进不再依赖控制器逐Tick往返。'
    '新增会话输入所有者，按原生真实Tick/token接纳、审计、录制与取消；队列策略/3明确普通256及独立释放256，保留64Tick窗口、代际校验、未知回执失败处理。'
    '编辑器读取在暂停边界取消并按原Tick重接纳，保存/载入/切场景复用现有持久化协议并同步物理按键。'
    '补齐读取期间停止及部分重接纳期间停止：等待读取结算确认取消，再关闭原生进程，避免已知取消残留为未知输入；不加入连续Tick必等链路。'
    '15项真实控制器/Worker生命周期、既有6项生命周期、4项架构、类型和9文件lint通过。'
    '保留夹具读取错误、错误live命令、进程丢失后缓存拒绝退休Promise、读取/停止竞争，以及一次14项用例通过但测试源改变导致证据无效的失败记录；未删除或放宽断言。'
    '前两次输入准备缺失标记/观察器在有效采样前失败；完整构建修正后测量，未将失败计为性能证据。'
    f"最终同1198对象/32角色普通窗口4200draw、600warm/3600measure平均{window['commitWindow']['commitsPerSecond']:.8f}Hz，"
    f"Tick间隔P95 {window['commitWindow']['gapP95Ms']:.4f}/max {window['commitWindow']['gapMaxMs']:.4f}ms，模拟P95 {window['simulationP95Ms']:.4f}ms；"
    f"绘制间隔P95 {window['drawWindow']['startCadenceP95Ms']:.2f}ms，尚非稳定60FPS证明。"
    f"最终120输入全部应用、无拒绝或未知，含采样的合成像素上界mean {input_summary['meanUpperBoundMs']:.5f}/P95 {input_summary['p95UpperBoundMs']:.4f}/max {input_summary['maxUpperBoundMs']:.4f}ms，P95通过100ms预算。"
    '两轮原生自主候选输入P95分别97.1294、93.1146ms；与旧98.2261ms仅是顺序测量对比，不能归因或推断显著改善。'
    '最终窗口12项负控、完整提交账本及各11个进程退出通过；保留preserveDrawingBuffer=true/desynchronized=false。'
    '用户先前没有闪烁的观察仅属于其所问窗口；最终新窗口人工观察仍待反馈。普通源码采用5baae3f9，经隔离完整Studio构建验证，用户安装客户端未被替换。'
)
remaining=(
    '继续测量展示/发布等待和帧间隔抖动：原生平均60Hz已在普通入口验证，绘制P95约33.3ms及输入尾部仍需优化；'
    '保留不闪烁合成设置，用同负载、完整生命周期和输入像素上界验证，不能用平均Hz替代稳定60FPS或物理键盘/屏幕资格。'
    '补充长期运行、内存与完整N08资格；当前原生自主普通入口及15项控制器生命周期已实现，不再重复列为未接入。'
    'N08-02仍IMPLEMENTING、各正式验收NOT_RUN；N06实际听音、管理员堆采样、Player资格及本轮新窗口人工无闪烁确认仍待验收。'
)
r=dict(identity='n08-run-loop-ordinary-progress/1',status='ORDINARY_NATIVE_RUN_LOOP_INTEGRATED_WINDOW_AND_INPUT_VERIFIED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),hashes=hashes,historicalResolutions=resolutions,gates=gates,
    currentRuntime=dict(path=runtime,sha256=built['binaries'][runtime]),previousRuntime=previous['currentRuntime'],
    ordinarySourceAdopted=True,installedClientChanged=False,qualification='NOT_RUN',window=window,input=input_summary,
    summary=summary,next=remaining,planSnapshots=snapshots,userObservation=observation,newWindowHumanObservation='NOT_RECEIVED')
path=out/'result.json';path.write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf-8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(path.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=remaining
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(result=str(path),bindings=len(hashes))))
