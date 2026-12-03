"""Bind the retained adjacent transform optimization to actual ordinary checks."""
import datetime
import hashlib
import json
import pathlib
import shutil
import sys
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes, cache, aliases = {}, {}, []

def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))

def digest(p):
    p = pathlib.Path(p).resolve()
    st = p.stat()
    signature = (st.st_size, st.st_mtime_ns)
    if p not in cache or cache[p][0] != signature:
        with p.open('rb') as f:
            value = hashlib.file_digest(f, 'sha256').hexdigest()
        after = p.stat()
        assert signature == (after.st_size, after.st_mtime_ns), str(p)
        cache[p] = (signature, value)
    return cache[p][1]

candidate_path = base / 'adjacent-transform-candidate-rzjh9_rp/candidate.json'
candidate = read(candidate_path)
projection = pathlib.Path(candidate['source']).resolve()

def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    value = digest(p)
    if expected is not None and value != expected:
        assert p == projection and expected == candidate['sourceSha256'], (str(p), expected, value)
        snapshot = pathlib.Path(candidate['snapshot'])
        assert digest(snapshot) == expected
        hashes[str(snapshot)] = expected
        entry = dict(source=str(p), historicalSha256=expected, preserved=str(snapshot), reason='Exact pre-change source; only candidate projection differs in current production.')
        if entry not in aliases:
            aliases.append(entry)
    else:
        hashes[str(p)] = value
    return p

def bound(p):
    d = read(bind(p))
    for key in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for file, expected in d.get(key, {}).items():
            bind(file, expected)
    return d

def gate(name, run, count):
    p = root / 'artifacts/engine-functional/N08' / name / run / 'result.json'
    d = bound(p)
    assert d['status'] == 'PASS' and len(d['cases']) == count
    assert not d['failures'] and not d['skips'] and not d['changedInputs']
    assert all(c['status'] == 'PASS' for c in d['cases'])
    return dict(path=str(p), cases=d['cases'])

receipt_path = base / 'input-candidate-gap-final-verification.json'
receipt = read(bind(receipt_path))
prior_path = base / 'input-candidate-gap-progress-3ptzg637/result.json'
prior = read(bind(prior_path, receipt['hashes'][str(prior_path)]))
production = dict(prior['productionSources'])
for p, h in production.items():
    bind(p, h)
assert digest(projection) == candidate['candidateSha256']
production[str(projection)] = candidate['candidateSha256']
bind(projection, candidate['candidateSha256'])
bind(candidate_path)
bind(candidate['snapshot'], candidate['sourceSha256'])
bind(candidate['candidate'], candidate['candidateSha256'])
for name in ('N08-ADJACENT-TRANSFORM-REUSE.json', 'N08-ADJACENT-TRANSFORM-COST.json', 'N08-ADJACENT-TRANSFORM-WINDOW.json'):
    bound(root / 'docs/development/contracts' / name)

cost = gate('adjacent-transform-cost', 'run-PDmTZV', 1)
c = cost['cases'][0]['details']
assert c['canonicalFrames'] == 25 and c['sourceTicksPerArm'] == 624
assert c['exactDecodedFinalFrames'] == 50 and c['detachedBuffers'] == 1250 and c['allSessionsClosed']
assert c['reduction'] >= .1 and c['candidate']['p95'] <= c['original']['p95']
originals = gate('adjacent-transform-originals', 'run-5f1xY1', 2)
assert originals['cases'][0]['details']['compared'] == 484512
assert originals['cases'][1]['details']['comparisons'] == 15

