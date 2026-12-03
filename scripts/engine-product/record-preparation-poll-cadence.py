"""Preserve the rejected third preparation experiment and restored production bound."""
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


contract = bind(root / 'docs/development/contracts/N08-PREPARATION-POLL-CADENCE.json')
spec = read(contract)
previous = bind(root / spec['baseline'])
source = spec['sources'][0]
assert sha(bind(source['snapshot'])) == sha(bind(source['path'])) == source['sha256']
rejection_log = bind(base / 'preparation-poll-cadence-rejection.log')
rejection = read(rejection_log)
candidate = bind(rejection['candidate'])
assert sha(candidate) == rejection['candidateSha256']
bind(candidate.parent / 'result.json')
gates = []
for name, count in [('unit', 6), ('gpu', 1), ('input', 1), ('tail', 1), ('restored', 3)]:
    log = bind(base / ('preparation-poll-cadence-' + name + '.log'))
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+', log.read_text(encoding='utf8'))
    assert len(matches) == count, name
    for match in matches:
        path = bind(pathlib.Path(match) / 'result.json')
        gate = read(path)
        assert gate['status'] == 'PASS' and not gate['skips'] and not gate['failures'] and not gate['changedInputs']
        assert all(c['status'] == 'PASS' for c in gate['cases'])
        for field in ['hashes', 'artifactHashes']:
            for p, expected in gate[field].items():
                if pathlib.Path(p).resolve() == pathlib.Path(source['path']).resolve() and name != 'restored':
                    assert expected == rejection['candidateSha256']
                    continue  # Archived tested candidate is authoritative for these gates.
                assert sha(p) == expected, p
                bind(p)
        gates.append(dict(log=name, path=str(path), scope=gate['scope'], cases=gate['cases']))
assert sum(len(g['cases']) for g in gates if g['log'] == 'unit') == 14
assert sum(len(g['cases']) for g in gates if g['log'] == 'restored') == 7
gpu = next(g for g in gates if g['log'] == 'gpu')['cases'][0]['details']
assert gpu['actualPngEqual'] and gpu['devicePngEqual'] and gpu['pointerEqual']
assert gpu['ownedAfterClose'] == gpu['asyncProbe']['ownedSyncs'] == 0
windows = []
for label, folder in [
    ('two-slow-all120', 'input-capture-page-prepared-6WZWcf/capture-7P2LfC'),
    ('two-fast-all120', 'input-capture-page-prepared-6WZWcf/capture-F4cjFA'),
    ('three-standard120', 'input-capture-page-prepared-wAqnGT/capture-jexWEl'),
    ('three-all120', 'input-capture-page-prepared-wAqnGT/capture-eVhfZe'),
]:
    raw_path = bind(base / folder / 'result.json')
    raw = read(raw_path)
    analysis = read(bind(raw_path.parent / 'input-latency-analysis.json'))
    assert raw['status'] == 'PASS' and analysis['status'] == 'COLLECTION_VALIDATED'
    assert analysis['budget'] == 'FAIL' and analysis['upperBoundMs']['samples'] == 120
    assert len(analysis['negativeControls']) == 5 and raw['retirement'] == {'checked': 13, 'alive': []}
    assert raw['webglContext']['desynchronized'] is False and raw['presentationInputTrace']['overflow'] == 0
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    for p, expected in analysis['hashes'].items():
        assert sha(p) == expected, p
        bind(p)
    window = dict(label=label, raw=str(raw_path), upperBoundMs=analysis['upperBoundMs'],
        budget=analysis['budget'], commits=analysis['commits'])
    for filename, field in [('input-tail-stage-analysis.json', 'stages'),
                            ('input-fence-cadence.json', 'summary'),
                            ('preparation-poll-cadence.json', 'work')]:
        path = raw_path.parent / filename
        if not path.exists():
            assert filename == 'preparation-poll-cadence.json' and label == 'two-slow-all120' or label == 'three-standard120' and filename != 'preparation-poll-cadence.json'
            continue
        artifact = read(bind(path))
        for p, expected in artifact['hashes'].items():
            assert sha(p) == expected, p
            bind(p)
        window[field] = artifact[field]
        if filename == 'preparation-poll-cadence.json':
            assert len(artifact['negativeControls']) == 2
            assert artifact['limit'] == (3 if label.startswith('three') else 2)
    windows.append(window)
