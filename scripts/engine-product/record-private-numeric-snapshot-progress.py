"""Bind numeric snapshot ownership, real windows, failures and current CPU evidence."""
import collections
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contracts = ['docs/development/contracts/N08-PRIVATE-NUMERIC-SNAPSHOT.json', 'docs/development/contracts/N08-PRIVATE-NUMERIC-SNAPSHOT-SHAPE.json', 'docs/development/contracts/N08-PRIVATE-NUMERIC-SNAPSHOT-CPU.json']
snapshots = read(contracts[0])['sources'] + [read(contracts[1])['source']]
archive = root / 'artifacts/engine-product/N08/numeric-snapshot-before-_7bc2rp9'
for p in archive.glob('check-*.mjs'):
    snapshots.append(dict(path='scripts/engine-product/check-private-numeric-snapshot.mjs', snapshot=str(p), sha256=sha(p)))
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


def gate(path, statuses, current):
    r = read(path)
    assert not r['skips'] and not r['changedInputs']
    assert [c['status'] for c in r['cases']] == statuses
    assert len(r['failures']) == statuses.count('FAIL')
    assert r['status'] == ('FAIL' if 'FAIL' in statuses else 'PASS')
    for p, h in {**r['hashes'], **r.get('artifactHashes', {})}.items():
        bind(p, h)
    bind(path)
    return dict(path=path, status=r['status'], cases=r['cases'], currentProduction=current)


gates = []
for path, count, current in [
    ('artifacts/engine-functional/N08/private-numeric-snapshot-baseline/run-1AsP8s/result.json', 3, False),
    ('artifacts/engine-functional/N08/private-numeric-snapshot/run-HVfE0q/result.json', 3, False),
    ('artifacts/engine-functional/N08/private-numeric-snapshot/run-XpYeIt/result.json', 3, False),
    ('artifacts/engine-functional/N08/private-numeric-snapshot/run-972s7w/result.json', 4, True),
    ('artifacts/engine-functional/N08/private-numeric-snapshot/run-0zmPxP/result.json', 4, True),
    ('artifacts/engine-functional/N08/numeric-lane-identity/run-ApfTWD/result.json', 4, False),
    ('artifacts/engine-functional/N08/numeric-visit-epoch/run-LQmmEI/result.json', 5, False),
    ('artifacts/engine-functional/N08/private-numeric-matrix-borrow/run-lgGg1A/result.json', 3, False),
    ('artifacts/engine-functional/N08/numeric-lane-identity/run-vyuDM2/result.json', 4, True),
    ('artifacts/engine-functional/N08/numeric-visit-epoch/run-2oefpA/result.json', 5, True),
    ('artifacts/engine-functional/N08/private-numeric-matrix-borrow/run-8zDdhd/result.json', 3, True),
    ('artifacts/engine-functional/N08/gpu-morph-production-window/run-UFujkF/result.json', 2, False),
    ('artifacts/engine-functional/N08/gpu-morph-production-window/run-0YCpbD/result.json', 2, True),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-4JQP1I/result.json', 1, False),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-diUFK9/result.json', 1, True),
    ('artifacts/engine-functional/N08/studio-engine-profile-window/run-Twohg9/result.json', 1, False),
    ('artifacts/engine-functional/N08/studio-engine-profile-window/run-VnaDwm/result.json', 1, True),
    ('artifacts/r10-architecture/P68-01/run-xMyD8T/result.json', 4, False),
    ('artifacts/r10-architecture/P68-01/run-arcVKy/result.json', 4, True),
    ('artifacts/engine-functional/N08/input-minimal-cpu/run-G2g29m/result.json', 1, True),
]:
    gates.append(gate(path, ['PASS'] * count, current))
gates.append(gate('artifacts/engine-functional/N08/private-numeric-snapshot/run-O528va/result.json', ['PASS', 'PASS', 'FAIL', 'PASS'], False))
work = gates[4]['cases'][0]['details']
assert [r['dereferences'] for r in work['results']] == [69120, 0]
assert work['results'][0]['report'] == work['results'][1]['report']
assert work['results'][1]['report']['retainedBytesEstimate'] == 801792
assert len(gates[4]['cases'][2]['details']['modes']) == 7
gpu = gates[12]['cases'][0]['details']
assert gpu['actualPngEqual'] and gpu['pointerEqual'] and gpu['devicePngEqual'] and gpu['ownedAfterClose'] == 0
assert gpu['asyncProbe']['unchangedComposedFrames'] == 2 and not gpu['asyncProbe']['errors']

