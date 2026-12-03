"""Bind current ordinary 2D/3D windows without promoting partial qualification."""
import collections
import datetime
import hashlib
import json
import pathlib
import shutil
import sys
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes, cache = {}, {}

def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))

def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    stat = p.stat()
    signature = (stat.st_size, stat.st_mtime_ns)
    if p not in cache or cache[p][0] != signature:
        with p.open('rb') as f:
            h = hashlib.file_digest(f, 'sha256').hexdigest()
        after = p.stat()
        assert signature == (after.st_size, after.st_mtime_ns)
        cache[p] = (signature, h)
    h = cache[p][1]
    assert expected is None or h == expected, (str(p), expected, h)
    hashes[str(p)] = h
    return p

def bound(p):
    d = read(bind(p))
    for key in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for f, h in d.get(key, {}).items():
            bind(f, h)
    return d

receipt_path = base / 'adjacent-transform-final-verification.json'
receipt = read(bind(receipt_path))
previous_path = base / 'adjacent-transform-progress-6aig7o3_/result.json'
previous = read(bind(previous_path, receipt['hashes'][str(previous_path)]))
production = previous['productionSources']
for f, h in production.items():
    bind(f, h)
contract_path = root / 'docs/development/contracts/N08-RETAINED-TRANSFORM-PRESETS.json'
contract = bound(contract_path)
hardware_path = contract['hardwareBeforeCapture']['path']
hardware = read(bind(hardware_path, contract['hardwareBeforeCapture']['sha256']))
budget = read(bind(root / 'docs/design/R16-MEASUREMENT-CONTRACT.json'))
assert hardware['id'] == budget['reference']['id']
rows = [('mixed', 'adjacent-transform-window', 'run-53YDpf', 1198, 128, True, True),
        ('3d', 'retained-transform-presets', sys.argv[1], 1196, 128, True, False),
        ('2d', 'retained-transform-presets', sys.argv[2], 1191, 0, False, False)]
cases = []
for preset, name, run, objects, animated, controller, reused in rows:
    gate_path = root / 'artifacts/engine-functional/N08' / name / run / 'result.json'
    g = bound(gate_path)
    assert g['status'] == 'PASS' and len(g['cases']) == 1 and g['cases'][0]['status'] == 'PASS'
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    details = g['cases'][0]['details']
    raw_path = pathlib.Path(details['raw'])
    r = bound(raw_path)
    prepared = bound(raw_path.parent.parent / 'prepared.json')
    for f, h in production.items():
        if f in prepared['sourceHashes']:
            assert prepared['sourceHashes'][f] == h
    projection = str(root / 'studio/presentation/native-render-projection.ts')
    assert prepared['sourceHashes'][projection] == production[projection]
    m = r['measurement']
    assert m['profile']['preset'] == preset and m['profile']['objects'] == objects
    assert m['drawCallbacks'] == 4200 and m['drawWindow']['samples'] == 3600
    assert m['profile']['warmup'] == 600 and m['profile']['measured'] == 3600
    assert m['commitWindow']['intervals'] == 3600 and len(m['segments']) == 6
    assert len(r['negativeControls']) == 12 and r['exit'] == dict(code=0, signal=None)
    assert r['retirement'] == dict(checked=13, alive=[]) and r['sourcePreserved']
    assert r['pause']['afterHold'] == dict(tick=r['pause']['tick'], status='paused')
    device = r['rendererHardware']
    assert device['backing'] == [1280, 720] and device['dpi'] == 1
    assert device['attributes']['preserveDrawingBuffer'] and not device['attributes']['desynchronized']
    if not reused:
        assert r['hardwareInventory'] == hardware
    payload = r['initial']['renderSnapshot']['payload']
    visible = [v for v in payload['drawables'] if v['visible']]
    assert collections.Counter(v['space'] for v in visible) == ({'3d':1152,'2d':1} if preset == 'mixed' else {preset:1152})
    assert sum(bool(v.get('animation')) for v in visible) == animated
    assert bool(payload.get('controller')) == controller
    screenshot = bind(raw_path.parent / 'workbench.png')
    cases.append(dict(preset=preset, reusedExactProduction=reused, gate=str(gate_path), raw=str(raw_path), measurement=m, rendererHardware=device, pause=r['pause'], retirement=r['retirement'], negativeControls=r['negativeControls'], visibleSpaces=dict(collections.Counter(v['space'] for v in visible)), animatedDrawables=animated, screenshot=str(screenshot)))

for p in base.glob('retained-transform-*.log'):
    if not p.name.startswith('retained-transform-presets-record') and p.name not in ('retained-transform-presets-sync.log', 'retained-transform-presets-planning.log'):
        bind(p)
