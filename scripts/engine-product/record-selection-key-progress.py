"""Retain native attribution and failed optimization qualification, without adoption."""
from pathlib import Path
import shutil
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
aliases={};original_bind=bind
archive=Path(tempfile.mkdtemp(prefix='selection-key-plan-before-',dir=base))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s)
        original_bind(s);aliases[(str(p),hashes[str(s)])]=str(s)
def bind(path,expected=None):return original_bind(aliases.get((str(Path(path).resolve()),expected),path),expected)
previous=base/'native-ui-call-final-verification.json';prior=bound(previous)
assert prior['status']=='UNMAPPED_ELECTRON_CALLBACKS_BOUND_TO_NATIVE_UI_NO_PRODUCTION_CHANGE'
def checked(task,run,count=1,status='PASS'):
    p=root/'artifacts/engine-functional/N08'/task/run/'result.json';r=bound(p)
    assert r['status']==status and len(r['cases'])==count and not r['skips'] and not r['changedInputs']
    if status=='PASS':assert not r['failures'] and all(c['status']=='PASS'for c in r['cases'])
    else:assert len(r['failures'])==1
    return p,r
contracts=[]
production=dict(read(prior['progress'])['productionSources'])
for name in ['N08-COMBINED-SELECTION','N08-ADJACENT-ANIMATION-KEY','N08-SELECTION-ANIMATION-KEY']:
    p=root/'docs/development/contracts'/(name+'.json');c=bound(p);contracts.append(str(p))
    for s in c['sources']:
        original_bind(s['path'],s['sha256']);bind(s['snapshot'],s['sha256']);production[s['path']]=s['sha256']
for p,h in production.items():original_bind(p,h)
combinedpath,combinedgate=checked('combined-selection','run-64ixOq')
combined=combinedgate['cases'][0]['details']
assert combined['decision']=='REJECT_COMPLETE_CALL_COST' and combined['costs'][0]['reduction']<.10
adjacentpath,adjacent=checked('adjacent-animation-key','run-8whbsV',status='FAIL')
assert '128 !== 4' in adjacent['failures'][0]['error']
adjacentraw=bound(base/'adjacent-animation-key-check-bsIzGy/result.json')
assert adjacentraw['keyWork']==dict(baseline=128,candidate=128)
localpath,localgate=checked('selection-animation-key','run-b3NKrk')
local=localgate['cases'][0]['details']
assert local['decision']=='ELIGIBLE_FOR_ORDINARY_TRIAL' and local['costs'][0]['reduction']>=.10 and local['costs'][1]['reduction']>=-.05
assert local['keyWork']==dict(baseline=128,candidate=4)
assert local['targets']['comparisons']==68 and local['targets']['reads']==3
assert local['images']['comparisons']==108 and local['images']['reads']==6
assert local['complete']==dict(comparisons=60,recoveries=120) and local['keys']['cases']==20
successpath,success=checked('selection-key-success','run-5A5QMF')
assert success['cases'][0]['details']==dict(status='PASS',keys=dict(cases=20),validCases=19,expectedTypeErrors=1,arms=2)
contentpath,content=checked('viewport-content-unit','run-w3M4v2')
c=content['cases'][0]['details'];assert len(c['checks'])==21 and c['fullStatesEqual']==121 and c['rows']==120
assert c['stableContentVersions']==1 and c['portsClosed'] and all(v==0 for v in c['transportResidency'].values())
contentbinding=bound(base/'selection-animation-key-content-adapter-odAOmY/result.json')
assert contentbinding['status']=='PASS' and len(contentbinding['hits'])==1
for hit in contentbinding['hits']:bind(hit['candidate'],hit['sha256'])
picturepath,picture=checked('selection-animation-key-picture','run-j8WQHp',2)
p=picture['cases'][0]['details']
assert p['actualPngEqual'] and p['pointerEqual'] and p['devicePngEqual'] and p['ownedAfterClose']==0
assert p['asyncProbe']['fences']==p['asyncProbe']['deleted']==23
assert p['asyncProbe']['ownedSyncs']==p['asyncProbe']['blockingWaits']==p['asyncProbe']['readbacksBeforeReady']==0
assert not p['asyncProbe']['errors']
failedtypes=bound(base/'block128-types-PTF0Fd/result.json');assert failedtypes['status']=='FAIL' and len(failedtypes['diagnostics'])==1
assert failedtypes['diagnostics'][0]['code']==2339
types=bound(base/'block128-types-zrPtSY/result.json');assert types['status']=='PASS' and not types['diagnostics']
erasure=bound(base/'selection-animation-key-type-erasure.json');assert erasure['status']=='IDENTICAL_EXECUTABLE_JS'
for suffix in ['candidate','control','typed']:
    m=bound(base/f'selection-animation-key-{suffix}-manifest.json')
    for s in m['sources']:bind(s['path'],s['originalSha256']);bind(s['candidate'],s['sha256'])
