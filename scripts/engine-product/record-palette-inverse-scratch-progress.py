"""Bind inverse scratch parity, ordinary captures and preserved failures."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract = 'docs/development/contracts/N08-PALETTE-INVERSE-SCRATCH.json'
spec = read(contract)
snapshots = list(spec['sources'])
archive = root / 'artifacts/engine-product/N08/palette-inverse-scratch-before-nzlzdb56'
checker = root / 'scripts/engine-product/check-palette-inverse-scratch.mjs'
for p in archive.glob('check-*.mjs'):
    snapshots.append(dict(path=str(checker), snapshot=str(p), sha256=sha(p)))
hashes, substitutions = {}, []


def bind(path, expected=None):
    path = str(path)
    actual = sha(path)
    if expected is not None and actual != expected:
        row = next((r for r in snapshots if pathlib.Path(r['path']).resolve() == pathlib.Path(path).resolve() and r['sha256'] == expected), None)
        assert row, path
        substitutions.append(dict(source=path, snapshot=row['snapshot'], sha256=expected))
        path = row['snapshot']
        actual = sha(path)
    assert expected is None or actual == expected, path
    hashes[path] = actual


def gate(path, statuses):
    r = read(path)
    assert not r['skips'] and not r['changedInputs']
    assert [c['status'] for c in r['cases']] == statuses
    assert len(r['failures']) == statuses.count('FAIL')
    assert r['status'] == ('FAIL' if 'FAIL' in statuses else 'PASS')
    for p, h in {**r['hashes'], **r.get('artifactHashes', {})}.items():
        bind(p, h)
    bind(path)
    return dict(path=path, status=r['status'], cases=r['cases'])


failed_path = 'artifacts/engine-functional/N08/palette-inverse-scratch-baseline/run-HxiUBh/result.json'
failed = read(failed_path)
assert len(failed['cases']) == 3 and sum(c['status'] == 'FAIL' for c in failed['cases']) == 1
gates = [gate(failed_path, [c['status'] for c in failed['cases']])]
for path, count in [
    ('artifacts/engine-functional/R15/controller-project-admission/run-kuv0IQ/result.json', 6),
    ('artifacts/engine-functional/N08/palette-inverse-scratch-baseline/run-B5Emxr/result.json', 3),
    ('artifacts/engine-functional/N08/palette-inverse-scratch/run-xMjT3E/result.json', 3),
    ('artifacts/engine-functional/R15/controller-project-admission/run-hdmoEm/result.json', 6),
    ('artifacts/engine-functional/R15/controller-palette/run-J71TlA/result.json', 3),
    ('artifacts/engine-functional/N08/palette-admission/run-JArMZ2/result.json', 5),
    ('artifacts/engine-functional/N08/gpu-morph-production-window/run-JX2g9F/result.json', 2),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-BpyISI/result.json', 1),
    ('artifacts/engine-functional/N08/studio-engine-profile-window/run-Z8V7Nr/result.json', 1),
    ('artifacts/r10-architecture/P68-01/run-oOpVxs/result.json', 4),
]:
    gates.append(gate(path, ['PASS'] * count))
gates.append(gate('artifacts/r10-architecture/P65-03/run-YWqkPd/result.json', ['FAIL', 'PASS', 'PASS']))
assert 'sceneSource' in gates[-1]['cases'][0]['error']
work = gates[3]['cases'][0]['details']
assert work['comparisons'] == 1280 and work['temporaryInverseArraysPerFrame'] == [512, 0]
assert work['scratchPerFrame'] == [0, 1]
assert gates[3]['cases'][1]['details'] == dict(matrices=5200, failures=60, exactSignedZero=True)
window = gates[7]['cases'][0]['details']
assert window['actualPngEqual'] and window['pointerEqual'] and window['devicePngEqual'] and window['ownedAfterClose'] == 0
assert window['asyncProbe']['unchangedComposedFrames'] == 2 and not window['asyncProbe']['errors']

for folder in ['studio-engine-profile-prepared-2Qo7BB', 'input-composed-marker-prepared-ig38tb', 'input-capture-page-prepared-68fERI']:
    p = root / 'artifacts/engine-product/N08' / folder / 'prepared.json'
    r = read(p)
    assert r['profile']['objects'] == 1198
    for key in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        for path, h in r.get(key, {}).items():
            bind(path, h)
    bind(p)

input_base = root / 'artifacts/engine-product/N08/input-capture-page-prepared-68fERI/capture-hMjFkJ'
analysis = read(input_base / 'input-latency-analysis.json')
assert analysis['status'] == 'COLLECTION_VALIDATED' and analysis['budget'] == 'FAIL'
assert analysis['upperBoundMs']['samples'] == 120 and analysis['upperBoundMs']['p95'] > 100
assert len(analysis['negativeControls']) == 5
raw = read(input_base / 'result.json')
assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
for p, h in analysis['hashes'].items():
    bind(p, h)
bind(input_base / 'input-latency-analysis.json')
sustained_base = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-2Qo7BB/capture-tDLmGA'
sustained = read(sustained_base / 'result.json')
assert sustained['status'] == 'PASS' and len(sustained['draws']['frames']) == 4200
assert sustained['retirement'] == dict(checked=13, alive=[]) and len(sustained['negativeControls']) == 12
assert sustained['exit'] == dict(code=0, signal=None)
assert sustained['pause']['tick'] == sustained['pause']['afterHold']['tick'] == 5631
ledger = read(sustained_base / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == 5631
for name in ['result.json', 'ledger.json', 'workbench.png']:
    bind(sustained_base / name)
checks_path = 'artifacts/engine-product/N08/palette-inverse-scratch-checks.json'
checks = read(checks_path)
assert checks == dict(lint=0, types=0)
bind(checks_path)
architecture_path = 'artifacts/engine-product/N08/palette-inverse-scratch-architecture-checks.json'
assert read(architecture_path) == dict(guard=0, compiler=1)
bind(architecture_path)
for p in archive.iterdir():
    if p.is_file():
        bind(p)
for p in (root / 'artifacts/engine-product/N08').glob('palette-inverse-scratch-*.log'):
    if p.name != 'palette-inverse-scratch-progress.log':
        bind(p)
for p in [contract, checker, __file__, 'scripts/engine-product/check-palette-inverse-original.mjs']:
    bind(p)
record = dict(
    identity='n08-palette-inverse-scratch-progress/1', status='PRODUCTION_ALLOCATION_REUSE_VERIFIED_INPUT_STILL_OVER_BUDGET', qualification='NOT_RUN',
    previous=spec['baseline'], contract=contract, gates=gates, work=work, checks=checks,
    input={k: v for k, v in analysis.items() if k != 'hashes'},
    sustained=dict(raw=str(sustained_base / 'result.json'), measurement=sustained['measurement'], pause=sustained['pause'], retirement=sustained['retirement']),
    failures=[
        'Stale prerequisite rejected changed Player source; refreshed unchanged six-case original gate. Original esbuild Go filter rejected Unicode flag; corrected only filter flag. Both failed setup sources/logs retained.',
        'First frozen-original baseline failed: clearing one lane of a rotated matrix did not make it singular. Corrected fixture clears its complete first linear column, preserving original rejection assertions and failed three-case report.',
        'Compiler architecture C1 fails because current scene compilation includes sceneSource missing in expected fixture; C2/C3 pass. Original assertions preserved; compiler gate is not claimed passed.',
        'Ordinary 120-input P95=102.1239ms exceeds unchanged100ms budget. No causal latency improvement inferred from neighboring runs.',
    ],
    findings=[
        'One private128byte inverse scratch per palette preparation replaces512 discarded inverse arrays at32actors/16bones; no persistent cache. All numeric operations, input copies, error paths and full frame detachment remain.',
        'Ten actual native pose samples compare1280 full palette outputs;5200 matrix cases include60 exact failures and signedzero/overflow/threshold checks. Original palette/admission, actual Game/Scene and lifecycle checks pass.',
        'Sustained ordinary mixed window:4200 callbacks,5631 nativecommits,59.999496Hz,simulationP953.7325ms,CPUcallbackP959.9ms,cadenceP9534.9ms. Pause holds and13 owned processes retire. These are not full compositor/physical-input qualification.',
        'User confirmed no whole-Studio flicker. Preserve synchronized/preserved context, RAF-only visible publication and two0/4ms preparation checks.',
    ],
    next='Input remains over100ms. Keep verified bounded reuse; investigate remaining measured main-thread controller/presentation admission costs with exact ownership and unchanged validation. Do not repeat rejected candidate replacement/ready-task/overlap scheduling policies without new causal evidence. Full preset/repetition/device acceptance remains pending.',
    sourceSubstitutions=substitutions, hashes=hashes,
)
out = pathlib.Path(tempfile.mkdtemp(prefix='palette-inverse-scratch-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('普通生产调色板准备复用单个128字节求逆暂存，32角色/16骨骼的512个一次性求逆数组降为0；10个真实姿态样本1280份完整调色板、5200矩阵及原始错误/生命周期对照通过。原palette/admission、Game/Scene与4200回调/5631提交持续窗口通过；120次普通输入P95为102.1239ms仍FAIL100ms。保留初始奇异矩阵测试夹具失败与编译器sceneSource断言失败；用户确认整窗无闪烁，呈现设置不变，不宣称完整资格。')
task['implementation']['remaining'][0] = '保留已验证的有界求逆/角色控制/实例缓冲复用与无闪烁设置；当前输入102.1239ms仍超100ms，继续依据实测检查主线程控制器/呈现准入成本，保持完整校验和所有失败记录，不重复已否决调度策略。全部预设/重复/完整帧/设备资格仍待完成。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), hashes=len(hashes), gates=len(gates), inputP95=analysis['upperBoundMs']['p95'], status=record['status'])))
