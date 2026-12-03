"""Bind current production row reuse, actual GPU/lifecycle and ordinary windows."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
hashes = {}


def bind(path, expected=None):
    path = str(path)
    actual = sha(path)
    assert expected is None or actual == expected, path
    hashes[path] = actual


gates = []
for path, count in [
    ('artifacts/engine-functional/N08/instance-row-reuse/run-RTOnCe/result.json', 1),
    ('artifacts/engine-functional/R15/studio-instancing-gpu/run-fdPBRj/result.json', 1),
    ('artifacts/engine-functional/N08/gpu-morph-production-window/run-n5XeFJ/result.json', 2),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-e2kyHt/result.json', 1),
    ('artifacts/engine-functional/N08/studio-engine-profile-window/run-iAJzF4/result.json', 1),
]:
    gate = read(path)
    assert gate['status'] == 'PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    assert len(gate['cases']) == count and all(c['status'] == 'PASS' for c in gate['cases'])
    for p, h in {**gate['hashes'], **gate['artifactHashes']}.items():
        bind(p, h)
    bind(path)
    gates.append(dict(path=path, scope=gate['scope'], cases=gate['cases']))

gpu = gates[0]['cases'][0]['details']
assert gpu['original']['steps'] == gpu['candidate']['steps'] and len(gpu['candidate']['steps']) == 25
assert gpu['candidate']['ownedAfterClose'] == gpu['original']['ownedAfterClose'] == 0
original_gpu = gates[1]['cases'][0]['details']
assert len(original_gpu['branches']) == 14 and len(original_gpu['allocationFailures']) == 2
window = gates[2]['cases'][0]['details']
assert window['actualPngEqual'] and window['pointerEqual'] and window['devicePngEqual'] and window['ownedAfterClose'] == 0
assert window['asyncProbe']['unchangedComposedFrames'] == 2 and not window['asyncProbe']['errors']

prepared_paths = [
    'artifacts/engine-product/N08/studio-engine-profile-prepared-9crRdc/prepared.json',
    'artifacts/engine-product/N08/input-composed-marker-prepared-zpGXPk/prepared.json',
    'artifacts/engine-product/N08/input-capture-page-prepared-vy0ag7/prepared.json',
]
for path in prepared_paths:
    prepared = read(path)
    for field in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        for p, h in prepared.get(field, {}).items():
            bind(p, h)
    bind(path)
assert prepared['profile']['objects'] == 1198

input_path = 'artifacts/engine-product/N08/input-capture-page-prepared-vy0ag7/capture-tsIvCQ/result.json'
analysis_path = str(pathlib.Path(input_path).parent / 'input-latency-analysis.json')
raw = read(input_path)
analysis = read(analysis_path)
assert analysis['status'] == 'COLLECTION_VALIDATED' and analysis['budget'] == 'FAIL'
assert analysis['upperBoundMs']['samples'] == 120 and analysis['upperBoundMs']['p95'] > 100
assert len(analysis['negativeControls']) == 5 and raw['retirement'] == dict(checked=13, alive=[])
for p, h in analysis['hashes'].items():
    bind(p, h)
bind(analysis_path)

sustained_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-9crRdc/capture-mvluCC/result.json'
sustained = read(sustained_path)
assert sustained['status'] == 'PASS' and len(sustained['draws']['frames']) == 4200
assert len(sustained['negativeControls']) == 12 and sustained['retirement'] == dict(checked=13, alive=[])
assert sustained['exit'] == dict(code=0, signal=None) and sustained['pause']['tick'] == sustained['pause']['afterHold']['tick'] == 5401
ledger_path = str(pathlib.Path(sustained_path).parent / 'ledger.json')
ledger = read(ledger_path)['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == 5401
bind(sustained_path)
bind(ledger_path)
bind(pathlib.Path(sustained_path).parent / 'workbench.png')

checks_path = 'artifacts/engine-product/N08/instance-row-reuse-checks.json'
checks = read(checks_path)
assert checks == [dict(check='tsc', exit=0), dict(check='oxlint', exit=0)]
bind(checks_path)
for path in (root / 'artifacts/engine-product/N08').glob('instance-row-reuse-*.log'):
    if path.name != 'instance-row-reuse-progress.log':
        bind(path)
superseded = 'artifacts/engine-product/N08/instance-row-reuse-progress-ezplkdwl/result.json'
bind(superseded)
bind('artifacts/engine-product/N08/instance-row-reuse-progress-ezplkdwl/recorder.before-log-exclusion.py')
bind(__file__)
record = dict(
    identity='n08-instance-row-reuse-progress/1', status='PRODUCTION_ROW_REUSE_VERIFIED_INPUT_STILL_OVER_BUDGET', qualification='NOT_RUN',
    previous='artifacts/engine-product/N08/ready-task-presentation-progress-jakjl63e/result.json',
    supersededReport=dict(path=superseded, reason='Recorder hashed its still-open redirected stdout before completion. Exact prior report and recorder retained; exclude that live log. Functional and measured raw evidence unchanged.'),
    contract='docs/development/contracts/N08-INSTANCE-ROW-REUSE.json', gates=gates, checks=checks,
    input={k: v for k, v in analysis.items() if k != 'hashes'},
    sustained=dict(raw=sustained_path, measurement=sustained['measurement'], pause=sustained['pause'], retirement=sustained['retirement']),
    findings=[
        'Same-shape unchanged records retain the owned CPU row/data/IDs and make zero pool driver calls. Original made one binding query and two binds and replaced all CPU copies. Dirty rows retain owned storage and update only existing80-byte record ranges.',
        'Frozen original/current actual WebGL2 exact GPU words and reports agree across25 steps including signed zero, late NaN, invalid IDs, budget, second-upload fault quarantine, allocation/storage faults, inactivity, clear and disposal. Original14branches/2allocation faults and full Game/Scene pixels/input/device ownership pass.',
        'One ordinary120-input run P95=103.2681ms fails the original100ms budget. This is work-reduction evidence, not stable end-to-end latency improvement or acceptance.',
        'Current1198-object mixed window completed4200drawcallbacks/5401nativecommits with60.0000553Hz native throughput; CPU callbackP95=9.3ms and cadenceP95=34ms are not whole GPU/compositor frames.',
        'User reported no whole-window flicker; production RAF-only visible publication, synchronized context and preserved drawing buffer remain unchanged. Static screenshot reviewed for shell/content only, not proof of temporal stability.',
    ],
    next='Keep verified row reuse. Input remains over100ms; obtain bounded current causal evidence before changing another recurring hot path. Preserve rejected ready-task/composition and prior input failures; complete remaining preset/repetition/full-frame/device criteria without relaxing budgets.',
    hashes=hashes,
)
out = pathlib.Path(tempfile.mkdtemp(prefix='instance-row-reuse-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert task['evidence'][-1] == superseded
task['evidence'][-1] = out.relative_to(root).as_posix()
task['implementation']['remaining'][0] = '保留已验证的实例行复用与RAF内呈现；当前输入103.2681ms仍超100ms预算，先以当前有界因果观测选择下一处真实开销，再完成其余预设/重复/完整帧/设备资格。保留全部已拒绝实验及失败，整窗无闪烁用户反馈不扩大为全设备验收。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), hashes=len(hashes), gates=len(gates), inputP95=analysis['upperBoundMs']['p95'], status=record['status'])))
