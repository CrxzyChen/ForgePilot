"""Bind current actor-control reuse and preserve its initial failures and limits."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contracts = ['docs/development/contracts/N08-PRIVATE-ACTOR-CONTROL-REUSE.json', 'docs/development/contracts/N08-PRIVATE-ACTOR-CONTROL-LIFETIME.json']
snapshots = [r for p in contracts for r in read(p)['sources']]
test_path = str(root / 'scripts/engine-product/check-actor-control-reuse.mjs')
archive = str(root / 'artifacts/engine-functional/N08/actor-control-reuse/run-K75G3J/check.before-unused-import-fix.mjs')
snapshots.append(dict(path=test_path, snapshot=archive, sha256=sha(archive)))
hashes = {}
substitutions = []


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


def gate(path, count, statuses):
    r = read(path)
    assert not r['skips'] and not r['changedInputs'] and len(r['cases']) == count
    assert [c['status'] for c in r['cases']] == statuses
    assert len(r['failures']) == statuses.count('FAIL')
    assert r['status'] == ('FAIL' if 'FAIL' in statuses else 'PASS')
    for p, h in {**r['hashes'], **r.get('artifactHashes', {})}.items():
        bind(p, h)
    bind(path)
    return dict(path=path, scope=r['scope'], status=r['status'], cases=r['cases'])


gates = [
    gate('artifacts/engine-functional/N08/actor-control-reuse/run-YwNiDK/result.json', 4, ['FAIL', 'PASS', 'PASS', 'PASS']),
    gate('artifacts/engine-functional/N08/actor-control-reuse/run-K75G3J/result.json', 4, ['PASS']*4),
    gate('artifacts/engine-functional/N08/actor-control-reuse/run-mUYK7b/result.json', 4, ['PASS']*4),
    gate('artifacts/engine-functional/R15/actor-canonical-allocation/run-UEbStt/result.json', 3, ['PASS']*3),
    gate('artifacts/engine-functional/N08/gpu-morph-production-window/run-0lk9lh/result.json', 2, ['PASS']*2),
    gate('artifacts/engine-functional/N08/input-diagnostics-off/run-r3Hzm5/result.json', 1, ['PASS']),
    gate('artifacts/engine-functional/N08/studio-engine-profile-window/run-WO63ba/result.json', 1, ['PASS']),
    gate('artifacts/engine-functional/N08/input-minimal-cpu/run-wlBYuZ/result.json', 1, ['PASS']),
    gate('artifacts/r10-architecture/P68-01/run-sbB4h9/result.json', 4, ['PASS']*4),
    gate('artifacts/r10-architecture/P66-02/run-5anxQ7/result.json', 3, ['PASS', 'FAIL', 'FAIL']),
]
work = gates[2]['cases'][0]['details']
assert work['originalParses'] == 17536 and work['work'] == dict(parsed=2180, reused=15356, entries=128, retainedBytesEstimate=489744)
assert work['actors'] == 4384 and work['snapshots'] == 137 and work['hostClosed']
window = gates[4]['cases'][0]['details']
assert window['actualPngEqual'] and window['pointerEqual'] and window['devicePngEqual'] and window['ownedAfterClose'] == 0
assert window['asyncProbe']['unchangedComposedFrames'] == 2 and not window['asyncProbe']['errors']

old_arch_path = 'artifacts/r10-architecture/P66-02/run-Nui8IH/result.json'
old_arch = read(old_arch_path)
current_arch = read(gates[-1]['path'])
for r in [old_arch, current_arch]:
    assert [c['status'] for c in r['cases']] == ['PASS', 'FAIL', 'FAIL']
    assert '/Voice components require/' in r['cases'][1]['error']
    assert 'Audio components require their explicit supported audio selection.' in r['cases'][1]['error']
    assert '0 !== 1' in r['cases'][2]['error'] and 'immutable-projection-v1' in r['cases'][2]['error']
for p in ['scripts/check-r10-architecture-presentation.ts', 'scripts/check-r10-native-audio-project.ts']:
    assert old_arch['hashes'][p] == current_arch['hashes'][p]
bind(old_arch_path)

prepared_paths = [
    'artifacts/engine-product/N08/studio-engine-profile-prepared-lZZZVH/prepared.json',
    'artifacts/engine-product/N08/input-composed-marker-prepared-U6HGQN/prepared.json',
    'artifacts/engine-product/N08/input-capture-page-prepared-BmE6so/prepared.json',
]
for p in prepared_paths:
    r = read(p)
    assert r['profile']['objects'] == 1198
    for key in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        for path, h in r.get(key, {}).items():
            bind(path, h)
    bind(p)

analyses = []
for folder in ['input-capture-page-prepared-vy0ag7/capture-rP2yqO', 'input-capture-page-prepared-BmE6so/capture-UaG3n4']:
    base = root / 'artifacts/engine-product/N08' / folder
    p = base / 'input-latency-analysis.json'
    r = read(p)
    assert r['status'] == 'COLLECTION_VALIDATED' and r['budget'] == 'FAIL'
    assert r['upperBoundMs']['samples'] == 120 and r['upperBoundMs']['p95'] > 100 and len(r['negativeControls']) == 5
    raw = read(base / 'result.json')
    assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit'] == dict(code=0, signal=None)
    for path, h in r['hashes'].items():
        bind(path, h)
    bind(p)
    analyses.append({k: v for k, v in r.items() if k != 'hashes'})

cpu_path = 'artifacts/engine-product/N08/input-capture-page-prepared-vy0ag7/capture-rP2yqO/renderer-cpu-analysis.json'
cpu = read(cpu_path)
for p, h in cpu['bindings'].items():
    bind(p, h)
bind(cpu_path)
assert cpu['samples'] == 12085

sustained_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-lZZZVH/capture-RtwBZ0/result.json'
sustained = read(sustained_path)
assert sustained['status'] == 'PASS' and len(sustained['draws']['frames']) == 4200
assert sustained['retirement'] == dict(checked=13, alive=[]) and len(sustained['negativeControls']) == 12
assert sustained['exit'] == dict(code=0, signal=None)
assert sustained['pause']['tick'] == sustained['pause']['afterHold']['tick'] == 5636
ledger_path = pathlib.Path(sustained_path).parent / 'ledger.json'
ledger = read(ledger_path)['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == 5636
for p in [sustained_path, ledger_path, pathlib.Path(sustained_path).parent / 'workbench.png']:
    bind(p)
checks_path = 'artifacts/engine-product/N08/actor-control-reuse-checks.json'
checks = read(checks_path)
assert {r['check']: r['exit'] for r in checks} == dict(tsc=0, oxlint=0)
bind(checks_path)
for p in contracts:
    bind(p)
for p in (root / 'artifacts/engine-product/N08').glob('actor-control-reuse-*.log'):
    if p.name != 'actor-control-reuse-progress.log':
        bind(p)
for folder in ['artifacts/engine-functional/N08/actor-control-reuse/run-YwNiDK', 'artifacts/engine-functional/N08/actor-control-reuse/run-K75G3J']:
    for p in (root / folder).iterdir():
        if p.is_file():
            bind(p)
bind(__file__)
record = dict(
    identity='n08-private-actor-control-reuse-progress/1', status='PRODUCTION_CONTROL_REUSE_VERIFIED_INPUT_STILL_OVER_BUDGET', qualification='NOT_RUN',
    previous='artifacts/engine-product/N08/instance-row-reuse-progress-_b8eqkbv/result.json', contracts=contracts,
    gates=gates, work=work, checks=checks, input=analyses[1], diagnosticInput=analyses[0],
    cpu=dict(path=cpu_path, samples=cpu['samples'], durationMs=cpu['recordedDurationMs'], owners=cpu['owners'][:12]),
    sustained=dict(raw=sustained_path, measurement=sustained['measurement'], pause=sustained['pause'], retirement=sustained['retirement']),
    failures=[
        'Initial retained-all-bindings cache reached1096rows/4192296B in137snapshots. Its arbitrary10x reuse expectation failed despite exact output parity. Per-frame pruning now retains128rows/489744B; repaired test derives expected hits from actual identities, preserving fixed capacity and input budgets.',
        'Initial TypeScript sourceHash union error fixed by selecting only1.9 controls after original schema check. Unused test import lint fixed; exact failed sources/check logs retained.',
        'Historical architecture presentation C2 still expects Voice error wording while runtime returns explicit Audio selection error; C3 expects a formerly failing immutable projection test to fail, but it passes. Same original assertions as previousNui8IH; not claimed passed.',
        'Current ordinary120-input P95=108.2226ms FAIL100ms. Earlier pre-control CPU-profile input127.3364ms is instrumented diagnostic only. No stable input improvement or regression causality inferred.',
    ],
    findings=[
        'Current source-bound CPU profile has12085valid samples/17.080899seconds; repeated actor binding parse/canonical work motivated this distinct optimization. CPU sampling weight is not exact time or sole latency cause.',
        'Private frozen bindings use original complete parser on first admission; generic even frozen mutable callers stay uncached and detached. Current-frame cache expires unused bindings on every success/failure, generation and context release clear it. Live distance, Tick, control equality, duplicate parts and capabilities still checked.',
        'Actual136native ticks/137private publications compare4384complete actor outputs to frozen original; parse/control admissions17536to2180 with15356identity hits. Original600frame canonical checks and current Game/Scene PNG/pointer/device/ownership pass.',
        'Current mixed1198object ordinary sustained window has4200callbacks/5636nativecommits,59.9995388Hz native rate,CPUcallbackP959.1ms,cadenceP9533.7ms and13retired processes. Not whole GPU/compositor/physical-input qualification.',
        'RAF-only visible publication, two0/4ms prechecks, synchronized preserved context and user-confirmed no-flicker behavior are unchanged. No installation or publication.',
    ],
    next='Keep verified private control and instance-row reuse. Current108.2226ms input remains over100ms. Prioritize bounded current presentation queue evidence to distinguish main-completion barrier, actual preparation/ready intervals and composition/observer delay before another scheduling change; do not retry rejected ready-task/overlap policies without new causal evidence. Remaining preset/repetition/full-frame/device acceptance still required.',
    sourceSubstitutions=substitutions, hashes=hashes,
)
out = pathlib.Path(tempfile.mkdtemp(prefix='actor-control-reuse-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('普通Studio角色调度复用私有冻结动画绑定的完整解析与规范化控制结果；真实136Tick/137发布的4384份角色输出与冻结原实现一致，解析17536→2180，15356次身份复用。修复首版旧绑定累积，当前帧保留128条/489744字节；首次10倍假设失败、类型/lint修正及原presentation门禁两项失败保留。原600帧语义、Game/Scene、4200回调/5636提交持续窗口通过；当前120次输入P95为108.2226ms仍FAIL，不宣称稳定延迟收益或完整资格。')
task['implementation']['remaining'][0] = '保留角色控制和实例缓冲复用；当前输入108.2226ms仍超100ms，优先以当前有界呈现队列诊断区分主帧完成屏障、准备/就绪间隔和合成观察成本，再选择有因果依据的改动。保留所有失败和无闪烁设置，继续全部预设/重复/完整帧/设备验收。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), hashes=len(hashes), gates=len(gates), inputP95=analyses[1]['upperBoundMs']['p95'], status=record['status'])))