for folder in ['studio-engine-profile-prepared-AqOSn6', 'input-composed-marker-prepared-w2LWCO', 'input-capture-page-prepared-wX7IDT', 'studio-engine-profile-prepared-DrFH4s', 'input-composed-marker-prepared-7AIPmV', 'input-capture-page-prepared-Of9vRI']:
    p = root / 'artifacts/engine-product/N08' / folder / 'prepared.json'
    r = read(p)
    assert r['profile']['objects'] == 1198
    for key in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        for path, h in r.get(key, {}).items():
            bind(path, h)
    bind(p)

inputs = []
for folder, scope in [('input-capture-page-prepared-wX7IDT/capture-ErXgdl', 'SUPERSEDED_BEFORE_SHAPE_REPAIR'), ('input-capture-page-prepared-Of9vRI/capture-HfpP1W', 'CURRENT_ORDINARY'), ('input-capture-page-prepared-Of9vRI/capture-F6QMVs', 'CURRENT_CPU_DIAGNOSTIC')]:
    base = root / 'artifacts/engine-product/N08' / folder
    r = read(base / 'input-latency-analysis.json')
    assert r['status'] == 'COLLECTION_VALIDATED' and r['budget'] == 'FAIL'
    assert r['upperBoundMs']['samples'] == 120 and r['upperBoundMs']['p95'] > 100 and len(r['negativeControls']) == 5
    raw = read(base / 'result.json')
    assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
    for p, h in r['hashes'].items():
        bind(p, h)
    bind(base / 'input-latency-analysis.json')
    inputs.append(dict(scope=scope, analysis={k: v for k, v in r.items() if k != 'hashes'}))

windows = []
for folder, count, scope in [('studio-engine-profile-prepared-AqOSn6/capture-ECJJqz', 5755, 'SUPERSEDED_BEFORE_SHAPE_REPAIR'), ('studio-engine-profile-prepared-DrFH4s/capture-MWKAr1', 5517, 'CURRENT_ORDINARY')]:
    base = root / 'artifacts/engine-product/N08' / folder
    r = read(base / 'result.json')
    assert r['status'] == 'PASS' and len(r['draws']['frames']) == 4200
    assert r['retirement'] == dict(checked=13, alive=[]) and len(r['negativeControls']) == 12
    assert r['exit'] == dict(code=0, signal=None) and r['pause']['tick'] == r['pause']['afterHold']['tick'] == count
    ledger = read(base / 'ledger.json')['report']
    assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
    assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
    assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == count
    for name in ['result.json', 'ledger.json', 'workbench.png']:
        bind(base / name)
    windows.append(dict(scope=scope, raw=str(base / 'result.json'), measurement=r['measurement'], pause=r['pause'], retirement=r['retirement']))

cpu_path = root / 'artifacts/engine-product/N08/input-capture-page-prepared-Of9vRI/capture-F6QMVs/renderer-cpu-analysis.json'
cpu = read(cpu_path)
assert cpu['samples'] == 10390 and cpu['recordedDurationMs'] == 14550.48
for p, h in cpu['bindings'].items():
    bind(p, h)
bind(cpu_path)
numeric = collections.defaultdict(float)
for n in cpu['nodes']:
    m = n.get('mapped')
    if m and m['source'].endswith('studio-presentation-numeric-cache.ts'):
        numeric[n['frame']['functionName'] + ':' + str(m['line'])] += n['selfUs'] / 1000
checks_path = 'artifacts/engine-product/N08/private-numeric-snapshot-final-checks.json'
checks = read(checks_path)
assert checks == dict(types=0, lint=0, guard=0)
original_checks = 'artifacts/engine-product/N08/private-numeric-snapshot-final-original-checks.json'
assert read(original_checks) == dict(identity=0, visit=0, borrow=0)
for p in contracts + [checks_path, original_checks, __file__]:
    bind(p)
for p in archive.iterdir():
    if p.is_file():
        bind(p)
