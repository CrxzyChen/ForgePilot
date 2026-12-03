"""Preserve rejected CPU/storage and ready-frame experiments without advancing acceptance."""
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


owner = bind(base / 'shell-manual-preview-3331a545/owner-observation.json')
assert read(owner)['status'] == 'OWNER_CONFIRMED_NO_FLICKER'
previous = bind(base / 'synchronized-input-followup-0q8eayes/result.json')
decisions = [bind(base / p) for p in [
    'uniform-storage-rejected-_2g5fvr9/result.json',
    'ready-input-rejected-ffj100i8/result.json',
]]
uniform, ready = map(read, decisions)
assert uniform['status'] == ready['status'] == 'REJECTED_NO_END_TO_END_BENEFIT'
assert sha(uniform['source']) == uniform['restoredSha256']
bind(uniform['source']); bind(uniform['candidateSource']); bind(uniform['restoredSource'])
for row in ready['sources']:
    assert sha(row['path']) == row['restoredSha256']
    assert sha(row['candidate']) == row['candidateSha256']
    for key in ['path', 'candidate', 'restored']:
        bind(row[key])

windows = []
for label, path in [
    ('synchronized-baseline', 'input-capture-page-prepared-caIu4v/capture-7pXS5y'),
    ('rejected-uniform-storage', 'input-capture-page-prepared-PQXOI4/capture-cOokVt'),
    ('rejected-uniform-scalar', 'input-capture-page-prepared-JS00gT/capture-7gwNA5'),
    ('rejected-ready-input', 'input-capture-page-prepared-KxZUhr/capture-A0mzkn'),
    ('rejected-ready-input-cache', 'input-capture-page-prepared-xE1WZS/capture-6AXbDu'),
]:
    raw_path = bind(base / path / 'result.json')
    analysis_path = bind(base / path / 'input-latency-analysis.json')
    raw, analysis = read(raw_path), read(analysis_path)
    assert raw['status'] == 'PASS' and analysis['status'] == 'COLLECTION_VALIDATED'
    assert analysis['budget'] == 'FAIL' and analysis['upperBoundMs']['samples'] == 120
    assert raw['webglContext']['desynchronized'] is False
    assert raw['retirement'] == {'checked': 13, 'alive': []}
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    assert len(analysis['negativeControls']) == 5
    for p, expected in analysis['hashes'].items():
        assert sha(p) == expected, p
        bind(p)
    replacements = [row for row in raw['presentationInputTrace']['rows'] if row[0] == 13]
    if label.startswith('rejected-ready'):
        assert replacements and all(row[4] == 1 and row[3] > row[2] for row in replacements)
    windows.append(dict(label=label, raw=str(raw_path), analysis=str(analysis_path),
                        upperBoundMs=analysis['upperBoundMs'], commandMs=analysis['commandMs'],
                        observerMs=analysis['acceptedObserverMs'], causal=analysis['causal'],
                        commits=analysis['commits'], warmup=analysis['warmup'],
                        first20ReadyReplacements=len(replacements), retirement=raw['retirement'], budget='FAIL'))

gates = []
for name in [
    'synchronized-renderer-cpu.log', 'uniform-storage-original-gpu.log',
    'uniform-storage-gpu.log', 'uniform-storage-gpu-retry.log', 'uniform-storage-viewport.log',
    'uniform-scalar-gpu.log', 'uniform-scalar-ledger.log', 'uniform-scalar-viewport.log',
    'uniform-storage-input.log', 'uniform-scalar-input.log',
    'ready-input-ownership.log', 'ready-input-scheduler.log', 'ready-input-gpu.log',
    'ready-input-gpu-retry.log', 'ready-input-gpu-barrier.log', 'ready-input-input.log',
    'ready-input-cache-ownership.log', 'ready-input-cache-gpu.log', 'ready-input-cache-input.log',
]:
    log = bind(base / name)
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+', log.read_text(encoding='utf8'))
    # Some adapter failures occur before a gate can be created. Preserve the log.
    assert len(matches) <= 1, name
    if not matches:
        gates.append(dict(log=str(log), status='ADAPTER_FAILED_BEFORE_GATE', cases=[]))
        continue
    p = bind(pathlib.Path(matches[0]) / 'result.json'); gate = read(p)
    assert not gate['skips'] and not gate['changedInputs']
    failed = [c for c in gate['cases'] if c['status'] != 'PASS']
    assert len(failed) == len(gate['failures'])
    assert (gate['status'] == 'PASS') == (not failed)
    for artifact, expected in gate['artifactHashes'].items():
        assert sha(artifact) == expected, artifact
        bind(artifact)
    gates.append(dict(path=str(p), status=gate['status'],
                      cases=[dict(id=c['id'], status=c['status'], details=c.get('details')) for c in gate['cases']],
                      failures=len(failed), skips=0))

