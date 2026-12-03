"""Seal measured preparation attribution and a rejected local arithmetic trial."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};cache={};aliases=[]
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    p=pathlib.Path(p).resolve()
    if p not in cache:
        with p.open('rb') as f:cache[p]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[p]
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();actual=sha(p)
    if expected is not None and actual!=expected:
        saved=base/'matrix-fixed-loop-check-before-lint.mjs'
        assert p==root/'scripts/engine-product/check-matrix-fixed-loop.mjs' and sha(saved)==expected,(str(p),expected,actual)
        before=saved.read_text(encoding='utf8');after=p.read_text(encoding='utf8')
        assert before.replace("const test=save('test.js'","save('test.js'")==after
        alias=dict(originalPath=str(p),expectedSha256=expected,snapshot=str(saved),reason='Only unused local binding removed after capture; original executed script retained, no performance rerun or changed decision.')
        if alias not in aliases:aliases.append(alias)
        hashes[str(saved)]=expected
    hashes[str(p)]=actual;return p
def bound(p):
    p=bind(p);d=read(p)
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in d.get(key,{}).items():bind(name,h)
    return d
def gate(p):
    d=bound(p);assert d['status']=='PASS' and len(d['cases'])==1
    assert not d['failures'] and not d['skips'] and not d['changedInputs'];return d

entries=[
 ('studio-engine-profile-prepared-v5DchI/capture-DsV24S','animation-resource-stage-analysis.json','animation-resource-stages/run-4W6lT5',4),
 ('studio-engine-profile-prepared-JLDruK/capture-i3DJu9','resource-preparation-part-analysis.json','resource-preparation-parts/run-7hBpUA',5),
 ('studio-engine-profile-prepared-N2yth7/capture-D1HU2T','controller-demand-part-analysis.json','controller-demand-parts/run-tNo5uU',5),
]
analyses=[]
for folder,name,gate_name,controls in entries:
    p=base/folder;data=bound(p/name);raw=bound(p/'result.json');gate(root/'artifacts/engine-functional/N08'/gate_name/'result.json')
    assert raw['status']=='PASS' and raw['progress']['frames']==4200 and raw['retirement']==dict(checked=13,alive=[])
    assert len(data['negativeControls'])==controls and len(data.get('originalPhaseControls',data.get('originalNegativeControls',[])))==8 and len(data['originalClockControls'])==12
    assert data['qualification']=='NOT_RUN' and not data['productionChanged']
    analyses.append(dict(path=str(p/name),rows=data.get('rows',data.get('cpuRows')),data={k:v for k,v in data.items() if k!='hashes'}))

local_folder=base/'matrix-fixed-loop-check-9gNecR';local=bound(local_folder/'analysis.json')
gate(root/'artifacts/engine-functional/N08/matrix-fixed-loop/run-xRZpPE/result.json')
assert local['candidateDecision']=='REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED' and local['reduction']<.10
assert local['verify']==dict(matrices=2192,rejections=96,accessCases=2,palettes=1280,invalidPoses=7,heldFrame=True,detachedOutput=True)
spec=bound(root/'docs/development/contracts/N08-MATRIX-FIXED-LOOP.json')
assert sha(spec['source'])==spec['sourceSha256'] and sha(spec['snapshot'])==spec['sourceSha256']
assert sha(local['candidate'])==local['candidateSha256']
control_folder=base/'input-capture-page-prepared-8MkMjF/capture-11m2wv'
control=bound(control_folder/'input-latency-analysis.json');raw=bound(control_folder/'result.json')
gate(root/'artifacts/engine-functional/N08/input-diagnostics-off/run-mf3yWI/result.json')
assert len(control['negativeControls'])==5 and raw['retirement']==dict(checked=13,alive=[])
assert control['upperBoundMs']['samples']==120
for name in ('N08-ANIMATION-RESOURCE-STAGES.json','N08-RESOURCE-PREPARATION-PARTS.json','N08-CONTROLLER-DEMAND-PARTS.json'):
    bound(root/'docs/development/contracts'/name)
for name in ('prepare-animation-resource-stages.mjs','capture-animation-resource-stages.mjs','analyze-animation-resource-stages.py',
    'prepare-resource-preparation-parts.mjs','capture-resource-preparation-parts.mjs','analyze-resource-preparation-parts.py',
    'prepare-controller-demand-parts.mjs','capture-controller-demand-parts.mjs','analyze-controller-demand-parts.py','check-matrix-fixed-loop.mjs'):
    bind(root/'scripts/engine-product'/name)
for pattern in ('animation-resource-stage-*.log','resource-preparation-part-*.log','controller-demand-part-*.log','matrix-fixed-loop-*.log','resource-native-attribution-lint*.log'):
    for p in base.glob(pattern):bind(p)
for name in ('animation-resource-stage-before-adapter-fix.mjs','matrix-fixed-loop-check-before-lint.mjs'):bind(base/name)
assert not (base/'resource-native-attribution-lint-final.log').read_text(encoding='utf8').strip()
assert 'no-unused-vars' in (base/'resource-native-attribution-lint.log').read_text(encoding='utf8')
bind(base/'resource-native-attribution-recorder-before-schema-fix.py');bind(base/'resource-native-attribution-record-schema-failure.log')
bind(__file__)
record=dict(identity='n08-resource-native-attribution/1',status='RESOURCE_AND_DEMAND_PARTS_MEASURED_LOCAL_MATRIX_TRIAL_REJECTED_PRODUCTION_UNCHANGED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),qualification='NOT_RUN',analyses=analyses,localMatrixTrial=local,
    ordinaryControl=dict(analysis=str(control_folder/'input-latency-analysis.json'),p95Ms=control['upperBoundMs']['p95'],samples=120,controls=5,retirement=raw['retirement']),
    productionChanged=False,presentationInvariants=spec['invariants'],sourceHashes=spec['sourceHashes'],sourceSnapshotAliases=aliases,
    failuresPreserved=['Initial recorder rejected a missing alias for the older analysis schema; both control field names are now validated without dropping cases; original failure retained.',
        'Initial request/budget diagnostic build failed due to rewriting an appended virtual import; original script/log retained, corrected build passed.',
        'Initial lint reported unused test binding despite shell exit0; executed source retained and only unused binding removed. Final lint output empty.',
        'Matrix loop local benefit5.24percent did not meet preregistered10percent. No production install or candidate ordinary timing; candidate source and samples retained.'],
    limitations=['Synchronous wall scopes include GC, browser/driver waits, preemption and diagnostic overhead; not exact native instruction self time.',
        'Three independent CPU tail128 cohorts, GPU timing and4200callback windows differ; no cross-run percentile addition or callback-to-physical-FPS conversion.',
        'Prior thread-clock anomalies and allocation capture failure remain in native-allocation-progress-hj9oahq3; this measurement does not resolve them.',
        'One diagnostics-off P9595.63ms control is not stable input/frame/physical-display qualification. No new temporal flicker verification claimed.',
        'Audio listening and administrator heap sampling remain deferred; all N08-02 acceptance items stay NOT_RUN.'],
    next='Measure palette input/matrix admission versus computation and visibility callback matrix/frustum misses before another optimization. Do not repeat rejected fixed-k unroll unchanged or add low-value resource-key caching.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='resource-native-attribution-progress-',dir=base));result=out/'result.json'
result.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('resource-native-attribution-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('补齐三组完整4200回调诊断：资源请求/预算循环合计均值0.3008ms、P950.7ms，仅占资源阶段5.30%，未添加key缓存；8段覆盖resources_camera约99.90%，该阶段均值5.881ms/P959.7ms，最大控制器需求2.779ms。进一步118普通CPU行中需求准入/调色板/包围盒/可见性均值0.0746/1.1449/0.5424/0.9780ms，P950.2/1.6/0.7/1.4ms，外层2.7814ms且残差0.0415ms；非线程CPU自耗时。原12时钟/8阶段与新增4/5/5负控、每组13进程回收通过。矩阵固定k循环在实际Electron通过2192数值/96拒绝、访问顺序/别名、1280完整调色板及7晚期失败；完整prepare中位1.145→1.085ms，仅5.24%未达预定10%而未采用。普通120输入相邻对照P9595.63ms/5负控通过，仅单轮非稳定资格。首次构建和lint失败、候选及原样本保留；生产和防闪烁设置均未改，所有N08验收仍NOT_RUN。')
task['implementation']['remaining'][0]='资源准备主成本已落到调色板与可见性；下一步区分调色板输入/矩阵准入和计算、可见性回调的矩阵/裁剪未命中，再针对重复工作优化。固定k展开仅5.24%未达局部门槛，资源key两循环仅0.30ms，均不采用且不原样重复。继续保持固定可见UI、preserveDrawingBuffer、desynchronized:false及RAF-only和0/4ms，不能把诊断墙钟当作精确native CPU或把单轮95.63ms当作稳定资格；完整N08矩阵、稳定输入/内存资格、听音及管理员堆采样仍待完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),aliases=len(aliases),productionChanged=False,ordinaryControlP95=control['upperBoundMs']['p95'])))
