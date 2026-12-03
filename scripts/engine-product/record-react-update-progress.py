"""Bind nested React attribution, exact image selection and ordinary retention."""
import datetime
import hashlib
import json
import pathlib
import shutil
import sys
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};aliases=[]
def read(p): return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with pathlib.Path(p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
spec=read(root/'docs/development/contracts/N08-IMAGE-SELECTION-LOOP.json')
local_folder=base/'image-selection-loop-check-V28Cam';local=read(local_folder/'analysis.json')
versions={spec['sourceSha256']:pathlib.Path(spec['snapshot']),local['candidateSha256']:pathlib.Path(local['candidate'])}
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();actual=hashes.get(str(p)) or sha(p)
    if expected is not None and actual!=expected:
        assert p==pathlib.Path(spec['source']).resolve(),(str(p),expected,actual)
        saved=versions.get(expected);assert saved and sha(saved)==expected
        row=dict(originalPath=str(p),expectedSha256=expected,snapshot=str(saved))
        if row not in aliases: aliases.append(row)
        hashes[str(saved)]=expected
    hashes[str(p)]=actual;return p
def bound(p):
    p=bind(p);r=read(p)
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in r.get(key,{}).items(): bind(name,h)
    return r
def gate(task,run,count=1):
    p=root/'artifacts/engine-functional/N08'/task/run/'result.json';g=bound(p)
    assert g['status']=='PASS' and len(g['cases'])==count and all(c['status']=='PASS' for c in g['cases'])
    assert not g['failures'] and not g['skips'] and not g['changedInputs'];return str(p),g
folder=base/'input-capture-page-prepared-bNQssx/capture-6D2C3H'
phase=bound(folder/'react-update-phases-analysis.json');raw=bound(folder/'result.json');bound(folder.parent/'prepared.json')
phase_gate,_=gate('react-update-phases','run-RX6dej')
assert len(phase['controls'])==6 and len(phase['inputControls'])==5 and raw['retirement']==dict(checked=13,alive=[])
assert phase['calls']==36097 and phase['roots']==8353 and len(phase['rows'])==18 and len(phase['notInvoked'])==1
assert abs(sum(r['selfMs'] for r in phase['rows'])-phase['rootMs'])<.01
observer=read(bind(base/'react-update-phase-observer-check.log'));assert observer==dict(status='PASS',nestedConservation=True,negativeControls=8)
local=bound(local_folder/'analysis.json');local_gate,_=gate('image-selection-loop','run-GxfpDQ')
assert local['decision']=='ELIGIBLE_FOR_ORDINARY_TRIAL' and local['reduction']>=.10
assert local['verify']==dict(comparisons=108,reads=6,fixtureDrawables=1153)
content_gate,content=gate('viewport-content-unit','run-LTH9cS');detail=content['cases'][0]['details']
assert len(detail['checks'])==21 and detail['fullStatesEqual']==121 and detail['stableContentVersions']==1 and detail['rows']==120 and detail['portsClosed']
assert all(v==0 for v in detail['transportResidency'].values());bound(detail['file'])
picture_gate,picture=gate('render-worker-picture-window','run-wUP7gl',2);pixels=picture['cases'][0]['details']
assert pixels['actualPngEqual'] and pixels['pointerEqual'] and pixels['devicePngEqual'] and pixels['ownedAfterClose']==0
assert pixels['asyncProbe']['fences']==pixels['asyncProbe']['deleted']==23 and not pixels['asyncProbe']['errors']
assert pixels['asyncProbe']['blockingWaits']==pixels['asyncProbe']['readbacksBeforeReady']==pixels['asyncProbe']['ownedSyncs']==0
control_folder=base/'input-capture-page-prepared-WFjxzw/capture-f7i7G8'
control=bound(control_folder/'input-latency-analysis.json');cr=bound(control_folder/'result.json');bound(control_folder.parent/'prepared.json')
control_gate,_=gate('input-diagnostics-off','run-V1z4Pq');assert control['budget']=='FAIL' and len(control['negativeControls'])==5 and cr['retirement']==dict(checked=13,alive=[])
candidates=[]
for arg in sys.argv[1:]:
    p=pathlib.Path(arg).resolve();a=bound(p/'input-latency-analysis.json');r=bound(p/'result.json');bound(p.parent/'prepared.json')
    assert len(a['negativeControls'])==5 and a['upperBoundMs']['samples']==120 and r['retirement']==dict(checked=13,alive=[])
    matches=[]
    for gp in (root/'artifacts/engine-functional/N08/input-diagnostics-off').glob('*/result.json'):
        if str(p/'result.json') in read(gp).get('artifactHashes',{}): matches.append(gp)
    assert len(matches)==1;gate('input-diagnostics-off',matches[0].parent.name)
    candidates.append(dict(raw=str(p/'result.json'),gate=str(matches[0]),p95Ms=a['upperBoundMs']['p95'],budget=a['budget'],controls=a['negativeControls'],retirement=r['retirement']))
retained=len(candidates)==2 and all(c['p95Ms']<=100 and c['p95Ms']<=control['upperBoundMs']['p95']+5 for c in candidates)
assert sha(spec['source'])==(local['candidateSha256'] if retained else spec['sourceSha256'])
if not retained: bound(base/'image-selection-loop-restoration.json')
bind(spec['source']);bind(spec['snapshot'],spec['sourceSha256']);bind(local['candidate'],local['candidateSha256'])
phase_contract=bound(root/'docs/development/contracts/N08-REACT-UPDATE-PHASES.json');bound(root/'docs/development/contracts/N08-IMAGE-SELECTION-LOOP.json')
for p,h in phase_contract['sourceHashes'].items(): bind(p,h)
for name in ('react-update-phases.ts','check-react-update-phases.mjs','prepare-react-update-phases.mjs','capture-react-update-phases.mjs','analyze-react-update-phases.py','check-image-selection-loop.mjs','check-viewport-content-unit.mjs','check-render-worker-picture-window.mjs'):
    bind(root/'scripts/engine-product'/name)
for pattern in ('react-update-phase-*.log','image-selection-loop-*.log'):
    for p in base.glob(pattern):
        if p.name!='react-update-phase-progress-record.log': bind(p)
for name in ('react-update-phase-lint.log','image-selection-loop-lint.log','image-selection-loop-source-lint.log','image-selection-loop-types.log'):
    assert not (base/name).read_text(encoding='utf8').strip()
bind(__file__)
invariants={p:h for p,h in phase_contract['sourceHashes'].items() if pathlib.Path(p).name in ('Workbench.tsx','WorkbenchRuntimeView.tsx','native-ui-surface-v2.ts','viewport-presentation-scheduler.ts','EngineViewport.tsx','webgl3d-renderer.ts')}
for p,h in invariants.items(): assert sha(p)==h
record=dict(identity='n08-react-update-progress/1',status='IMAGE_SELECTION_LOOP_RETAINED' if retained else 'IMAGE_SELECTION_LOOP_REJECTED_AND_RESTORED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    phase=dict(gate=phase_gate,analysis=str(folder/'react-update-phases-analysis.json'),calls=phase['calls'],roots=phase['roots'],rootMs=phase['rootMs'],rows=phase['rows'],notInvoked=phase['notInvoked'],controls=dict(observer=8,analysis=6,input=5),inputP95Ms=phase['inputP95Ms'],retirement=raw['retirement']),
    local=dict(gate=local_gate,**local),originalChecks=dict(contentGate=content_gate,content=detail,pictureGate=picture_gate,picture=pixels),
    ordinaryControl=dict(gate=control_gate,raw=str(control_folder/'result.json'),p95Ms=control['upperBoundMs']['p95'],budget=control['budget'],negativeControls=control['negativeControls'],retirement=cr['retirement']),ordinaryCandidates=candidates,
    retained=retained,productionSource=spec['source'],productionSha256=sha(spec['source']),sourceAliases=aliases,unchangedPresentationSources=invariants,
    limitations=['Exclusive measurements are wall scopes, including uninstrumented descendants, observer work, GC and preemption; not native self CPU. Inclusive React phases cannot be summed.',
      'Resource-target214.5ms and image-selection97.7ms are cumulative in this120input diagnostic, not per-input delay. Local31.58percent complete-selection reduction does not establish the same end-to-end reduction.',
      'The adjacent ordinary control itself failed100ms, and historical controls vary. Two candidate passes only satisfy the frozen narrow retention criteria; no stable completeN08qualification or causal31ms saving claimed.',
      'Game/Scene/idle/device checks and unchanged fixed UI/RAF/context sources support regression safety. No new physical scanout or flicker verification; owner listening/adminheap deferrals remain.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='react-update-progress-',dir=base));result=out/'result.json';result.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('react-update-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
summary='隔离安装版production React及真实选择器分段：36097调用/8353顶层包围并集527.4ms，独占守恒；资源目标214.5ms、图片选择97.7ms、React协调111.6ms、DOM变更35.8ms。布局副作用338.7ms主要包围frame发布/快照选择325.7ms，不能重复相加。8观察器/6分段/5输入负控及13回收通过，诊断P9596.79ms非普通资格。图片选择改为私有已转移图单遍Map，保留可变/访问器/自定义filter或constructor原路径及稀疏/重复ID/引用语义；不新增缓存。实际Electron108值/6访问对照、1153drawable完整选择21交替轮中位0.79167→0.54167ms减少31.58%，原121完整状态/21内容失效控制与GameScene2项通过，PNG/拾取/设备一致、23栅栏全部回收。'
summary+=f'普通相邻对照P95={control["upperBoundMs"]["p95"]:.4f}msFAIL保留，候选'+ '/'.join(f"{c["p95Ms"]:.4f}" for c in candidates)+'ms；'+('双轮满足100ms及对照+5ms保留门槛，采用单文件图片选择减分配。' if retained else '未满足保留门槛，精确恢复并归档候选。')
summary+='不将局部收益或高波动对照当作稳定端到端提升；固定UI、同步保留缓冲、RAF-only/0与4ms不变，N08验收仍NOT_RUN。'
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0]=('保留单遍图片引用选择与既有palette优化，下一步以当前普通入口持续档案/分段确认总体帧和输入瓶颈，完成完整资格；' if retained else '图片选择局部改善31.58%但普通门槛未过，保持恢复版本并继续查总体帧/输入等待；')+'React提交主要包围资源目标及图片选择，并非React组件函数本身；资源依赖缓存、隐藏详情冻结和诊断回调稳定化旧失败不能重复采用。普通控制样本波动与FAIL保留，不能据两轮或局部scope完成A1/A2/A3。防闪烁路径、数值隔离与听音/管理员堆采样暂缓不变。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),aliases=len(aliases),retained=retained,controlP95=control['upperBoundMs']['p95'],candidateP95=[c['p95Ms'] for c in candidates])))
