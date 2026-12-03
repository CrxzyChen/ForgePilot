"""Record current bounded React/getter attribution with prior failures intact."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd()
base=root/'artifacts/engine-product/N08'
hashes={}


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))


def bind(p,expected=None):
    p=pathlib.Path(p).resolve()
    with p.open('rb') as f:
        value=hashlib.file_digest(f,'sha256').hexdigest()
    assert expected is None or value==expected,(str(p),expected,value)
    hashes[str(p)]=value
    return p


def bound(p):
    d=read(bind(p))
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in d.get(key,{}).items():
            bind(name,h)
    return d


def gate(task,run,count):
    p=root/'artifacts/engine-functional/N08'/task/run/'result.json'
    d=bound(p)
    assert d['status']=='PASS' and len(d['cases'])==count
    assert not d['failures'] and not d['skips'] and not d['changedInputs']
    assert all(c['status']=='PASS' for c in d['cases'])
    return str(p)


prior_path=base/'main-fence-age-progress-iq8uhv4v/result.json'
prior=bound(prior_path)
for p,h in prior['productionSources'].items():
    bind(p,h)
clock=bound(base/'react-phase-clock-rejection.json')
assert clock['status']=='REJECT_THREAD_CPU_SUBTRACTION' and len(clock['anomalies'])==41
contracts=[]
for name in ('N08-REACT-PHASE-WORK.json','N08-REACT-GETTER-WORK.json'):
    p=root/'docs/development/contracts'/name
    bound(p)
    contracts.append(str(p))
checks=[gate('react-phase-observer','run-F6r5Pi',2),gate('react-getter-observer','run-uG6UnD',2)]
runs=[]
for task,run,folder,name in [
    ('react-phase-work','run-xs7HSE','input-capture-page-prepared-92G5YJ/capture-sGDJG1','react-phase-work-analysis.json'),
    ('react-getter-work','run-IYSfOJ','input-capture-page-prepared-ltaQ2A/capture-YFitKk','react-getter-work-analysis.json'),
]:
    g=gate(task,run,1)
    p=base/folder/name
    d=bound(p)
    raw=bound(p.parent/'result.json')
    inputs=bound(p.parent/'input-latency-analysis.json')
    assert len(d['controls'])==8 and len(inputs['negativeControls'])==5
    assert raw['retirement']==dict(checked=13,alive=[]) and len(raw['inputs'])==120
    assert raw['reactPhases']['pending']==raw['reactPhases']['overflow']==raw['reactPhases']['invalid']==0
    runs.append(dict(gate=g,analysis=str(p),phases=d['phases'],calls=d['calls'],exclusiveMs=d['measuredExclusiveMs'],inputP95Ms=d['diagnosticInputP95Ms'],controls=dict(phase=8,input=5),retirement=raw['retirement']))
phase={r['name']:r for r in runs[0]['phases']}
getter={r['name']:r for r in runs[1]['phases']}
assert phase['checkIfSnapshotChanged']['calls']==3939
assert getter['viewport-content:react']['calls']==827
assert abs(getter['viewport-content:react']['selfMs']-257.5)<.001
assert abs(getter['checkIfSnapshotChanged']['selfMs']-3.5)<.001
assert getter['panel:react']['calls']==200
for p in root.joinpath('scripts/engine-product').glob('*react*getter*'):
    if p.is_file():bind(p)
for name in ('react-phase-observer.mjs','check-react-phase-observer.mjs','prepare-react-phase-work.mjs','capture-react-phase-work.mjs','analyze-react-phase-work.py'):
    bind(root/'scripts/engine-product'/name)
for pattern in ('react-phase-*.log','react-getter-*.log'):
    for p in base.glob(pattern):
        if p.name!='react-getter-progress-record.log':bind(p)
for name in ('react-phase-observer-before-lint.mjs','react-phase-builder-before-lint.mjs','react-getter-builder-before-syntax-fix.mjs'):
    bind(base/name)
for name in ('react-phase-tools-lint-fixed.log','react-getter-tools-lint.log'):
    assert not (base/name).read_text(encoding='utf-8-sig').strip()
# Bind the transformation receipts as well as the compiled bundles.
for prefix in ('react-phase-build-adapter-','react-getter-build-adapter-'):
    for folder in base.glob(prefix+'*'):
        p=folder/'derivation.json'
        if p.exists():bind(p)
bind(root/'scripts/engine-product/record-react-update-progress.py')
bind(root/'scripts/engine-product/record-resource-selection-progress.py')
bind(root/'scripts/engine-product/record-resource-dependency-progress.py')
bind(__file__)
record=dict(identity='n08-react-getter-progress/1',status='CURRENT_REACT_GETTER_OWNER_ATTRIBUTION_VALIDATED',
            createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),qualification='NOT_RUN',
            productionChanged=False,productionSources=prior['productionSources'],previous=str(prior_path),
            contracts=contracts,observerChecks=checks,diagnostics=runs,threadClockRejection=clock,
            findings=[
                'Current old trace again rejects CPU subtraction:41 same-thread durations exceed wall by>original2us tolerance. No partial successful subset or threadCPU total claimed.',
                'First actual120-input isolated production-React build:19445phase calls,411.2ms measured exclusive wall. Snapshot consistency checks3939/229.1ms,55.715percent;renderRootSync820/105.8ms exclusive;DOM mutations35ms. These are cumulative scopes,not per-input costs.',
                'Second actual120-input build adds only two getter bodies:25634phase calls/472.4ms exclusive. React-triggered viewport-content getter827calls/257.5ms versus totalcheck261ms;check residual3.5ms. Other viewportreads1861/2.4ms;panelReact200calls belowclockresolution andpanelother1219/2.7ms. Zero measured duration is not proof zero CPU.',
                'This confirms and gives parent attribution to the previously observed resource-selection hotspot after the retained image-selection improvement. It does not newly discover all selector work, establish native instruction time, or justify reviving rejected recursive resource comparison,hidden-panel,containment orsingleton-array candidates.',
                'Both original120input/pixel/ledger/audio/13owner retirement checks pass,8analysiscontrols perrun,4observercases total. DiagnosticinputP9594.8336/99.7001ms isnotordinaryqualification. No sampling profiler ormillion-per-drawable microtimers used inthese captures.',
                'Early diagnostic-tool lint and generated-builder syntax errors preserved; corrected isolatedbuilds completed. Production dependencies andallpresentation sources unchanged,includingretainedbuffer/synchronizedcontext/RAF-only and0/4ms. N08A1/A2/A3 remainNOT_RUN.'
            ],
            next='Use current viewport resource-selector parent attribution and prior selector phase evidence to choose a new complete-call improvement. Inspect repeated target/key construction for equal shared immutable asset references without recursive cross-frame comparison orper-drawable timing; measure completeselector beforeordinaryintegration. Preserve first-frame/error/order/mutable-input/LOD semantics andexisting rejected candidates. Do not rerun React broad phase/GC/DOM diagnosis withouta changed question.',
            hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='react-getter-progress-',dir=base))
p=out/'result.json'
p.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json'
plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('react-getter-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json')
task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('当前保留图片优化后的React/快照父调用归因完成：旧trace41条线程时钟超过墙钟，继续拒绝CPU相减。两次隔离production React完整120输入诊断分别19445/25634调用，首轮快照检查3939次229.1ms占测得独占55.7%；次轮261ms快照检查中视口内容读取827次257.5ms，检查自身仅3.5ms，其他视口读取1861次2.4ms；面板不是主要来源。确认并补充既有资源选择热点的提交时父调用关系，不冒充首次发现或每输入耗时。4观察器用例、各8分段/5输入负控与各13所有者退出通过；诊断P95 94.8336/99.7001ms非普通资格。未改生产或防闪烁路径，工具早期lint/语法失败保留。')
task['implementation']['remaining'][0]=record['next']+' N08A1/A2/A3仍NOT_RUN；听音/管理员堆采样及设备暂缓边界不变。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(p),bindings=len(hashes),productionChanged=False)))
