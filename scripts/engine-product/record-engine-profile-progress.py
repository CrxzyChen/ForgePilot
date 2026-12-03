"""Bind actual full-load failures and diagnostics; do not complete qualification."""
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
hashes = {}
substitutions = []
snapshots = [
    'studio-engine-profile-prepared-qx91KC/prepare-before-scalar-observer.mjs',
    'engine-profile-collector-430xZT/check-before-readiness.mjs',
    'engine-profile-collector-uWrXPV/check-before-cold-wait.mjs',
    'engine-profile-collector-oOXa5b/check-before-scalar-observer.mjs',
    'engine-profile-collector-ydKBds/check-before-failure-state.mjs',
]
snapshots = [ROOT / 'artifacts/engine-product/N08' / p for p in snapshots]


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def bind(path, expected=None):
    p = (ROOT / path).resolve()
    if expected is not None and sha(p) != expected:
        candidates = [s for s in snapshots if sha(s) == expected]
        assert len(candidates) == 1, str(p)
        substitutions.append(dict(original=str(p), snapshot=str(candidates[0]), sha256=expected))
        p = candidates[0]
    value = sha(p)
    assert expected is None or value == expected, str(p)
    hashes[str(p)] = value
    return p


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


def gate(path, status):
    r = read(path)
    assert r['status'] == status and r['skips'] == r['changedInputs'] == []
    assert len(r['cases']) == 1 and r['cases'][0]['status'] == status
    assert len(r['failures']) == (1 if status == 'FAIL' else 0)
    for p, h in {**r['hashes'], **r.get('artifactHashes', {})}.items():
        bind(p, h)
    return r


failed_ids = ['7m9rLg', 'SUyjVp', 'fO1Krj', '2aL0PT', 'fTP9TR']
failed = []
for identity in failed_ids:
    path = f'artifacts/engine-functional/N08/studio-engine-profile-window/run-{identity}/result.json'
    r = gate(path, 'FAIL')
    failed.append(dict(path=path, error=r['cases'][0]['error']))

