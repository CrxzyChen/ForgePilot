"""Record current source-bound sample counts, without treating counts as CPU time."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes = {}


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    with p.open('rb') as f:
        digest = hashlib.file_digest(f, 'sha256').hexdigest()
    if expected is not None:
        assert digest == expected, p
    hashes[str(p)] = digest
    return p


gate_path = bind(root / 'artifacts/engine-functional/N08/input-renderer-profile/run-e32WR4/result.json')
gate = read(gate_path)
assert gate['status'] == 'PASS' and not gate['skips'] and not gate['failures'] and not gate['changedInputs']
assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
for p, expected in {**gate['hashes'], **gate['artifactHashes']}.items():
    bind(p, expected)
folder = base / 'input-capture-page-prepared-fmBq4x/capture-sN9TP8'
raw_path = bind(folder / 'result.json')
raw = read(raw_path)
counts_path = bind(folder / 'renderer-sample-counts.json')
counts = read(counts_path)
analysis_path = bind(folder / 'input-latency-analysis.json')
analysis = read(analysis_path)
assert counts['samples'] == 2347 and counts['status'] == 'COUNT_ONLY' and not counts['invalidTimeDeltas']
assert sum(r['samples'] for r in counts['nodes']) == sum(r['samples'] for r in counts['owners']) == counts['samples']
for collection in [counts['bindings'], analysis['hashes']]:
    for p, expected in collection.items():
        bind(p, expected)
assert raw['retirement'] == {'checked': 13, 'alive': []}
assert analysis['budget'] == 'FAIL' and analysis['upperBoundMs']['samples'] == 120
assert raw['webglContext']['desynchronized'] is False
assert analysis['status'] == 'COLLECTION_VALIDATED' and len(analysis['negativeControls']) == 5
previous = bind(base / 'gpu-preparation-overlap-progress-zecgqc24/result.json')
bind(root / 'docs/development/contracts/N08-INPUT-RENDERER-PROFILE.json')
bind(root / 'docs/development/contracts/N08-TRANSFER-GRAPH-ITERATION.json')
for name in ['current-renderer-cpu-profile.log', 'current-renderer-cpu-samples.log', 'current-renderer-profile-input-analysis.log']:
    bind(base / name)
bind(__file__)
out = pathlib.Path(tempfile.mkdtemp(prefix='current-renderer-cpu-progress-', dir=base))
report = dict(identity='n08-current-renderer-cpu-progress/1', status='CURRENT_FUNCTION_SAMPLES_RECORDED_NOT_QUALIFIED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous),
    raw=str(raw_path), gate=str(gate_path), counts=str(counts_path), analysis=str(analysis_path),
    sampleCount=counts['samples'], requestedIntervalUs=1000, profiledInputs=20,
    observedDurationMs=raw['cpu']['durationMs'], owners=counts['owners'], hotNodes=counts['nodes'][:30],
    inputUpperBoundMs=analysis['upperBoundMs'], inputBudget='FAIL',
    findings=[
        'Reused existing bounded profiler on current restored normal-composition production build: first20inputs after600warmup,2347samples over3335.884ms, no invalid time deltas. All120input/ledger/pixel/retirement assertions and five negative controls retained.',
        'Counts locate activity in renderer transactions, immutable publication ownership, visibility caches and draw state. Native/program/idle/GC samples are retained, not assigned to arbitrary code or subtracted from latency.',
        'This profile follows palette admission and Float32 finite-sum changes; older function profiles are not assumed to represent current relative costs.',
        'The earlier privategraph for-in experiment already removed431423Object.values allocations over451actualpublications without CPU-time improvement and was reverted. This profile alone does not justify repeating the same replacement.',
    ],
    next='Use these source-bound call stacks to isolate recurring work in publication ownership and visibility/draw-state processing. Freeze the exact behavior before another implementation; preserve original admission, mutable-input semantics and failure handling. Measure any new candidate in ordinary input after correctness checks.',
    limitations=['Unweighted samples are not exact function milliseconds or CPU-time percentages; profiling overhead remains.',
        'Profiled inputP95=133.6688ms FAIL; no qualification from this diagnostic. No production source was changed.',
        'N08-02 remains IMPLEMENTING with all acceptance NOT_RUN; listening and administrator heap deferrals remain.'], hashes=hashes)
result = out / 'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('current-renderer-cpu-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('对恢复后的当前生产路径补采函数级CPU证据：600Tick预热后前20输入、1ms请求间隔获得2347样本，3335.884ms窗口、无无效时间差；绑定实际bundle/source-map与源码。热点包括发布图冻结、可见性缓存和绘制状态，保留program/idle/GC，不把样本数换算成精确CPU耗时。完整120输入与回收检查通过，但带采样P95=133.6688ms仍FAIL。此前for-in遍历虽少431423临时数组却无CPU收益，继续保留其撤回结论，未重复实现。')
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), files=len(hashes), samples=counts['samples'], inputBudget='FAIL')))