for folder in [
    'uniform-storage-before-qh8uiesb', 'uniform-storage-method-GBOb1s',
    'uniform-scalar-before-ivof7h37', 'uniform-storage-rejected-_2g5fvr9',
    'ready-input-before-tqtee3e0', 'ready-input-cache-before-lseqj_iu',
    'ready-input-rejected-ffj100i8',
]:
    for p in (base / folder).rglob('*'):
        if p.is_file():
            bind(p)
for pattern in ['uniform-*.log', 'ready-input*.log', 'synchronized-renderer*.log']:
    for p in base.glob(pattern):
        bind(p)
for name in ['N08-UNIFORM-STORAGE.json', 'N08-UNIFORM-SCALAR-REFINEMENT.json',
             'N08-READY-INPUT-CANDIDATE.json', 'N08-READY-INPUT-CACHE.json']:
    bind(root / 'docs/development/contracts' / name)
for name in ['check-uniform-storage-gpu.mjs', 'check-ready-input-ownership.mjs',
             'check-ready-input-gpu.mjs', 'prepare-ready-input-timeline.mjs']:
    bind(root / 'scripts/engine-product' / name)
profile_dir = base / 'input-capture-page-prepared-caIu4v/capture-3OWyWS'
for name in ['result.json', 'input-renderer-cpu.json', 'renderer-cpu-analysis.json']:
    bind(profile_dir / name)
bind(__file__)

out = pathlib.Path(tempfile.mkdtemp(prefix='synchronized-cost-experiments-', dir=base))
report = dict(identity='n08-synchronized-cost-experiments/1',
    status='REJECTED_CANDIDATES_RESTORED_INPUT_BUDGET_UNRESOLVED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    previous=str(previous), ownerObservation=str(owner), decisions=[str(p) for p in decisions],
    windows=windows, gates=gates,
    findings=[
        'Uniform storage reduced realGPU256-update allocation from512rows/512arrays to2rows/2arrays with equal pixels/submissions, but both ordinary latency windows remained worse than baseline; rejected.',
        'Scalar refinement also verified nested GL-hook and invalid scalar admission;19actualGPU checks and22validation-ledger checks passed, without end-to-end performance benefit.',
        'Ready-only input replacement was exercised13times in first20ordinary inputs; no inflight GPU cancellation, but P95 remained137.834ms; rejected.',
        'Retaining copied numeric caches on deliberate ready replacement preserved672matrix and1600frustum entries in the forced GPU barrier; generic retirement cleared both, complete PNG/device/close checks passed. Ordinary P95 remained147.1198ms; rejected.',
        'Five ownership cases cover no GPU-pending cancellation, once-only replacement/no starvation, owner/scope/resources, retirement failure, and atomic frame/revision notifications. These validate frozen candidates, not restored production or latency qualification.',
        'Adapter namespace/anchor failures and READY_REPLACEMENT_NOT_EXERCISED failure remain in gates/logs; forced barrier is declared test-only and ordinary event13 counts are separate.',
    ],
    limitations=['No improvement adopted. Production fivefiles restored byte-for-byte to accepted synchronized baseline.',
                 'Input100msbudget FAIL; noN08-02acceptance advanced. Measurements include all observation time and are not physical scanout.',
                 'Audio listening remains deferred by owner; administrator heap terminal has not been supplied.'],
    hashes=hashes)
result = out / 'result.json'
result.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('synchronized-cost-experiments-' in p for p in task['evidence']), 'Already recorded'
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('保留用户确认无闪烁的正常合成。完成当前渲染器CPU采样、uniform存储/标量两版及仅draw-ready输入替换/保留数值缓存两版实测；实际GPU一致性与生命周期检查通过，但四个120输入窗口P95分别137.2805/155.8928/137.834/147.1198ms，均未改善130.8992ms基线，全部冻结并撤回。前20输入实际触发13次ready替换；保留缓存受控实验与普通性能证据分别记录。适配器失败和未触发替换的失败均保留，验收未推进。')
task['implementation']['remaining'][0] = '继续分解普通输入到绘制和合成的等待，优化实际高成本链路。正常合成基线P95=130.8992ms、100ms预算FAIL；uniform分配复用、ready候选替换及其缓存保留均无端到端收益，生产源码已回到确认无闪烁基线，不将实验功能PASS作性能通过。不得扣除观测耗时，完整帧、跨档位/DPI资格和既有设备暂缓继续保留。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(result), boundFiles=len(hashes), gates=len(gates), windows=len(windows))))