original = 'artifacts/engine-product/N08/studio-engine-profile-prepared-qx91KC'
current = 'artifacts/engine-product/N08/studio-engine-profile-prepared-MPJh9f'
old_raw = read(original + '/capture-E0ihwO/result.json')
assert old_raw['progress']['frames'] == 153 and old_raw['forcedCleanup']
assert read(original + '/capture-E0ihwO/ledger.json')['report'] is None
first = read(current + '/capture-2PHvRn/result.json')
assert first['progress'] == dict(status='COLLECTING', frames=163, nativeTick=240, runtimeStatus='paused')
assert first['cleanupExit'] == dict(code=0, signal=None)
first_ledger = read(current + '/capture-2PHvRn/ledger.json')['report']
assert first_ledger['status'] == 'COMPLETE' and len(first_ledger['commits']) == 240
overload = read(current + '/capture-gfZvPj/result.json')
assert overload['progress'] == dict(status='COLLECTING', frames=1480, nativeTick=2243, runtimeStatus='paused')
assert overload['failedRuntime']['hostScheduleOverload'] == dict(version='engine-host-schedule/1', initialDebtNs=101191886, tick=2243)
assert overload['cleanupExit'] == dict(code=0, signal=None)
ledger = read(current + '/capture-gfZvPj/ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == 2243
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(overload['partialDraws']['frames']) == 1480 and overload['partialDraws']['failedDraws'] == 0
bind(current + '/capture-gfZvPj/failure.png')

profile_paths = [
    'artifacts/engine-functional/N08/studio-engine-profile-cpu/run-NPG12R/result.json',
    'artifacts/engine-functional/N08/studio-engine-profile-main-cpu/run-q062y5/result.json',
    sys.argv[1],
]
profiles = []
for path in profile_paths:
    r = gate(path, 'PASS')
    d = r['cases'][0]['details']
    assert d['qualification'] == 'NOT_RUN' and d['negativeControls'] == []
    raw = read(d['raw'])
    assert raw['sourcePreserved'] and raw['exit'] == dict(code=0, signal=None)
    assert raw['retirement']['alive'] == [] and raw['retirement']['checked'] > 0
    bind(d['cpu']['path'], d['cpu']['sha256'])
    profiles.append(dict(receipt=path, cpu=d['cpu'], commits=d['commits'], draws=d['draws'],
                         observedOwners=raw['retirement']['checked'], runtimeStatus=d.get('runtimeStatus'),
                         overload=d.get('overload'), qualification='NOT_RUN'))

analyses = []
for directory, name in [
    (original + '/capture-xyrT2j', 'cpu-analysis.json'),
    (current + '/capture-DPciJg', 'main-cpu-analysis.json'),
    (str(Path(profiles[2]['cpu']['path']).parent), 'renderer-cpu-analysis.json'),
]:
    path = str(Path(directory) / name)
    a = read(path)
    assert a['status'] == 'ATTRIBUTED_NOT_QUALIFIED'
    for p, h in a['bindings'].items():
        bind(p, h)
    analyses.append(dict(path=path, samples=a['samples'], durationMs=a['recordedDurationMs'], owners=a['owners'][:10]))

prepared = read(current + '/prepared.json')
assert prepared['profile']['objects'] == 1198 and prepared['profile']['total'] == 4200
assert prepared['profile']['progressObserver'] == 'existing-runtime-store-scalars'
for p, h in {**prepared['sourceHashes'], **prepared['artifactHashes'], **prepared['projectHashes']}.items():
    bind(p, h)
for p in Path(ROOT / 'docs/development/contracts').glob('N08-ENGINE-PROFILE-*.json'):
    bind(p)
bind(__file__)
out = Path(tempfile.mkdtemp(prefix='engine-profile-progress-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
result = dict(identity='n08-engine-profile-progress/1', status='FULL_ENGINE_OBSERVER_CORRECTED_OVERLOAD_BASELINE_CAPTURED',
              qualification='NOT_RUN', profile=prepared['profile'], failedGates=failed, cpuProfiles=profiles,
              analyses=analyses, overload=overload['failedRuntime']['hostScheduleOverload'],
              visualReview=dict(status='INSPECTED', screenshot=current + '/capture-gfZvPj/failure.png',
                                observation='Full mixed grid, animated actors and Combined2242 UI visible in1280x720 game surface. Shell intact and paused status visible. No visual performance qualification.'),
              sourceSnapshots=substitutions, hashes=hashes, limitations=[
                  'Original full-state progress subscription enabled an additional expensive receiver. Fixed only isolated test-build scalar observation; no product-source change or guessed subtraction of observer overhead.',
                  'Both corrected full-window attempts failed at240 and2243 commits. Only the second captured the explicit101191886ns overload debt. Preserve100ms protection and failure; do not attribute first pause solely from tick number.',
                  'Cold resource readiness has initial viewport errors and bounded automatic readiness samples. Waiting for readiness is not a cold-start budget pass. No explicit resource retry or source change.',
                  'CPU profiles are bounded diagnostics with profiler overhead, not4200-window passes or exact function durations. Main idle and renderer sampling alone do not prove a unique overload cause.',
                  'No complete4200 capture,600warm/3600measured qualification, all-presets repetitions,60minute stability, fullGPU/OS presentation or input-to-visible result. Original12 corruption controls exist but were not reached in the failed full-window runs.',
                  'N08-01 numeric memory failure and Windows heap privilege restriction remain; N06 listening remains DEFERRED_BY_USER. No installation or publication.'
              ])
out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = ROOT / 'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(ROOT).as_posix())
task['implementation']['status'] = result['status']
task['implementation']['completed'].append('扩展到当前SDK的完整mixed负载（1198对象、32角色×4部件），保留600热身+3600采样要求。修正测试观察器额外全量订阅，改为既有运行状态发布后的两个标量。两次完整窗口仍在Tick240/2243暂停；后者记录101.19ms宿主欠时、2243完整提交及1480绘制回调，正常退出。保留五次失败、冷资源就绪记录和三份源码映射CPU诊断；采样成功不代表性能验收通过。')
task['implementation']['remaining'][0] = '依据当前普通入口主进程/渲染进程CPU归因定位完整mixed负载的过载积压，保留100ms保护并验证修复；之后完成原4200窗口、全部适用负载/DPI与持续60Hz档案。不得以短诊断或降低负载代替。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status']), ensure_ascii=True))
