"""Retain the rejected bound prototype and bind the measured exact-hit change."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
key = lambda p: str(pathlib.Path(p).resolve()).lower()
hashes = {}
before_path = 'artifacts/engine-product/N08/frustum-version-hit-before-82pztvqo/result.json'
before = read(before_path)
assert sha(before['snapshot']) == before['sha256']
archived = {(key(before['source']), before['sha256']): before['snapshot']}
for source, snapshot in [
    ('studio/electron/renderer/skin-output-numeric-kernel.ts', 'skin-bounds-local-rejected.ts'),
    ('scripts/engine-product/check-skin-bounds-local.mjs', 'check-skin-bounds-local-candidate.mjs'),
]:
    p = root / 'artifacts/engine-product/N08' / snapshot
    archived[(key(source), sha(p))] = p


def include(p):
    hashes[str(p)] = sha(p)


def bind(mapping):
    for p, h in mapping.items():
        target = p if sha(p) == h else archived.get((key(p), h))
        assert target and sha(target) == h, p
        include(target)


previous = 'artifacts/engine-product/N08/runtime-control-ack-progress-20_j8i7_/result.json'
bind(read(previous)['hashes'])
include(previous)
include(before_path)
for p in archived.values():
    include(p)
gates = [
    ('R15/full-numeric-scalar-readback/run-kEqE81', 1),
    ('R15/skin-output-numeric-kernel/run-g7Cqt8', 1),
    ('R15/readback-scratch/run-G8ke8n', 1),
    ('N08/skin-bounds-local/run-VFkFun', 3),
    ('N08/control-renderer-cpu/run-9ElTJp', 1),
    ('R18/projected-frustum/run-iDU2YU', 3),
    ('N08/frustum-version-hit/run-jfa83b', 2),
    ('N08/runtime-control-window/run-RajwKn', 1),
]
for suffix, count in gates:
    path = root / ('artifacts/engine-functional/' + suffix + '/result.json')
    g = read(path)
    assert g['status'] == 'PASS' and len(g['cases']) == count
    assert all(c['status'] == 'PASS' for c in g['cases'])
    assert g['failures'] == g['skips'] == g['changedInputs'] == []
    bind(g['hashes'])
    bind(g['artifactHashes'])
    include(path)
prototype = read('artifacts/engine-functional/N08/skin-bounds-local/run-VFkFun/result.json')['cases']
assert prototype[0]['details']['comparisons'] == 3264 and prototype[0]['details']['rejections'] == 1584
timing = prototype[1]['details']
assert timing['currentMilliseconds']['p50'] > timing['originalMilliseconds']['p50']
bounds_before_path = 'artifacts/engine-product/N08/skin-bounds-local-before-n88sa3je/result.json'
bounds_before = read(bounds_before_path)
assert sha(bounds_before['source']) == bounds_before['sha256'] == sha(bounds_before['snapshot'])
include(bounds_before_path)
include(bounds_before['snapshot'])
include(bounds_before['source'])
work = read('artifacts/engine-functional/N08/frustum-version-hit/run-jfa83b/result.json')['cases']
assert work[0]['details']['currentMs']['p50'] < work[0]['details']['originalMs']['p50']
assert [r['lookups'] for r in work[1]['details']['results']] == [245760, 0]
profile_capture = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-MxxK0d/capture-0fXBTc'
profile_path = profile_capture / 'renderer-cpu-analysis.json'
profile = read(profile_path)
assert profile['status'] == 'ATTRIBUTED_NOT_QUALIFIED' and profile['samples'] == 10955
bind(profile['bindings'])
include(profile_path)
capture = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-0WthAn/capture-UeXCGS'
for name in ['early-candidate-analysis.json', 'controller-gpu-analysis.json']:
    analysis = read(capture / name)
    bind(analysis['bindings'])
    include(capture / name)
assert analysis['status'] == 'MEASURED_NOT_QUALIFIED' and analysis['measured'] == 158 and len(analysis['pending']) == 1
assert analysis['pending'][0]['status'] == 'PENDING' and analysis['measuredWithoutCompletedFence'] == []
assert analysis['queries']['created'] == analysis['queries']['deleted'] == 159 and analysis['queries']['live'] == 0
assert analysis['leftCensoredCpuPicture'] is None and analysis['completedPictureCpuMs']['count'] == 635
assert len(analysis['negativeControls']) == 10
raw = read(capture / 'result.json')
assert raw['warmup'] == dict(tick=613, drained=True) and raw['beforeFinalPause'] == dict(tick=1530, status='running')
for folder, count in [(capture, 1532), (profile_capture, 1543)]:
    value = read(folder / 'result.json')
    assert value['status'] == 'PASS' and value['beforeFinalPause']['status'] == 'running'
    assert value['profileRuntime']['status'] == 'paused' and not value['profileRuntime'].get('hostScheduleOverload')
    assert value['retirement'] == dict(checked=13, alive=[]) and value['exit'] == dict(code=0, signal=None)
    assert value['audioClosed']['liveCursors'] == 0 and value['audioClosed']['starts'] == value['audioClosed']['stops']
    ledger = read(folder / 'ledger.json')['report']
    assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
    assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
    assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == count
for prefix in ['skin-bounds-local-', 'control-renderer-', 'frustum-version-hit-']:
    for p in (root / 'artifacts/engine-product/N08').glob(prefix + '*.log'):
        include(p)
for name in ['control-renderer-lint', 'frustum-version-hit-typecheck', 'frustum-version-hit-lint']:
    assert not (root / ('artifacts/engine-product/N08/' + name + '.log')).read_text(encoding='utf8').strip()
for name in ['SKIN-BOUNDS-LOCAL', 'CONTROL-RENDERER-CPU', 'FRUSTUM-VERSION-HIT']:
    include('docs/development/contracts/N08-' + name + '.json')
include('scripts/engine-product/check-skin-bounds-local.mjs')
include(__file__)
record = dict(identity='n08-frustum-version-hit-progress/1', status='VALIDATED_FRUSTUM_HIT_LOOKUPS_REMOVED', qualification='NOT_RUN',
              previous=previous, before=before_path, gates=gates,
              rejectedPrototype=dict(status='REJECTED_PERFORMANCE_REGRESSION', integrated=False, sourceRestoredHash=bounds_before['sha256'],
                                     timing={k: v for k, v in timing.items() if k != 'samples'},
                                     reason='Despite original threshold/poison/partial-bound and actual GPU readback assertions passing, isolated kernel median regressed0.7337to0.8123ms. Fewer bound writes alone is not a speedup. Candidate source and original test source retained; production restored byte-for-byte.'),
              currentProfile=dict(path=str(profile_path), samples=profile['samples'], durationMs=profile['recordedDurationMs'], owners=profile['owners'], qualification='NOT_RUN'),
              implementation='Exact cached projected visibility hits now reuse their prior token admission; misses resolve private versions and run the original oracle. No additional retention or byte-budget change.',
              hitWork={k: v for k, v in work[0]['details'].items() if k != 'samples'}, lookupProof=work[1]['details'],
              analysis=str(capture / 'controller-gpu-analysis.json'), metrics={k: v for k, v in analysis.items() if k not in ['bindings', 'pairs']},
              controls=raw['controlActions'], warmup=raw['warmup'], beforeFinalPause=raw['beforeFinalPause'], measurement=raw['measurement'], retirement=raw['retirement'],
              limitations=['This is a small verified work reduction, not full-frame performance acceptance. Current ordinary accumulated CPU P95=20.3ms still exceeds16.7ms; no material full-window improvement established.',
                           '158GPU queries measured,1pending query remains explicitly unmeasured even though all159query objects retired. GPU batch P95=18.154496ms differs from prior single windows; no GPU speedup or regression causality assigned to the CPU cache change.',
                           'The preceding V8 profile is source-bound to before-frustum source and identifies hotspots by sample weights only; its GPU trace and CPU sample interval are different windows.',
                           'Both ordinary windows retained complete ledgers and normal13process retirement; screenshots inspected. Listening, heap privilege/device deferrals, old overloads and all numeric failures remain.'],
              next='Address recurring GPU palette texture storage definition in WebGlSkinner: fixed-bone-count resident textures currently call texImage2D on each changed palette in both batch and direct paths. Freeze storage/failure/state-restoration contract, preserve full numeric/GPU oracles, measure actual current ordinary work before claiming frame improvement.', hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('frustum-version-hit-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='frustum-version-hit-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('撤回边界局部累积候选：虽原数值/GPU断言通过，3MiB独立内核中位数从0.7337升至0.8123ms，生产源码按哈希恢复。当前普通窗口10955样本继续定位视锥命中路径；调整为精确缓存行命中复用既有版本准入，1024对象双视图60帧版本查表从245760次降至0，容量1356288B不变，独立命中中位数0.273294→0.212325ms，原3项与新增2项检查通过。新普通窗口613Tick预热后15秒保持运行，无欠账，1532提交零遗漏、13进程正常退出；158GPU项测量/1项未完成，159查询释放。635完成画面累计CPU P95=20.3ms，未宣称整帧改善或资格通过。')
task['implementation']['remaining'][0] = '视锥精确命中重复查表已减少，边界局部累积候选因实测变慢撤回；完整画面累计CPU P95仍20.3ms。下一步处理WebGlSkinner在固定骨骼数量纹理上反复texImage2D重定义存储的工作，冻结冷分配/更新失败/GL状态恢复边界，并保留全数值与真实GPU对照。旧完整workspace.execute/read_state观察成本、全部60Hz/16.7ms/100ms预算及所有负载/DPI/三次重复、真实呈现、输入与持续档案仍待完成。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes)), ensure_ascii=True))
