"""Bind rejected experiments to actual results and the restored production baseline."""
import datetime
import hashlib
import json
import pathlib
import re
import shutil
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


previous = bind(base / 'draw-backpressure-progress-sv6sro33/result.json')
owner = bind(base / 'shell-manual-preview-3331a545/owner-observation.json')
assert read(owner)['status'] == 'OWNER_CONFIRMED_NO_FLICKER'
windows = []
for label, folder in [
    ('retained-main-fence-baseline', 'input-capture-page-prepared-51LVe4/capture-2ZLPl4'),
    ('rejected-cpu-overlap', 'input-capture-page-prepared-tyuoGH/capture-bDWpz1'),
    ('rejected-ready-cutover', 'input-capture-page-prepared-Z1aOvi/capture-HowY9H'),
]:
    raw_path = bind(base / folder / 'result.json')
    analysis_path = bind(raw_path.parent / 'input-latency-analysis.json')
    raw, analysis = read(raw_path), read(analysis_path)
    assert raw['status'] == 'PASS' and analysis['status'] == 'COLLECTION_VALIDATED'
    assert analysis['upperBoundMs']['samples'] == 120 and len(analysis['negativeControls']) == 5
    assert raw['retirement'] == {'checked': 13, 'alive': []}
    assert raw['webglContext']['desynchronized'] is False
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    for p, expected in analysis['hashes'].items():
        assert sha(p) == expected, p
        bind(p)
    trace = raw['presentationInputTrace']
    assert trace['overflow'] == 0
    windows.append(dict(label=label, raw=str(raw_path), analysis=str(analysis_path),
        upperBoundMs=analysis['upperBoundMs'], budget=analysis['budget'],
        warmup=analysis['warmup'], commits=analysis['commits'],
        readyCutovers=sum(r[0] == 13 for r in trace['rows']),
        mainDrawWaits=sum(r[0] == 15 for r in trace['rows']),
        traceScope='First20 inputs only; latency samples cover all120'))

gates = []
for name in ['draw-cpu-overlap-gpu.log', 'draw-cpu-overlap-gpu-final.log',
    'draw-cpu-overlap-owner.log', 'draw-cpu-overlap-input.log',
    'draw-ready-cutover-unit.log', 'draw-ready-cutover-gpu.log',
    'draw-ready-cutover-gpu-candidate.log', 'draw-ready-cutover-input.log']:
    log = bind(base / name)
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+', log.read_text(encoding='utf8'))
    assert len(matches) == 1, name
    path = bind(pathlib.Path(matches[0]) / 'result.json')
    gate = read(path)
    assert not gate['skips'] and not gate['changedInputs']
    failed = [c for c in gate['cases'] if c['status'] != 'PASS']
    assert len(failed) == len(gate['failures'])
    assert (gate['status'] == 'PASS') == (not failed)
    for p, expected in gate['artifactHashes'].items():
        assert sha(p) == expected, p
        bind(p)
    gates.append(dict(path=str(path), scope=gate['scope'], status=gate['status'],
        cases=gate['cases'], failures=len(failed), skips=0))

for name in ['N08-DRAW-CPU-OVERLAP.json', 'N08-DRAW-READY-CUTOVER.json']:
    bind(root / 'docs/development/contracts' / name)
decisions = []
for folder in ['draw-cpu-overlap-before-utux4h69', 'draw-cpu-overlap-rejected-0om3swak',
    'draw-ready-cutover-before-m838pvel', 'draw-ready-cutover-rejected-pt5lxwjb']:
    for p in (base / folder).rglob('*'):
        if p.is_file():
            bind(p)
    if (base / folder / 'result.json').exists():
        decisions.append(str(base / folder / 'result.json'))
for pattern in ['draw-cpu-overlap-*.log', 'draw-ready-cutover-*.log']:
    for p in base.glob(pattern):
        bind(p)
for name in ['check-draw-ready-cutover-ownership.mjs', 'check-draw-ready-cutover-gpu.mjs',
    'prepare-draw-ready-cutover-timeline.mjs']:
    bind(root / 'scripts/engine-product' / name)
bind(__file__)

# Restored files must match their frozen pre-experiment bytes, not merely typecheck.
sources = read(root / 'docs/development/contracts/N08-DRAW-READY-CUTOVER.json')['sources']
for row in sources:
    assert sha(row['path']) == row['sha256'] == sha(row['snapshot']), row['path']
    bind(row['path']); bind(row['snapshot'])
for row in read(previous)['productionSources']:
    assert sha(row['path']) == row['sha256'], row['path']
    bind(row['path'])
out = pathlib.Path(tempfile.mkdtemp(prefix='draw-cutover-experiments-', dir=base))
report = dict(identity='n08-draw-cutover-experiments/1', status='EXPERIMENTS_REJECTED_BASELINE_RESTORED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous),
    ownerObservation=str(owner), restoredSources=sources, decisions=decisions, windows=windows, gates=gates,
    findings=[
        'CPU preparation overlap with prior main-GPU completion passed real GPU lifecycle checks but ordinary input P95 rose from107.0856ms to146.9528ms; rejected.',
        'Once-only latest-applied-input replacement at draw-ready, including the transition inside RAF, passed five ownership checks and whole135Tick realGPU pixel equivalence;17fences retired with zero owned resources.',
        'First ready-cutover GPU probe confused main-completion pending with an actual pending candidate, producing READY_REPLACEMENT_NOT_EXERCISED; retained failure and corrected the private test probe.',
        'Probe adapter retry had a newline syntax error before gate execution; preserved original script and log. Final probe explicitly waits for candidate121 before injecting135.',
        'Ordinary ready-cutover window exercised13cutovers in first20traced inputs but all120input P95 was138.0791ms; rejected and allfour sources restored exactly.',
        'No latency budget passed. Retained baseline remains107.0856ms; normal composition and owner-confirmed no-flicker observation remain unchanged.',
    ],
    limitations=['Input PNG receipt/decode upper bound includes observation cost; no physical scanout claim.',
        'N08-02 acceptance remains NOT_RUN, with100ms input budget FAIL and broader qualification incomplete.',
        'Listening acceptance remains deferred; administrator heap terminal remains unavailable.'], hashes=hashes)
result = out / 'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('draw-cutover-experiments-' in p for p in task['evidence']), 'Already recorded'
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成主画面GPU队列限制上的两项对照实验：CPU准备重叠真实GPU/生命周期验证通过，但120输入P95升至146.9528ms；可绘制边界最新输入候选切换通过5项所有权检查及完整Tick135像素对照、17栅栏零残留，普通路径首20输入实际发生13次切换，但120输入P95为138.0791ms。两项均撤回，4个生产文件精确恢复到107.0856ms基线；保留首次探针未触发切换失败和适配器语法错误，未推进100ms预算或N08-02验收。')
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), files=len(hashes), gates=len(gates), windows=len(windows))))