ordinary=[]
for role,log in [('control','control-input-corrected'),('candidate1','candidate-input-1'),('candidate2','candidate-input-2')]:
    lines=(base/f'selection-animation-key-{log}.log').read_text(encoding='utf-8-sig').splitlines()
    gp=Path(next(l.split('; ')[-1]for l in lines if l.startswith('PASS ')))/'result.json'
    g=gate(gp);summary=json.loads(next(l for l in lines if l.startswith('{')))
    rp=Path(summary['raw']);raw=bound(rp);bound(rp.parent.parent/'prepared.json')
    assert raw['status']=='PASS' and len(raw['inputs'])==120 and len(raw['inputRendererTimes'])==120
    assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    census=raw['runningProcesses']['processes']
    assert len(census)==len({(p['pid'],p['birth'])for p in census})==13 and all(p['status']=='MEASURED'for p in census)
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    assert raw['optionalStageReports']=='NOT_ENABLED' and all(v=='undefined'for v in raw['optionalDiagnostics'].values())
    assert raw['audioClosed']['liveCursors']==0 and raw['audioClosed']['starts']==raw['audioClosed']['stops']
    for name,count in [('input-latency-analysis',5),('input-publication-gate-analysis',8)]:
        assert len(bound(rp.parent/(name+'.json'))['negativeControls'])==count
    ordinary.append(dict(role=role,gate=str(gp),raw=str(rp),input=raw['inputSummary'],normalProcessRetirements=13))
limit=min(100,ordinary[0]['input']['p95UpperBoundMs']+5)
assert ordinary[0]['input']['budget']=='FAIL' and ordinary[1]['input']['p95UpperBoundMs']<=limit<ordinary[2]['input']['p95UpperBoundMs']
failurepath,failure=checked('selection-animation-key-ordinary','run-e0yBHG',status='FAIL')
assert 'n08-input-composed-marker/2' in failure['failures'][0]['error']
failed=bound(base/'studio-engine-profile-prepared-HK7SpC/capture-DyUHLE/result.json')
assert failed['status']=='FAIL' and failed['cleanupExit']==dict(code=0,signal=None) and not failed.get('forcedCleanup')
absence=bound(base/'selection-animation-key-failed-preflight-absence.json')
assert len(absence['matches'])==1 and 'prepare-input-composed-marker.mjs' in absence['matches'][0]['cmdline'][1]
absence2=bound(base/'selection-animation-key-preflight-absence-corrected.json');assert not absence2['matches']
for pattern in ['combined-selection*','adjacent-animation-key*','selection-animation-key*','selection-key-success-*']:
    for item in base.glob(pattern):
        if item.is_file():
            if not any(v in item.name for v in ['progress','-record.log','-sync.log','-planning.log','-verification.log']):bind(item)
        elif item.is_dir():
            for p in item.iterdir():
                if p.is_file():bind(p)
for pattern in ['*combined-selection*','*adjacent-animation-key*','*selection-animation-key*','check-selection-key-success.mjs']:
    for p in(root/'scripts/engine-product').glob(pattern):
        if p.is_file():bind(p)