for p in (root / 'artifacts/engine-product/N08').glob('private-numeric-snapshot-*.log'):
    if p.name != 'private-numeric-snapshot-progress.log':
        bind(p)
record = dict(
    identity='n08-private-numeric-snapshot-progress/1', status='BOUNDED_NUMERIC_SNAPSHOT_REUSE_VERIFIED_INPUT_STILL_OVER_BUDGET', qualification='NOT_RUN',
    previous=read(contracts[0])['baseline'], contracts=contracts, gates=gates, work=work, checks=checks, inputs=inputs, windows=windows,
    cpu=dict(path=str(cpu_path), samples=cpu['samples'], durationMs=cpu['recordedDurationMs'], owners=cpu['owners'][:18], numericFunctionSamplesMs=dict(sorted(numeric.items(), key=lambda p: -p[1]))),
    failures=[
        'First candidate retained numeric arrays carrying extra object properties. Added seven shape controls; run-O528va FAIL3/4 preserved. Final own-key/data-descriptor/prototype proof excludes extra, hidden, symbol, sparse, accessor and custom-prototype/iterator state before strong identity.',
        'Test-only unbound-method and array-delete lint failures preserved with exact checkers/logs. Descriptor-based restoration and Reflect.deleteProperty preserve test semantics; final type/lint/guard pass.',
        'Before shape repair ordinary input104.9127msFAIL, final ordinary115.8475msFAIL, diagnostic109.3053msFAIL. No latency speedup or regression causality inferred; no best-run substitution.',
    ],
    findings=[
        'Existing private matrix cache now reuses proven plain immutable numeric arrays as its already charged snapshot.1152fixture-derived matrices repeated60frames preserve all output/report values;69120WeakRef dereferences become0.4096rows/4MiB and801792B fixture charge remain unchanged. Generic and private nonnumeric/extra-state arrays retain original copies/weak identity.',
        'Final original numeric identity/visit/borrow and Game/Scene PNG/pointer/device/retirement checks pass. Final sustained4200callbacks/5517commits has59.9996985Hz native rate,CPUcallbackP9510.3ms,cadenceP9533.6ms,stablepause and13retired processes. These do not establish16.7ms full-frame or100ms input qualification.',
        'Current bounded CPU sample has10390valid samples/14.55048s. Numeric cache samples:visibleProjected479.545ms,resolve275.744ms; new cold structural helper has no attributed sample. These weighted samples identify inspection targets, not exact duration or input-tail causality.',
        'User-confirmed no-flicker settings, RAF-only publication,two0/4mschecks,synchronizedpreserved context,1198objects32actors and original budgets unchanged. No installation/publication.',
    ],
    next='Keep validated bounded reuse but do not infer input gains from local counts. Current115.8475ms ordinary input remains over100ms. Use current source-bound CPU and existing per-input queue evidence to inspect the complete repeated frustum/publication work and late-input presentation interval; freeze a distinct cause before further CPU or scheduling edits. Do not repeat rejected primitive visibility-plan/candidate-replacement/ready-task/overlap policies without new evidence. Full preset/repetition/device acceptance remains pending.',
    sourceSubstitutions=substitutions, hashes=hashes,
)
out = pathlib.Path(tempfile.mkdtemp(prefix='private-numeric-snapshot-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('普通矩阵缓存直接复用已归属且无额外属性的稠密数字数组作为已计费快照；1152个夹具矩阵重复60帧保持完整输出/计数/801792字节计费一致，69120次弱引用解引用降至0。保留首版额外属性保留缺陷与3/4失败，补齐7类结构边界及原身份/visit/借用检查；最终Game/Scene和4200回调/5517提交、暂停/13进程退出通过。普通输入115.8475ms仍FAIL；当前10390样本CPU归因指向视锥复用和矩阵查询，不将工作量收益或诊断输入当作资格。')
task['implementation']['remaining'][0] = '当前普通输入115.8475ms仍超100ms；保留无闪烁与有界复用，依据最新CPU及逐输入队列证据检查完整视锥/发布重复工作和晚输入呈现间隔，先固定新原因再修改，不重复已否决策略。保留所有失败；完整预设/重复/完整帧/设备资格仍待完成。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), hashes=len(hashes), gates=len(gates), currentInputP95=inputs[1]['analysis']['upperBoundMs']['p95'], status=record['status'])))
