"""Retain only the collision-safe adjacent static selector after ordinary checks."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd()
base=root/'artifacts/engine-product/N08'
hashes,aliases={},[]


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with pathlib.Path(p).open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


spec=read(root/'docs/development/contracts/N08-ADJACENT-STATIC-RESOURCE.json')
source=pathlib.Path(spec['source']).resolve()
local=read(base/'adjacent-static-resource-check-WxkRb5/analysis.json')
assert sha(source)==local['candidateSha256']


def bind(p,expected=None):
    p=pathlib.Path(p).resolve()
    value=sha(p)
    if expected is not None and value!=expected:
        assert p==source and expected==spec['sourceSha256'],(str(p),expected,value)
        frozen=pathlib.Path(spec['snapshot'])
        assert sha(frozen)==expected
        hashes[str(frozen)]=expected
        row=dict(originalPath=str(p),expectedSha256=expected,snapshot=str(frozen))
        if row not in aliases:aliases.append(row)
    hashes[str(p)]=value
    return p


def bound(p):
    d=read(bind(p))
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in d.get(key,{}).items():bind(name,h)
    return d


def gate(task,run,count=1,status='PASS'):
    p=root/'artifacts/engine-functional/N08'/task/run/'result.json'
    d=bound(p)
    assert d['status']==status and len(d['cases'])==count
    assert not d['skips'] and not d['changedInputs']
    if status=='PASS':
        assert not d['failures'] and all(c['status']=='PASS' for c in d['cases'])
    else:assert len(d['failures'])==1
    return dict(path=str(p),cases=d['cases'],status=status)


prior_path=base/'react-getter-progress-1a6jmkma/result.json'
prior=bound(prior_path)
production=dict(prior['productionSources'])
for p,h in production.items():
    if pathlib.Path(p).resolve()!=source:assert sha(p)==h
    bind(p,h)
production[str(source)]=sha(source)
contracts=[]
for name in ('N08-RESOURCE-TARGET-OVERWRITE.json','N08-STATIC-RESOURCE-VISIT.json','N08-ADJACENT-STATIC-RESOURCE.json','N08-ADJACENT-STATIC-WINDOW.json'):
    p=root/'docs/development/contracts'/name
    d=bound(p)
    if 'snapshot' in d:bind(d['snapshot'],d['sourceSha256'])
    contracts.append(str(p))
overwrite=gate('resource-target-overwrite','run-v74E10')
over=bound(base/'resource-target-overwrite-check-wYGxjv/analysis.json')
assert over['decision']=='REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED' and over['reduction']<0
map_local=gate('static-resource-visit','run-I0sZqs')
map_analysis=bound(base/'static-resource-visit-check-CmxZ0Q/analysis.json')
assert map_analysis['decision']=='ELIGIBLE_FOR_ORDINARY_TRIAL'
map_failure=gate('static-resource-visit-collision','run-vFCTP2',status='FAIL')
failure_reason=gate('static-collision-reason','run-rIelkC')
assert failure_reason['cases'][0]['details']==dict(error='targets/error collision-return')
accepted=gate('adjacent-static-resource','run-lXVH8w')
local=bound(base/'adjacent-static-resource-check-WxkRb5/analysis.json')
assert local['decision']=='ELIGIBLE_FOR_ORDINARY_TRIAL' and local['reduction']>=.10
assert local['verify']==dict(comparisons=68,reads=3,fixtureDrawables=1153)
bind(local['candidate'],local['candidateSha256'])
content=gate('viewport-content-unit','run-8qHtSG')
c=content['cases'][0]['details']
assert len(c['checks'])==21 and c['fullStatesEqual']==121 and c['rows']==120
assert c['stableContentVersions']==1 and c['portsClosed'] and all(v==0 for v in c['transportResidency'].values())
bound(c['file'])
picture=gate('render-worker-picture-window','run-q52Io0',2)
p=picture['cases'][0]['details']
assert p['actualPngEqual'] and p['pointerEqual'] and p['devicePngEqual'] and p['ownedAfterClose']==0
assert p['asyncProbe']['fences']==p['asyncProbe']['deleted']==23
assert p['asyncProbe']['blockingWaits']==p['asyncProbe']['readbacksBeforeReady']==0 and not p['asyncProbe']['errors']
ordinary=[]
for label,run,folder in [
    ('control','run-0OMkgi','input-capture-page-prepared-CeFBve/capture-Ilfmk1'),
    ('candidate-1','run-GNmYcH','input-capture-page-prepared-kGXaw0/capture-0FDV51'),
    ('candidate-2','run-WEwsRS','input-capture-page-prepared-kGXaw0/capture-wz81hq'),
]:
    g=gate('input-diagnostics-off',run)
    f=base/folder
    raw=bound(f/'result.json')
    analysis=bound(f/'input-latency-analysis.json')
    bound(f.parent/'prepared.json')
    assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
    assert len(analysis['negativeControls'])==5 and analysis['upperBoundMs']['samples']==120
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    ordinary.append(dict(label=label,gate=g['path'],raw=str(f/'result.json'),p95Ms=analysis['upperBoundMs']['p95'],controls=analysis['negativeControls'],retirement=raw['retirement']))
assert all(x['p95Ms']<=100 and x['p95Ms']<=ordinary[0]['p95Ms']+5 for x in ordinary[1:])
window_gate=gate('adjacent-static-window','run-AOsjYn')
window_path=base/'studio-engine-profile-prepared-FXi2hm/capture-wpQjmE/result.json'
w=bound(window_path)
assert w['status']=='PASS' and w['progress']['frames']==4200
assert len(w['negativeControls'])==12 and w['retirement']==dict(checked=13,alive=[])
assert w['measurement']['drawWindow']['samples']==3600
assert w['rendererHardware']['attributes']['preserveDrawingBuffer'] and not w['rendererHardware']['attributes']['desynchronized']
for name in ('check-resource-target-overwrite.mjs','check-static-resource-visit.mjs','check-static-resource-visit-collision.mjs','check-adjacent-static-resource.mjs','check-adjacent-static-window.mjs','check-static-collision-reason.mjs'):
    bind(root/'scripts/engine-product'/name)
for prefix in ('resource-target-overwrite-candidate-','static-resource-visit-candidate-','adjacent-static-resource-candidate-'):
    for folder in base.glob(prefix+'*'):
        if not folder.is_dir():continue
        for p in folder.iterdir():
            if p.is_file():bind(p)
for prefix in ('resource-target-overwrite-','static-resource-visit-','static-collision-reason-','adjacent-static-resource-'):
    for p in base.glob(prefix+'*.log'):
        if p.name!='adjacent-static-resource-progress-record-fixed.log':bind(p)
for name in ('adjacent-static-resource-types.log','adjacent-static-resource-source-lint.log','adjacent-static-resource-tools-lint.log'):
    assert not (base/name).read_text(encoding='utf-8-sig').strip()
bind(__file__)
record=dict(identity='n08-adjacent-static-progress/1',status='ADJACENT_STATIC_SELECTION_RETAINED',
            createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),qualification='NOT_RUN',
            previous=str(prior_path),productionChanged=True,productionSources=production,
            changedSource=str(source),changedSha256=sha(source),contracts=contracts,
            rejectedOverwrite=dict(gate=overwrite,analysis=over),
            invalidatedMapTrial=dict(localGate=map_local,analysis=map_analysis,subsequentFailure=map_failure,reason=failure_reason,decision='REJECT_CORRECTNESS_COLLISION_RETURN',ordinaryTrial='NOT_RUN'),
            retainedLocal=dict(gate=accepted,analysis=local),content=content,picture=picture,ordinary=ordinary,
            sustained=dict(gate=window_gate['path'],raw=str(window_path),measurement=w['measurement'],negativeControls=w['negativeControls'],retirement=w['retirement']),
            findings=[
                'Post-map target allocation avoidance56differentials/3accesscases passes but complete-call median0.550to0.558333ms is1.52percent slower;rejected. Per-call mapearlyskip64cases/local14.286percent gain is laterinvalidated by actualcollision-return assertion; retainedfailedgate andseparateexacterrorprobe. Neither candidate installed.',
                'Finalsinglefunction-local previous-static record skips onlyadjacent equivalent private staticreferences and resets forprocessedanimated/LOD/changed entries. Originalgeneric/accessor behavior,ordering,lastvalue,keycollisions anderrors retained. No cross-frame references orsecondversioncache. Initialordinarysnapshot has1024eligible staticreferences/1022adjacentrepeats; not aninstrumentedwhole-runworkcount.',
                'Final68target/error differentials,3genericaccess cases,24changingcomplete selections and21alternatingrounds pass. Completecall median0.554166667to0.491666667ms improves11.278percent. Original121fullstates/21contentcontrols and2realGameScene pixel/input/idle/device tests pass;23fencesdeleted,zeroresources.',
                'Ordinary120input controlP9597.5841ms,candidates93.963/96.6464ms. Each5originalnegativecontrols and13ownersretired. Bothpasspredeclared100ms/control+5mscriterion; retainoneproductionfile. Sequentialruns andpriornoise do not establish precise causalinputgain.',
                'Original4200callback sustainedwindow passes12clocknegativecontrols/13ownerretirement:simulationP953.4767ms,native59.99967Hz,CPUcallbackP958.6ms,startcadenceP9533.4ms. Thisis notcompleteGPU/compositorframe orphysicalFPS;existingcadenceproblemremains.',
                'Other17of18baseline sourceentriesunchanged; onlyviewport-resource-targets updated. Retaineddrawingbuffer,synchronizedcontext,RAF-only/0and4ms untouched. N08A1/A2/A3 remainNOT_RUN; hearing/adminheap/device deferrals unchanged.',
                'First recorder attempt matched a candidate-prefixed log as a directory and failed before writing report orplan. Directory filter corrected; original failure log retained. No measurement rerun.'
            ],
            next='Keep theadjacentstaticselector. CurrentordinarysustainedCPUcallbackP958.6ms yetstartcadenceP9533.4ms: continue completecandidate/preparation-to-publication cadence bottleneck undercurrent source, preservingall validations andno-flicker. Do notrepeatpost-mapallocation,unsafeall-visitedMap,recursivedependencycomparison orsingletonarray trials. Needfullprofile/DPI/GPU-compositor/input/memoryqualification beforeN08completion.',
            sourceAliases=aliases,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='adjacent-static-progress-',dir=base))
p=out/'result.json'
p.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json'
plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('adjacent-static-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json')
task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('保留相邻静态资源选择去重单文件优化：先测后置目标分配省略0.550→0.558333ms慢1.52%拒绝；全遍历visitedMap虽局部快14.286%，新增键冲突后回到旧资源用例实测失败并复核精确错误，未安装。最终仅函数内上一项私有无LOD无动画资源id/path/hash相同才跳过，相邻外失效，不跨帧。68结果/错误及3访问控制、24完整帧、21交替轮完整选择中位0.554167→0.491667ms快11.278%；原121状态/21内容失效与GameScene2项像素/输入/空闲/设备恢复通过，23栅栏全部释放。普通120输入对照97.5841ms，候选93.963/96.6464ms，均满足预定门槛，各5负控制与13退出通过，保留生产选择器。4200回调持续窗12负控制/13退出通过，模拟P953.4767ms、原生59.99967Hz、CPU绘制P958.6ms、间隔P9533.4ms；不冒充完整帧资格，防闪烁及N08验收状态不变。')
task['implementation']['remaining'][0]=record['next']+' N06听音/N08-01管理员堆采样暂缓保留。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(p),bindings=len(hashes),aliases=len(aliases),retained=True,productionSha256=sha(source))))
