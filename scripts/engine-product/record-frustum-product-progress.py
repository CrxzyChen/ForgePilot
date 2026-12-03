"""Keep a disproved local optimization and the successful production baseline separate."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root/'artifacts/engine-product/N08'
hashes = {}


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    with p.open('rb') as f:
        h = hashlib.file_digest(f, 'sha256').hexdigest()
    assert expected is None or h == expected, (str(p), expected, h)
    hashes[str(p)] = h
    return p


def bound(p):
    d = read(bind(p))
    for key in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for p, h in d.get(key, {}).items():
            bind(p, h)
    return d


def gate(name, run, count):
    p = root/'artifacts/engine-functional/N08'/name/run/'result.json'
    d = bound(p)
    assert d['status'] == 'PASS' and len(d['cases']) == count
    assert not d['failures'] and not d['skips'] and not d['changedInputs']
    assert all(c['status'] == 'PASS' for c in d['cases'])
    return dict(path=str(p), cases=d['cases'])


prior_path = base/'adjacent-static-progress-w7hpa_yc/result.json'
prior = bound(prior_path)
production = prior['productionSources']
for p, h in production.items():
    bind(p, h)
contracts = []
for name in ('N08-FRUSTUM-PRODUCT-CENSUS.json', 'N08-FRUSTUM-PRODUCT-REUSE.json'):
    p = root/'docs/development/contracts'/name
    d = bound(p)
    if 'snapshot' in d:
        bind(d['snapshot'], d['sourceSha256'])
    contracts.append(str(p))
observer = gate('frustum-product-observer', 'run-yBDArI', 2)
capture_gate = gate('frustum-product-census', 'run-Wap272', 1)
capture = base/'input-capture-page-prepared-w23kUM/capture-81jdXW'
raw = bound(capture/'result.json')
analysis = bound(capture/'frustum-product-census-analysis.json')
inputs = bound(capture/'input-latency-analysis.json')
assert len(analysis['controls']) == 8 and len(inputs['negativeControls']) == 5
assert raw['retirement'] == dict(checked=13, alive=[])
assert raw['productCensus'] == dict(version='n08-frustum-product-census/1', frames=499, misses=245416, unique=127744, repeated=117672, overflow=0, maxPairs=256, retired=True)
assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
for folder in ('studio-engine-profile-prepared-h8LaZg', 'input-composed-marker-prepared-hjkLET', 'input-capture-page-prepared-w23kUM'):
    bound(base/folder/'prepared.json')
method = bound(base/'studio-engine-profile-prepared-h8LaZg/method.json')
assert len(method['edits']) == 4
derivation = read(bind(base/'frustum-product-build-adapter-qDgLCj/derivation.json'))
for name, key in [('source', 'sourceSha256'), ('contract', 'contractSha256'), ('path', 'sourceHash'), ('target', 'targetHash'), ('generated', 'generatedSha256')]:
    bind(derivation[name], derivation[key])
assert '__n08ProductCensus' in derivation['observer'] and 'performance.now' not in derivation['observer']
local_gate = gate('frustum-product-reuse', 'run-eDjlzI', 1)
local = bound(base/'frustum-product-reuse-check-W8GOkR/analysis.json')
assert local['decision'] == 'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED' and local['reduction'] < .10
assert local['verify'] == dict(comparisons=13, defaultCallbacks=2, frameIsolation=True, capacityVisits=7096, retired=True, staticDrawables=1024, animatedDrawables=128)
bind(local['candidate'], local['candidateSha256'])
for name in ('frustum-product-census.mjs', 'prepare-frustum-product-census.mjs', 'capture-frustum-product-census.mjs', 'check-frustum-product-census.mjs', 'check-frustum-product-reuse.mjs', 'analyze-frustum-product-census.py'):
    bind(root/'scripts/engine-product'/name)
for p in base.glob('frustum-product-*.log'):
    if p.name != 'frustum-product-progress-record.log':
        bind(p)
assert not (base/'frustum-product-final-lint.log').read_text(encoding='utf-8-sig').strip()
bind(base/'frustum-product-unit.json')
bind(__file__)
record = dict(identity='n08-frustum-product-progress/1', status='CENSUS_VALIDATED_LOCAL_CANDIDATE_REJECTED',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), qualification='NOT_RUN',
              previous=str(prior_path), productionChanged=False, productionSources=production, contracts=contracts,
              observer=observer, captureGate=capture_gate, census=analysis,
              localGate=local_gate, local=local, ordinaryCandidateTrial='NOT_RUN_LOCAL_THRESHOLD_FAILED',
              findings=[
                  'Isolated original120input workload counts499frames and245416actual projected-visibility misses:127744unique exact projection/model pairs and117672repeats(47.948percent),max256pairs/owner/frame,zerooverflow. No per-call clocks or CPUprofiler. Counts are opportunities, not measured time savings.',
                  'Input/pixel/ledger/audio checks,5originalinputnegativecontrols,8countnegativecontrols and13ownerretirement pass. DiagnosticinputP9595.0628ms is not anordinary production qualification or anoptimization gain.',
                  'Candidate exists only in artifact snapshot. Pure multiplication opt-in retains private copied products withinframe,4096pair/combined4MiBbound; defaultcallback behavior and all per-miss bounds/depth/outline/clipoverflow checks retained. No GL/scheduler/context changes.',
                  '13output/error differentials,defaultmutatingcallback isolation,frameclear and7096capacityvisits pass. Full1024static+128animated transform/projection/visibility/admission/finish workload:24exactframes,96warmframes,21alternatingrounds. Median1.016667to0.954167ms is6.1475percent,belowfrozen10percentthreshold;reject. No repeatedmeasurements to obtain a pass, noordinarytrial or productioninstallation.',
                  'All18retainedproduction sourcehashes unchanged, includingadjacentstaticselectorbd318d andRAF-only0/4ms,synchronizedcontext,preservedrawingbuffer. Earlierordinaryinputs93.963/96.6464ms andsustainedcadence33.4ms remain evidence ofthat exactbaseline; no new physicaldisplay orno-flicker user observation is claimed.',
                  'N08A1/A2/A3 remainNOT_RUN. Hearing,privilegedheap anddevice deferrals unchanged. No install/publication.'
              ],
              next='Retain the validated adjacent-static resource selector and stable presentation path. Per-frame projected-product reuse has only6.15percent wholevisibility benefit and is rejected; do not repeat it unchanged. Remaining ordinarysuccessful-draw cadenceP9533.4ms still needs a measurable critical-path improvement and fullprofile/DPI/GPU-compositor/input/memoryqualification. Tracewall intervals cannot be relabeled CPUtime because recordedthread-duration anomalies invalidate that subtraction.',
              sourceAliases=prior['sourceAliases'], hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='frustum-product-progress-', dir=base))
p = out/'result.json'
p.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('frustum-product-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path, out/'ENGINE-PLAN.before.json')
task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('完成同帧投影乘积重复计数及局部反证：普通120输入隔离构建499帧245416次可见性未命中中，117672次为相同投影/模型token组合重复（47.948%），每帧最多256对、零溢出；原像素/账本/音频/13退出、5输入负控制、8计数负控制通过，诊断P9595.0628ms不作为普通资格。仅产物候选按帧复用已验证纯乘法私有副本，逐次边界/溢出验证保留，4096对及合计4MiB有界；13差分、默认可变回调隔离、跨帧释放和7096容量访问通过。含1024静态/128动画的完整可见性调用24帧等值、96热身、21交替轮中位1.016667→0.954167ms仅快6.1475%，未达冻结10%门槛，拒绝且未装入生产。18项生产哈希及防闪烁路径不变，保留相邻静态资源选择优化；N08整体验收仍NOT_RUN。')
task['implementation']['remaining'][0] = record['next']+' N06听音/N08-01管理员堆采样暂缓保留。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(p), bindings=len(hashes), productionChanged=False, candidateDecision=local['decision'])))
