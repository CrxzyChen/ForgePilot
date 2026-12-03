"""Bind scoped cache lifetime evidence; never promote input/frame qualification."""
import datetime
import hashlib
import json
import pathlib
import re
import shutil
import sys
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes = {}


def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(p):
    p = pathlib.Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p


contract = bind(root / 'docs/development/contracts/N08-NUMERIC-VISIT-EPOCH.json')
spec = read(contract)
previous = bind(root / spec['baseline'])
for row in spec['sources']:
    assert sha(bind(row['snapshot'])) == row['sha256']
gates = []
for name in ['unit', 'frustum', 'numeric-lane-identity', 'private-numeric-matrix-borrow',
             'bounds-version-key', 'shadow-matrix-borrow', 'gpu', 'input', 'tail', 'baseline-tail', 'tail-repeat']:
    log = bind(base / ('numeric-visit-epoch-' + name + '.log'))
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+', log.read_text(encoding='utf8'))
    assert len(matches) == 1, name
    path = bind(pathlib.Path(matches[0]) / 'result.json')
    gate = read(path)
    assert gate['status'] == 'PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    for field in ['hashes', 'artifactHashes']:
        for p, expected in gate[field].items():
            if name == 'baseline-tail' and pathlib.Path(p).resolve() == pathlib.Path(spec['sources'][0]['path']).resolve():
                assert expected == spec['sources'][0]['sha256']
                assert sha(spec['sources'][0]['snapshot']) == expected
                continue  # Baseline gate binds the frozen original, restored only during its run.
            assert sha(p) == expected, p
            bind(p)
    gates.append(dict(name=name, path=str(path), scope=gate['scope'], cases=gate['cases']))
unit = gates[0]['cases']
assert len(unit) == 5
work = unit[0]['details']
assert work['original']['adds'] == work['original']['reads'] == 122880
assert work['current']['adds'] == work['current']['reads'] == 0
assert work['original']['result'] == work['current']['result']
timing = unit[-1]['details']
assert len(timing['samples'][0]) == len(timing['samples'][1]) == 30
assert timing['current']['p50'] < timing['original']['p50']
gpu = next(g for g in gates if g['name'] == 'gpu')['cases'][0]['details']
assert gpu['actualPngEqual'] and gpu['pointerEqual'] and gpu['devicePngEqual']
assert gpu['ownedAfterClose'] == gpu['asyncProbe']['ownedSyncs'] == 0
assert gpu['asyncProbe']['fences'] == gpu['asyncProbe']['deleted']
windows = []
assert len(sys.argv) == 5
for label, arg in zip(['standard120', 'all120trace', 'adjacent-original-all120trace', 'repeat-all120trace'], sys.argv[1:]):
    raw_path = bind(arg)
    analysis_path = bind(raw_path.parent / 'input-latency-analysis.json')
    raw, analysis = read(raw_path), read(analysis_path)
    assert raw['status'] == 'PASS' and analysis['status'] == 'COLLECTION_VALIDATED'
    assert analysis['upperBoundMs']['samples'] == 120 and len(analysis['negativeControls']) == 5
    assert raw['retirement'] == {'checked': 13, 'alive': []}
    assert raw['webglContext']['desynchronized'] is False
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    assert raw['presentationInputTrace']['overflow'] == 0
    for p, expected in analysis['hashes'].items():
        assert sha(p) == expected, p
        bind(p)
    window = dict(label=label, raw=str(raw_path), analysis=str(analysis_path),
        budget=analysis['budget'], upperBoundMs=analysis['upperBoundMs'],
        warmup=analysis['warmup'], commits=analysis['commits'])
    if label != 'standard120':
        stage = read(bind(raw_path.parent / 'input-tail-stage-analysis.json'))
        assert stage['status'] == 'ALL120_STAGES_VALIDATED' and len(stage['negativeControls']) == 3
        for p, expected in stage['hashes'].items():
            assert sha(p) == expected, p
            bind(p)
        window['stages'] = stage['stages']
    windows.append(window)
for p in base.glob('numeric-visit-epoch-*.log'):
    bind(p)
for name in ['check-numeric-visit-epoch.mjs', 'check-numeric-visit-epoch-gpu.mjs']:
    bind(root / 'scripts/engine-product' / name)
bind(pathlib.Path(spec['sources'][0]['snapshot']).parent / 'candidate.ts')
bind(__file__)
out = pathlib.Path(tempfile.mkdtemp(prefix='numeric-visit-epoch-progress-', dir=base))
sources = []
for row in spec['sources']:
    p = bind(row['path'])
    snapshot = out / p.name
    shutil.copyfile(p, snapshot)
    bind(snapshot)
    sources.append(dict(path=str(p), snapshot=str(snapshot), sha256=sha(p)))