assert not (base / 'retained-transform-presets-lint-final.log').read_text(encoding='utf-8-sig').strip()
bind(root / 'scripts/engine-product/check-retained-transform-presets.mjs')
bind(__file__)
bind(base / 'retained-transform-presets-recorder-before-mixed-count.py')
bind(base / 'retained-transform-presets-record.log')
bind(base / 'retained-transform-presets-recorder-before-log-exclusion.py')
bind('D:\\game-creator\\artifacts\\engine-product\\N08\\retained-transform-presets-progress-zvykfgy4\\result.json')
bind(base / 'retained-transform-presets-record-corrected.log')
record = dict(identity='n08-retained-transform-presets/1', status='CURRENT_STUDIO_THREE_PRESETS_MEASURED_NOT_QUALIFIED', qualification='NOT_RUN', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous_path), reusedHistoricalVerification=str(receipt_path), contract=str(contract_path), productionChanged=False, productionSources=production, hardwareBeforeCapture=hardware, cases=cases,
    findings=[
        'New ordinary3d and2d current-source builds preserve original1196/1191objects and1152visible drawables. 3d includes128animatedparts andcontroller;2d includes neither. Exact-source mixed window from retainedtransform acceptance is reused, not remeasured.',
        'Eachwindow has original600warm3600measured4200callbacks, independent3600nativecommitintervals andsix600intervalsegments. Original12corruptioncontrols,normalpausehold,audioclosure,13PIDbirthretirements andsourcepreservation pass. No qualification inferred from collectionPASS.',
        'Fresh hardware identity equals adopted reference; actualWebGLadapter/backing/DPI/context recorded pernewwindow. Synchronized preserveDrawingBuffer andRAF/0/4msmax2presentation remain unchanged.',
        'CPUcallbackduration,callbackstartcadence andnativecommitcadence are separate. 3d callbackspacing remains above16.7ms target; do not infer completeframePASS from lowerCPUtime or60Hznativecommits. Presets are distinct workloads, not a controlled GPU-only comparison.',
        'First completed report self-bound its active writer log beforefinaloutput; retained as superseded evidence, excluded fromplan. Currentreport excludes active recorderlogs and binds completed failedattempts explicitly.',
        'Initial new recorder incorrectly applied1152visible count to mixed too; originalmixed retains1152three-dimensional plusone2D drawable. Frozen originalfixture andallcollectionassertions unchanged; recorderfailure andsource snapshot retained.',
        'Original input control114.9846msFAIL andretainedcandidate95.3965/93.3507msPASS remain previous narrowmixed evidence. Newpreset pause roundtrips are singlecontrolobservations, notinputP95. Three repetitions, fullhost/DPI/completeframe/input matrix andlong-run qualification remain incomplete.',
    ],
    next='Current production now has ordinarymixed/3d/2d windows. Prioritize the still-failing3d/mixed presentation interval: measure the current retainedtransform pipeline with bounded same-clock candidate/fence/main-thread stages before any change. Do not infer GPUselftime frompoll gaps, shorten previouslyrejectedtimers or weaken numericaladmission. Complete requiredthree-repetition/host/DPI qualification onlywithinitsactualscope; hearing/adminheap deferrals remain.', hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='retained-transform-presets-progress-', dir=base))
path = out / 'result.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(path.relative_to(root).as_posix())
brief = []
for row in cases[1:]:
    m = row['measurement']
    brief.append(f"{row['preset']}原生{m['commitWindow']['commitsPerSecond']:.6f}Hz、模拟P95{m['simulationP95Ms']:.4f}ms、CPU回调P95{m['drawWindow']['callbackP95Ms']:.2f}ms、回调间隔P95{m['drawWindow']['startCadenceP95Ms']:.2f}ms")
task['implementation']['completed'].append('保留相邻变换复用后的当前生产补齐3d/2d普通窗口，硬件/驱动/电源身份与采用参考机一致；原1196/1191对象、1152可见对象及128/0动画部件保持。'+'；'.join(brief)+'。各4200回调/600热身/3600采样、独立3600提交间隔/六子段、12负控、普通暂停保持/音频关闭/13进程身份回收通过；最新mixed按精确源码复用。防闪烁呈现未改，低CPU或约60Hz原生提交不代表完整帧达标；三轮、全宿主/DPI/输入和长时资格仍缺，不更新N08三项验收。')
task['implementation']['remaining'][0] = record['next']
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(path), bindings=len(hashes), productionChanged=False, status=record['status'])))