inputs = []
for label, run in [('control', 'run-3zZiiq'), ('candidate1', 'run-SJ1elM'), ('candidate2', 'run-ITj4hv')]:
    g = gate('input-diagnostics-off', run, 1)
    raw_path = pathlib.Path(g['cases'][0]['details']['raw'])
    raw = bound(raw_path)
    prepared = bound(raw_path.parent.parent / 'prepared.json')
    a = bound(raw_path.parent / 'input-latency-analysis.json')
    expected = candidate['sourceSha256'] if label == 'control' else candidate['candidateSha256']
    assert prepared['sourceHashes'][str(projection)] == expected
    assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
    assert raw['exit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
    assert raw['retirement'] == dict(checked=13, alive=[])
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    assert len(a['negativeControls']) == 5
    inputs.append(dict(label=label, gate=g['path'], raw=str(raw_path), analysis=str(raw_path.parent / 'input-latency-analysis.json'), upperBoundMs=a['upperBoundMs'], budget=a['budget'], retirement=raw['retirement']))
assert inputs[0]['budget'] == 'FAIL'
for row in inputs[1:]:
    assert row['budget'] == 'PASS' and row['upperBoundMs']['p95'] <= 100
    assert row['upperBoundMs']['p95'] <= inputs[0]['upperBoundMs']['p95'] + 5

window = gate('adjacent-transform-window', sys.argv[1], 1)
w = window['cases'][0]['details']
raw_window = bound(w['raw'])
assert w['drawCallbacks'] == 4200 and w['drawWindow']['samples'] == 3600
assert len(w['negativeControls']) == 12 and w['normalExit'] and w['observedOwners'] == 13
assert raw_window['exit'] == dict(code=0, signal=None) and raw_window['retirement'] == dict(checked=13, alive=[])
assert raw_window['rendererHardware']['attributes']['preserveDrawingBuffer'] and not raw_window['rendererHardware']['attributes']['desynchronized']

# Preserve failed harness attempts without treating them as product failures or passes.
failed_path = root / 'artifacts/engine-functional/N08/adjacent-transform-originals/run-VuNWu2/result.json'
failed = read(bind(failed_path))
assert failed['status'] == 'FAIL' and len(failed['failures']) == 2
for folder in ('adjacent-transform-originals-geDtOH', 'adjacent-transform-originals-i1OJAv'):
    for p in (base / folder).iterdir():
        if p.is_file():
            bind(p)
for p in base.glob('adjacent-transform-*.log'):
    if p.name not in ('adjacent-transform-progress-record.log', 'adjacent-transform-sync.log', 'adjacent-transform-planning.log'):
        bind(p)
for name in ('adjacent-transform-lint.log', 'adjacent-transform-types-corrected.log', 'adjacent-transform-window-lint.log'):
    assert not (base / name).read_text(encoding='utf-8-sig').strip()
for name in ('check-adjacent-transform-originals.mjs', 'check-adjacent-transform-cost.mjs', 'check-adjacent-transform-window.mjs'):
    bind(root / 'scripts/engine-product' / name)
bind(__file__)

record = dict(identity='n08-adjacent-transform-progress/1', status='RETAINED_ORDINARY_ADJACENT_TRANSFORM_REUSE', qualification='NOT_RUN', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(prior_path), reusedHistoricalVerification=str(receipt_path), productionChanged=True, changedProductionSources=[str(projection)], productionSources=production, historicalSourceAliases=aliases, candidate=candidate, localHandoff=cost, originalProjection=originals, ordinaryInput=inputs, ordinaryWindow=window,
    failures=[dict(path=str(failed_path), status='FAIL', cases=2, resolution='Bundled import.meta.dirname lost the original module resource root; preserve each module source directory. Both unchanged original cases passed on retry.'), dict(log=str(base / 'adjacent-transform-types.log'), resolution='Targeted command omitted repository allowJs option; rerun with allowJs passed.'), dict(kind='ordinary_control_input_budget', p95Ms=inputs[0]['upperBoundMs']['p95'], budget='FAIL')],
    findings=[
        'One previous fully converted transform per projection update; exact Object.is16world lanes including signedzero. Every changed matrix still executes original conversion/admission, unchanged-object path preserved; no crossTick cache, semantic handles or renderer scheduling changes.',
        'Prior canonical24frame and current25frame equality, current50 decoded finalframe checks and1250 numericbuffer transfers pass. Local21round means of24updates improve33.8percent median; not perframeP95 or end-to-end attribution.',
        'Current original720nativeTick test compares484512drawables against frozen complete converter oracle;15invalid/static-source/clock/singular/visibility/disable/recovery comparisons pass.',
        'Current ordinary120control P95114.9846ms FAIL100; candidate95.3965ms and93.3507ms PASS100. Original5pixel/input negativecontrols and13owner retirements perrun pass. Retained under frozen samebudget criteria; run-to-run difference is not exact causal milliseconds saved.',
        'Original4200callback600warm3600measured window and12negativecontrols pass. Native commit rate, simulation andCPU callback scopes do not establish fullGPU/compositor/scanout performance qualification.',
        'Previously separated message decoding andGC are not the largest measured cache-wait classes. Receiver patch application was the main measured receive-stage cost. Sharing reduces distinct transmitted subtrees and repeated receiver cloning/freezing; it does not prove a particular GC pause reduction or remove all unexplained browser/native intervals.',
        'RAF-only publication, max2preparationtasks at0/4ms, nativeUI2 and synchronized preservedDrawingBuffer context retained. Source bindings and actual contexts checked; no new claim of visually observed temporal no-flicker.',
    ],
    next='Measure remaining ordinary input tails after retained transform sharing, with bounded same-clock receive/patch and browser/GC attribution only where still unexplained. Preserve no-flicker presentation and original100ms budget. Complete fullN08 ordinary profile/lifecycle/memory matrix separately; N06listening and N08-01administratorheap deferrals remain.', hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='adjacent-transform-progress-', dir=base))
path = out / 'result.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(path.relative_to(root).as_posix())
task['implementation']['completed'].append('相邻变换复用已接入普通生产路径：每变化矩阵仍完整转换校验，仅本次投影内精确Object.is16项复用前一私有结果；无跨Tick缓存和呈现调度改动。实际624Tick两臂25完整帧一致，50解码终帧/1250缓冲转移通过；完整本地交接21轮均值中位2.2789→1.5083ms（-33.8%），不是端到端降幅。原720Tick/484512 drawable逐项及15错误恢复比较通过，初次测试打包SDK定位失败保留并修复适配层。普通120输入对照P95114.9846ms FAIL，候选95.3965/93.3507ms均PASS100，三轮各5负控/13退出通过；原4200回调/600热身/3600采样、12负控及13退出持续窗通过。类型与lint通过。保留防闪烁RAF-only、0/4ms max2、nativeUI2和同步保留绘图缓冲；不宣称新目视无闪烁或完整N08资格，验收状态不变。')
task['implementation']['remaining'][0] = record['next']
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(path), bindings=len(hashes), productionChanged=True, status=record['status'])))
