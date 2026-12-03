"""Bind current cache behavior and ordinary measurement, preserving earlier sources."""
import hashlib
import json
import pathlib
import sys
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
key = lambda p: str(pathlib.Path(p).resolve()).lower()
hashes, archived = {}, {}


def include(p):
    hashes[str(p)] = sha(p)


before_path = 'artifacts/engine-product/N08/numeric-lane-identity-before-ei1hpkzt/result.json'
include(before_path)
for row in read(before_path)['sources']:
    assert sha(row['snapshot']) == row['sha256']
    archived[key(row['source']), row['sha256']] = row['snapshot']
    include(row['snapshot'])


def bind(mapping):
    for p, h in mapping.items():
        target = p if sha(p) == h else archived.get((key(p), h))
        assert target and sha(target) == h, p
        include(target)


def gate(path, count, expected='PASS'):
    g = read(path)
    assert g['status'] == expected and len(g['cases']) == count
    assert g['skips'] == g['changedInputs'] == []
    assert len(g['failures']) == sum(c['status'] == 'FAIL' for c in g['cases'])
    assert all(c['status'] == expected for c in g['cases'])
    bind(g['hashes'])
    bind(g.get('artifactHashes', {}))
    include(path)
    return g


previous = 'artifacts/engine-product/N08/clock-sharing-presets-5h5pmacc/result.json'
bind(read(previous)['hashes'])
include(previous)
profile_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-ubBBVw/capture-0KUbdN/renderer-cpu-analysis.json'
analysis = read(profile_path)
assert analysis['status'] == 'ATTRIBUTED_NOT_QUALIFIED' and analysis['samples'] == 10823
bind(analysis['bindings'])
include(profile_path)
profile_gate = gate(analysis['receipt'], 1)
profile_raw = read(pathlib.Path(profile_path).parent / 'result.json')
assert profile_raw['profileWarmup']['tick'] >= 600 and profile_raw['profileWarmup']['status'] == 'running'
assert profile_raw['profileRuntime']['status'] == 'running' and profile_raw['retirement'] == dict(checked=13, alive=[])
assert profile_raw['exit'] == dict(code=0, signal=None) and profile_raw['draws']['failedDraws'] == 0
checks = [
    ('behavior', 'artifacts/engine-functional/N08/numeric-lane-identity/run-YJUyKp/result.json', 4),
    ('numeric', 'artifacts/engine-functional/R15/studio-numeric-cache/run-asMFif/result.json', 2),
    ('frustum', 'artifacts/engine-functional/R18/projected-frustum/run-hJ2hEA/result.json', 3),
    ('borrow', 'artifacts/engine-functional/N08/private-numeric-matrix-borrow/run-XKKF1B/result.json', 3),
    ('frame', 'artifacts/engine-functional/R18/frame-matrix-borrow/run-mmKWM9/result.json', 3),
]
results = {name: gate(path, count) for name, path, count in checks}
work = results['behavior']['cases'][0]['details']['results']
assert work[0]['comparisons'] == 1105920 and work[1]['comparisons'] == 0
assert work[1]['identityHits'] == 69120 and work[1]['drawables'] == 1152 and work[1]['frames'] == 60
ordinary_path = sys.argv[1]
ordinary = gate(ordinary_path, 1, read(ordinary_path)['status'])
paths = [p for p in ordinary['artifactHashes'] if pathlib.Path(p).name == 'result.json' and pathlib.Path(p).parent.name.startswith('capture-')]
assert len(paths) == 1
raw_path = pathlib.Path(paths[0])
raw = read(raw_path)
ledger = read(raw_path.parent / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
if raw['status'] == 'PASS':
    assert raw['retirement'] == dict(checked=13, alive=[]) and len(raw['negativeControls']) == 12
    assert raw['exit'] == dict(code=0, signal=None)
    assert raw['measurement']['drawCallbacks'] == raw['progress']['frames'] == 4200
    assert raw['measurement']['commitWindow']['intervals'] == 3600 and len(raw['measurement']['segments']) == 6
    assert 0 < raw['numericLaneWork']['identityReused'] <= raw['numericLaneWork']['reused']
    assert raw['numericLaneWork']['entries'] <= 4096 and raw['numericLaneWork']['retainedBytesEstimate'] <= 4*1024*1024
else:
    assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
for name in ['behavior', 'numeric', 'frustum', 'borrow', 'frame', 'typecheck', 'lint', 'window-lint', 'ordinary-prepare', 'ordinary']:
    path = 'artifacts/engine-product/N08/numeric-lane-identity-' + name + '.log'
    include(path)
    if name in ['typecheck', 'lint', 'window-lint']:
        assert not pathlib.Path(path).read_text(encoding='utf8').strip()
for name in ['renderer-cpu', 'renderer-analysis', 'renderer-lint']:
    include('artifacts/engine-product/N08/animation-clock-sharing-' + name + '.log')
include(__file__)
include('docs/development/contracts/N08-NUMERIC-LANE-IDENTITY.json')
record = dict(identity='n08-numeric-lane-identity-progress/1', status='PRIVATE_IMMUTABLE_LANE_IDENTITY_IMPLEMENTED', qualification='NOT_RUN',
              previous=previous, before=before_path,
              implementation='Existing generation/key/kind matrix rows weakly remember receiver-owned frozen lane arrays after successful preparation or exact equality. Same private arrays reuse validation; all other inputs keep exact lane comparison and original errors. No strong DTO retention;64additional estimated bytes per row under4096rows/4MiB. Copy and private-borrow semantics unchanged.',
              rendererBefore=dict(analysis=profile_path, samples=analysis['samples'], durationMs=analysis['recordedDurationMs'], owners=analysis['owners'], warmup=profile_raw['profileWarmup'], measurement=profile_raw['measurement']),
              checks={name:dict(path=path, cases=count) for name,path,count in checks}, typecheck='PASS', lint='PASS', work=work,
              ordinary=dict(gate=ordinary_path, raw=str(raw_path), status=raw['status'], progress=raw.get('progress'), commits=len(ledger['commits']),
                            measurement=raw.get('measurement'), numericLaneWork=raw.get('numericLaneWork'), overload=raw.get('failedRuntime', {}).get('hostScheduleOverload'),
                            error=raw.get('error'), retirement=raw.get('retirement'), exit=raw.get('exit', raw.get('cleanupExit')), ledger='COMPLETE', omitted=0),
              limitations=['Exclusive weighted profiling observations are statistical diagnostics, not exact CPU or unique cause. All original sample timing was retained.',
                           'The15original/new behavior cases and single ordinary window do not qualify all profiles/repetitions, full GPU/OS frames, input, memory or stability. Historical sources are preserved by exact snapshots; previous failures and explicit device/user deferrals remain.'], hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('numeric-lane-identity-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='numeric-lane-identity-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('原生提交完成三个预设单窗口后，预热610Tick采样渲染器10823个样本，保留CPU/GPU/呈现边界。矩阵缓存以弱引用识别已私有冻结的相同数值数组，保留新/可变输入原逐值校验及4096行/4MiB限额。1152对象60帧与原算法等价，重复元素比较1105920→0；新增4项与原11项回归、类型/lint通过。当前普通混合窗口' + raw['status'] + '、' + str(len(ledger['commits'])) + '提交/' + str(raw.get('progress', {}).get('frames')) + '绘制，账本零遗漏；完整性能资格仍待完成。')
task['implementation']['remaining'][0] = '已减少同钟观察与私有不变矩阵的重复元素比较。依据最新普通入口结果继续降低画面准备/发布成本，并完成全部负载/DPI/三次重复、完整GPU/OS帧和输入/持续档案；保持60Hz/16.7ms/100ms预算，不能以工作量下降或单窗口代替性能验收。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), ordinary=raw['status'], commits=len(ledger['commits']), work=raw.get('numericLaneWork')), ensure_ascii=True))
