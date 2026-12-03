"""Preserve the rejected collection shortcut, paired inputs and exact restoration."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contracts = ['docs/development/contracts/N08-PRIVATE-RENDER-COLLECTION-OWNER.json', 'docs/development/contracts/N08-PRIVATE-RENDER-COLLECTION-PAIR.json']
spec, pair = map(read, contracts)
restore_path = 'artifacts/engine-product/N08/private-collection-owner-restoration.json'
restoration = read(restore_path)
assert restoration['status'] == 'RESTORED_EXACT_BEFORE_PRODUCTION'
archive = root / 'artifacts/engine-product/N08/private-collection-before-dpzkbjns'
snapshots = list(spec['sources'])
for r in restoration['files']:
    assert sha(r['path']) == sha(r['snapshot']) == r['restoredSha256']
    snapshots.append(dict(path=r['path'], snapshot=r['candidate'], sha256=r['candidateSha256']))
early = archive / 'publication-before-descriptor-binding-fix.ts'
snapshots.append(dict(path='studio/workspace/native-runtime-publication.ts', snapshot=str(early), sha256=sha(early)))
for p in archive.glob('check-*.mjs'):
    snapshots.append(dict(path='scripts/engine-product/check-private-collection-owner.mjs', snapshot=str(p), sha256=sha(p)))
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


def gate(path, statuses, scope):
    r = read(path)
    assert not r['skips'] and not r['changedInputs']
    assert [c['status'] for c in r['cases']] == statuses
    assert len(r['failures']) == statuses.count('FAIL')
    assert r['status'] == ('FAIL' if 'FAIL' in statuses else 'PASS')
    for p, h in {**r['hashes'], **r.get('artifactHashes', {})}.items():
        bind(p, h)
    bind(path)
    return dict(path=path, status=r['status'], cases=r['cases'], scope=scope)


gates = []
for path, count, scope in [
    ('artifacts/engine-functional/N08/private-collection-owner-baseline/run-gie2dL/result.json', 5, 'FROZEN_BEFORE'),
    ('artifacts/engine-functional/N08/private-collection-owner/run-S6AAbh/result.json', 5, 'REJECTED_CANDIDATE_BEFORE_MECHANICAL_LINT_FIX'),
    ('artifacts/engine-functional/N08/private-collection-owner/run-H7EnbY/result.json', 5, 'REJECTED_CANDIDATE'),
    ('artifacts/engine-functional/N08/private-patch-owner/run-q33DJv/result.json', 4, 'REJECTED_CANDIDATE_ORIGINAL_ASSERTIONS'),
    ('artifacts/engine-functional/N08/production-publication-lifecycle/run-d9RAbk/result.json', 6, 'REJECTED_CANDIDATE_ORIGINAL_LIFECYCLE'),
    ('artifacts/r10-architecture/P68-01/run-0inHhz/result.json', 4, 'REJECTED_CANDIDATE'),
    ('artifacts/engine-functional/N08/gpu-morph-production-window/run-0PpoOv/result.json', 2, 'REJECTED_CANDIDATE'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-zsYpyl/result.json', 1, 'REJECTED_CANDIDATE_FIRST'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-Bssp6s/result.json', 1, 'FROZEN_CONTROL_MATCHES_RESTORED_PRODUCTION'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-xbtNV2/result.json', 1, 'REJECTED_CANDIDATE_REPEAT'),
    ('artifacts/engine-functional/N08/private-collection-owner-restored/run-IiaNct/result.json', 5, 'CURRENT_RESTORED_PRODUCTION'),
    ('artifacts/r10-architecture/P68-01/run-3tCLBF/result.json', 4, 'CURRENT_RESTORED_PRODUCTION'),
    ('artifacts/engine-functional/N08/gpu-morph-production-window/run-0YCpbD/result.json', 2, 'REUSED_EXACT_RESTORED_SOURCE'),
    ('artifacts/engine-functional/N08/studio-engine-profile-window/run-VnaDwm/result.json', 1, 'REUSED_EXACT_RESTORED_SOURCE'),
]:
    gates.append(gate(path, ['PASS'] * count, scope))
gates.append(gate('artifacts/r10-architecture/P66-02/run-oGuaie/result.json', ['PASS', 'FAIL', 'FAIL'], 'PRESERVED_EXISTING_ASSERTION_FAILURES'))
work = gates[2]['cases'][0]['details']
assert work['ticks'] == 136 and work['snapshots'] == 137 and work['hostClosed'] and work['completeValuesEqual']
assert work['original']['arraySlots'] == 118727 and work['candidate']['arraySlots'] == 97973
assert gates[10]['cases'][0]['details']['original'] == gates[10]['cases'][0]['details']['candidate']
for index in [6, 12]:
    r = gates[index]['cases'][0]['details']
    assert r['actualPngEqual'] and r['pointerEqual'] and r['devicePngEqual'] and r['ownedAfterClose'] == 0
    assert r['asyncProbe']['unchangedComposedFrames'] == 2 and not r['asyncProbe']['errors']
old_arch_path = 'artifacts/r10-architecture/P66-02/run-5anxQ7/result.json'
old_arch, new_arch = read(old_arch_path), read(gates[-1]['path'])
for r in [old_arch, new_arch]:
    assert [c['status'] for c in r['cases']] == ['PASS', 'FAIL', 'FAIL']
    assert '/Voice components require/' in r['cases'][1]['error'] and 'Audio components require their explicit supported audio selection.' in r['cases'][1]['error']
    assert '0 !== 1' in r['cases'][2]['error'] and 'immutable-projection-v1' in r['cases'][2]['error']
for p in ['scripts/check-r10-architecture-presentation.ts', 'scripts/check-r10-native-audio-project.ts']:
    assert old_arch['hashes'][p] == new_arch['hashes'][p]
bind(old_arch_path)
legacy_path = 'artifacts/r10-native-render-bridge-v1/run-W95Zq0/result.json'
legacy = read(legacy_path)
assert legacy == dict(correctness='PASS', qualification='NOT_RUN', changedDrawables=1, unchangedEntriesReused=True, restore=True)
bind(legacy_path)

for folder in ['studio-engine-profile-prepared-dul3l4', 'input-composed-marker-prepared-vaG7gQ', 'input-capture-page-prepared-DXnkcM', 'private-collection-control-8wfjteve', 'input-capture-page-prepared-Of9vRI']:
    p = root / 'artifacts/engine-product/N08' / folder / 'prepared.json'
    r = read(p)
    assert r['profile']['objects'] == 1198
    for key in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        for path, h in r.get(key, {}).items():
            bind(path, h)
    bind(p)
control = read('artifacts/engine-product/N08/private-collection-control-8wfjteve/prepared.json')
assert control['controlledSourceRebindings']['substitutions'] == spec['sources']
inputs = []
for folder, scope in [('input-capture-page-prepared-DXnkcM/capture-KmglRP', 'CANDIDATE_FIRST'), ('private-collection-control-8wfjteve/capture-fF2fdS', 'FROZEN_CONTROL_MATCHES_RESTORED'), ('input-capture-page-prepared-DXnkcM/capture-9pJkXD', 'CANDIDATE_REPEAT')]:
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
p95 = [r['analysis']['upperBoundMs']['p95'] for r in inputs]
assert not all(p95[i] <= p95[1] - 5 for i in [0, 2])
sustained_base = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-DrFH4s/capture-MWKAr1'
sustained = read(sustained_base / 'result.json')
assert sustained['status'] == 'PASS' and len(sustained['draws']['frames']) == 4200
assert sustained['retirement'] == dict(checked=13, alive=[]) and len(sustained['negativeControls']) == 12
assert sustained['exit'] == dict(code=0, signal=None) and sustained['pause']['tick'] == sustained['pause']['afterHold']['tick'] == 5517
for name in ['result.json', 'ledger.json', 'workbench.png']:
    bind(sustained_base / name)
checks_path = 'artifacts/engine-product/N08/private-collection-owner-restored-final-checks.json'
checks = read(checks_path)
assert checks == dict(types=0, lint=0, guard=0)
assert read('artifacts/engine-product/N08/private-collection-owner-restored-checks.json') == dict(lint=0)
for p in contracts + [restore_path, checks_path, 'artifacts/engine-product/N08/private-collection-owner-restored-checks.json', __file__]:
    bind(p)
for p in archive.iterdir():
    if p.is_file():
        bind(p)
for p in (root / 'artifacts/engine-product/N08').glob('private-collection-owner-*.log'):
    if p.name != 'private-collection-owner-progress.log':
        bind(p)
record = dict(
    identity='n08-private-render-collection-owner-progress/1', status='CANDIDATE_REJECTED_PRODUCTION_RESTORED_INPUT_STILL_OVER_BUDGET', qualification='NOT_RUN',
    previous=spec['baseline'], contracts=contracts, gates=gates, experimentalWork=work, inputs=inputs, checks=checks, restoration=restoration,
    reusedSustained=dict(raw=str(sustained_base / 'result.json'), sourceIdentity='ALL_GATE_HASHES_MATCH_RESTORED_CURRENT_FILES', measurement=sustained['measurement'], pause=sustained['pause'], retirement=sustained['retirement']),
    failures=[
        'Experimental array-owner proof reduced measured array slots118727to97973 but ordinary candidate P95 values139.2947 and104.7717ms did not both beat112.4999ms control by the predeclared5ms. All three120-input collections fail100ms; the extra ownership shortcut is removed, not claimed delivered.',
        'Initial lint rejected sparse-array constructors in regression fixtures and an unbound accessor reference; exact failing sources/logs preserved. Mechanical sparse initialization and descriptor retention preserve semantics; final lint/type/guard pass.',
        'Original presentation gate retains Voice-versus-Audio error assertion and obsolete expected immutable-projection failure. Same assertions as previous5anxQ7; no failure is rewritten or counted passed.',
    ],
    findings=[
        'Both candidate and restored actual136Tick/137publication checks preserve complete values, failures, generic detachment, order/removal and nonstandard-map/species fallback. Original production lifecycle6cases and actual candidate Game/Scene pass; these establish correctness only.',
        'Frozen control uses the prior complete ordinary build and unchanged runtime/project/artifact hashes; exactly two old source hashes are bound to byte-identical pre-edit snapshots. It is explicitly a control, not a disguised current build. After restoration all5934original prepared bindings match current files.',
        'Restoration returns exactly to the preceding bounded numeric snapshot/palette/actor/instance optimizations. The matching previous4200callback/5517commit and Game/Scene evidence is reused after complete hash checks; no extra sustained candidate run is claimed.',
        'Current-source input evidence remains over budget. Local traversal counts are insufficient to choose further shortcuts; investigate the measured input target-frame waiting intervals and main-thread admission/driver work as a complete path. Do not retry this shortcut, primitive visibility plans or rejected scheduling candidates without new causal evidence.',
        'User-confirmed no-flicker settings, synchronized preserved context, RAF-only publication, two0/4mschecks and fixed workloads/budgets remain unchanged. No installation/publication.',
    ],
    next='Continue from restored production. All three360total inputs retained. Freeze a distinct cause from current per-input critical-path/driver-admission evidence before another optimization; avoid retaining low-level work savings that lack ordinary-entry benefit. Full preset/repetition/frame/device qualification remains pending.',
    sourceSubstitutions=substitutions, hashes=hashes,
)
out = pathlib.Path(tempfile.mkdtemp(prefix='private-collection-owner-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('评估私有渲染集合构造归属复用：136真实Tick/137快照保持完整一致，数组元素扫描118727→97973，原生命周期及Game/Scene通过。但普通输入候选139.2947/104.7717ms、冻结对照112.4999ms均FAIL100ms，未满足预设双轮领先5ms条件，已逐字节回退两处生产文件。回退5项真实Tick检查和types/lint/guard通过，5934份原构建绑定匹配；保留全部360输入、lint修正与呈现门禁两项旧失败，不把实验计为性能交付。')
task['implementation']['remaining'][0] = '从已恢复的生产路径继续；匹配源码的冻结对照输入112.4999ms仍超100ms。停止仅凭局部扫描/分配计数保留优化，下一步依据当前逐输入关键等待区间及主线程准入/驱动证据固定新原因；无新证据不重复已否决策略。完整预设/重复/完整帧/设备资格仍待完成。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), hashes=len(hashes), gates=len(gates), p95=p95, status=record['status'])))