report = dict(identity='n08-numeric-visit-epoch-progress/1',
    status='ORDINARY_BOUNDED_ROW_VISIT_STAMPS_ADOPTED_QUALIFICATION_INCOMPLETE',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous),
    productionSources=sources, gates=gates, windows=windows, work=work,
    pairedCpu={k: v for k, v in timing.items() if k != 'samples'},
    verification=dict(typecheck=dict(status='PASS', log=str(base / 'numeric-visit-epoch-types.log')),
        targetedLint=dict(status='PASS', log=str(base / 'numeric-visit-epoch-lint.log'))),
    findings=[
        'Matrix/frustum caches stamp existing bounded rows instead of repeatedly adding/reading separate seen Sets. begin and finish rotate empty identity tokens, preserving before-begin/after-finish resolution, version availability, pruning, clear, unchanged row/byte capacities and exact numeric comparison.',
        '20passes across1024actualfixture matrices and2048main/shadow visibility rows remove122880Set.add and122880Set.has calls with identical values and reports. Local paired30sample median1.0845875to0.85228125ms is diagnostic only, not a whole-frame or input timing claim.',
        'New5case differential check covers repeated/implicit frame lifetimes, changed lanes/bounds/depth/outline, rejected tokens and failed prepare, capacity/oversized replacement and retirement. Original frustum2,numeric4,private-borrow3,bounds3,shadow2 cases pass without weakened assertions.',
        'Frozen/current actual Electron PNG equality, Game pointer input, Scene672picking regions,5200msidle recovery, device-loss/restore PNG equality and all23sync deletions pass; no readback before ready or blocking wait.',
        'Three candidate ordinary120input collections and an adjacent frozen-original all120trace retain all pixel/sequence/commit/process-retirement checks. The original uses the existing verified build: only the numeric-cache source differs, temporarily restored with hash guards, then candidate restored. No client reinstall or publication. Candidate104.0915/145.4707/103.0041ms and original105.7734ms allFAIL100ms. The145mswindow remains evidence; a repeated all120trace does not reproduce it, but no stable causal speedup, physical scanout, whole-frame or cross-profile qualification is inferred.',
    ],
    next='Use current all120 stage evidence to investigate input-to-store scheduling and frame-to-draw work. Preserve normal composition, immutable ownership and exact numeric/resource invalidation; do not revive rejected overlap/cutover/uniform variants without new evidence.',
    limitations=['N08-02 remains IMPLEMENTING; all three acceptance items NOT_RUN.',
        'Owner confirms no whole-Studio flicker. Physical scanout, retained heap and cross-profile qualification remain incomplete; N06 listening and administrator heap terminal deferrals unchanged.'],
    hashes=hashes)
result = out / 'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('numeric-visit-epoch-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
metrics = '/'.join(f"{w['upperBoundMs']['p95']:.4f}ms({w['budget']})" for w in [windows[0], windows[1], windows[3]])
baseline = f"{windows[2]['upperBoundMs']['p95']:.4f}ms({windows[2]['budget']})"
task['implementation']['completed'].append('普通矩阵/视锥缓存改用有界行上的本帧标记，删除独立seen集合重复访问；1024矩阵/2048可见性行20轮移除122880次add和122880次has，值与计数一致。帧前/帧后/重复finish、失效/失败、容量溢出及清理对照5项通过；原相关14项通过。真实Electron前后PNG、Game输入、Scene拾取、5.2秒闲置、设备恢复和23同步对象全部释放通过。局部中位1.085→0.852ms；三轮120输入P95='+metrics+'，相邻原实现全量追踪='+baseline+'；全量复测未重现145ms但保留该失败，不据此宣布稳定输入收益、整帧或物理呈现资格。')
task['implementation']['remaining'][0] = '继续从已集成的单份私有冻结证明和数值缓存行标记路径优化输入延迟；本轮普通/全量追踪/复测120输入P95='+metrics+'，相邻原实现='+baseline+'。结合全120阶段分解定位input→store及frame→draw等待，保留精确数值、可变输入、资源失效和失败处理；不挑历史最低值，不重复无新证据的重叠/候选切换/uniform/for-in实验。用户已确认无整窗闪烁；整帧、跨档位/DPI和内存/设备暂缓继续保留。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), files=len(hashes), gates=len(gates), windows=windows)))