assert not(base/'selection-animation-key-final-lint.log').read_text(encoding='utf-8-sig').strip()
attributionpath=base/'studio-engine-profile-prepared-HQxcUZ/capture-YwE93K/native-ui-call-scopes-analysis.json'
attribution=bound(attributionpath)
wait=attribution['cacheWaitUnion']
assert abs(sum(wait['exclusiveMs'].values())-wait['totalMs'])<.001
summary=(
    '沿既有原生归因确认的内容选择调用继续测重复工作；GC/反序列化并非该窗缓存许可等待主项：270.792ms等待交集中GC5.267ms、反序列化3.957ms、'
    'layout/paint78.855ms、script包围未归因自身109.079ms；这些是同窗壁钟交集，非单输入分摊或原生CPU采样。'
    '合并选择遍历仅改善1.7094%拒绝；相邻动画键候选128次仍128次，工作断言失败，保留。发现原始夹具仅准入plain controller未取得catalog私有证明，'
    '且四种资源实际交错排列；旧局部计时不能代表当前普通私有catalog路径。'
    '新试验使用已安装pack+ownTransferredPresentation准入并断言所有权；每次选择内最多64项按语义resourceId复用完整等价键，始终保留当前target。'
    '128次键格式化降至4次，完整调用中位0.32875→0.160ms改善51.33%，同数组0.037083→0.036667ms。'
    '原68目标/3访问、108图像/6访问、60完整结果/120恢复、20键字段及额外19成功+1预期错误双臂检查通过；'
    '真实私有通道121状态/21失效、GameScene两项像素/拾取/空闲/设备恢复及23fence回收通过。'
    '一次类型2339错误仅以擦除后JS完全相同的类型转换修复，真实工程类型检查通过；保留异地候选lint解析错误，当前生产及辅助脚本lint通过。'
    '普通120输入对照P95127.5045ms，候选79.905/111.8438ms；第二候选超过预定min(100,对照+5)门槛，拒绝合入，不重跑选优。'
    '3窗各5像素/8发布负控、39PID身份回收通过；对照超预算仍是失败预算。'
    '首次普通采集遗漏marker在测量前失败并正常退出；首次残留诊断误命中并行Node准备任务，保留失败，随后限定测试可执行文件检查为空，非该失败窗birth回收证明。'
    '本轮无生产修改或稳定端到端改善，防闪烁设置和所有N08资格NOT_RUN保持。')
nextwork=(
    '停止重复GC/反序列化宽泛普查和本轮三种已拒绝选择候选；局部0.169ms不能解释此前约41ms发布等待或本轮输入波动。'
    '下一步沿已有同窗layout/paint78.855ms和script包围残余109.079ms，定位触发布局失效的具体主线程调用及其与缓存任务排队的时序，'
    '区分浏览器内部工作和JS包围壁钟，未测原生CPU/驱动保持未归因。只有不同于既往布局读移位、固定宽度、CSS containment、GL合并的机制才做新候选；'
    '先测成本再验证完整错误/生命周期、普通路径预算，不按短跑最优值宣称收益。保持同步保留缓冲/RAF/主帧屏障/0与4ms任务，'
    '继续N08普通帧/输入资格；听音、管理员堆特权、131Rust忽略和不安装发布边界不变。')
report=dict(identity='n08-selection-key-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='NATIVE_ATTRIBUTION_REUSED_LOCAL_KEY_COST_REDUCED_ORDINARY_BUDGET_REJECTED',productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previous),historicalSourceBindings=[dict(path=p,expectedSha256=h,snapshot=s)for(p,h),s in aliases.items()],
    contracts=contracts,productionSources=production,combined=dict(gate=str(combinedpath),analysis=combined,ordinaryOwnedCatalogRepresentative=False),
    adjacent=dict(gate=str(adjacentpath),keyWork=adjacentraw['keyWork'],status='FAIL_WORK_ASSUMPTION'),
    selection=dict(gate=str(localpath),analysis=local,explicitSuccessfulCases=str(successpath),content=str(contentpath),picture=str(picturepath),typeErasure=erasure['emittedSha256']),
    ordinary=ordinary,adoption=dict(decision='REJECT_ORDINARY_INPUT_BUDGET',limitMs=limit,failedRole='candidate2',rerunForGreen=False),
    nativeAttribution=dict(path=str(attributionpath),cacheWaitUnion=wait),validation=dict(ordinaryWindows=3,inputs=360,pixelNegativeControls=15,publicationNegativeControls=24,normalProcessRetirements=39),
    findings=summary,next=nextwork,
    limitations=['No new production adoption or human flicker acceptance. The current unchanged production was127.5045ms in this control window, versus prior89.4176ms; variability retained, no stable regression/gain claimed.',
        'Candidate per-call key reduction is measured; it is not a causal attribution of end-to-end differences.',
        'Real private catalog admission replaces the earlier unrepresentative local fixture only for this new candidate. Earlier results and failures remain bound.',
        'Browser tracing wall intersections do not establish native CPU or driver self-time. Full qualification remains NOT_RUN.'],hashes=hashes)
bind(__file__)
out=Path(tempfile.mkdtemp(prefix='selection-key-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8')as f:json.dump(report,f,ensure_ascii=False,indent=2);f.write('\n')
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix());task['implementation']['completed'].append(summary);task['implementation']['remaining'][0]=nextwork
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'])))