assert windows[-1]['work']['maximum'] == 3 and windows[-1]['work']['histogram']['3'] == 47
for p in base.glob('preparation-poll-cadence-*.log'):
    bind(p)
for name in ['check-preparation-poll-cadence.mjs', 'check-preparation-poll-cadence-gpu.mjs',
             'analyze-input-fence-cadence.py', 'analyze-preparation-poll-cadence.py']:
    bind(root / 'scripts/engine-product' / name)
bind(__file__)
out = pathlib.Path(tempfile.mkdtemp(prefix='preparation-poll-cadence-progress-', dir=base))
report = dict(identity='n08-preparation-poll-cadence-progress/1',
    status='EXPERIMENT_REJECTED_TWO_PREPARATIONS_RESTORED_INPUT_QUALIFICATION_INCOMPLETE',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), previous=str(previous),
    decision=rejection, gates=gates, windows=windows,
    verification=dict(candidateTypecheck='PASS', candidateTargetedLint='PASS', restoredOriginalCases=7),
    findings=[
        'Slow and fast source-bound windows show different first-observed GPU fence completion times. Animation last-pending to ready gapP95=11.6/10.1ms. These gaps do not prove the GPU was ready earlier; incomplete boundary fences remain excluded explicitly.',
        'Candidate changes only the per-RAF preparation allowance2to3at0/4/4ms. Original2-callback assertions run unchanged against frozen source; derived3-callback assertions retain lifecycle/failure/coalescing checks.14cases pass. Real Electron PNG/pointer/Scene picking/5200msidle/device recovery and all owned resources retiring pass.',
        'Ordinary first20trace uses8third checks; all120trace uses47third checks across839intervals, max3,1247preparation callbacks. Source-bound work analyzer rejects a too-small allowance and unmatched callback. No new diagnostic GPU polls are added.',
        'All120animation gapP95 decreases10.1to7.1ms and first-observed completionP95=19.3to16.8ms, but frameToDrawP95=41.5to43.0ms. Separate windows cannot establish causal GPU speedup or stable regression.',
        'Candidate ordinary120inputP95=109.8260ms and all120=104.9092ms remainFAIL100ms. No demonstrated end-to-end benefit justifies raising the ordinary work allowance; candidate archived and exact original2-callback source restored. Original7cases then pass without modification.',
    ],
    next='Keep two preparations. Attribute actual GPU execution separately from command-queue/readiness waiting with the existing bounded GPU timer observer on the current ordinary path; include query readiness, disjoint/device/retirement and observer cost. Do not repeat higher polling frequency or reverted overlap variants without new evidence.',
    limitations=['N08-02 remains IMPLEMENTING with all three acceptance items NOT_RUN. No full-frame, physical scanout, cross-profile or memory qualification.',
        'Owner-confirmed no flicker and normal composition remain. N06 listening and administrator heap-terminal deferrals unchanged.'], hashes=hashes)
result = out / 'result.json'; result.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('preparation-poll-cadence-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成预检查频次对照并撤回无端到端收益的实验：旧2次/候选3次共14调度断言、真实Electron画面/输入/闲置/设备恢复/资源退休通过。全120追踪证明839帧间隔中实际执行47次第三检查，始终≤3；动画最后pending→ready间隔P95=10.1→7.1ms，但frame→drawP95=41.5→43.0ms，输入P95=109.8260/104.9092ms均FAIL。已归档候选并逐字恢复原2次上限，原7项断言再通过；不将采样差异当稳定因果或资格。')
task['implementation']['remaining'][0] = '保持2次预检查及已集成的缓存行标记/单份冻结证明。下一步用有界GPU计时观察器区分实际执行与命令队列/就绪等待，保留disjoint、设备丢失、查询回收及观察成本；目前输入预算仍FAIL，3次预检查实验未证明端到端改善已撤回，不无证据重试。整窗闪烁已获用户确认消失；整帧、物理呈现、跨档位/DPI及内存/设备暂缓继续保留。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), files=len(hashes), gates=len(gates), windows=len(windows), restored=source['sha256'])))
