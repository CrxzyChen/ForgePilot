"""Archive the sparse-index trial, restore its exact baseline, and bind evidence."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract = root / 'docs/development/contracts/N08-PRIVATE-PATCH-INDEX.json'
spec = read(contract)
inputs = []
for name in ['input-capture-page-prepared-y948rW/capture-0fNFUr',
             'private-patch-index-control-yit7p2w1/capture-yA1KMZ',
             'input-capture-page-prepared-y948rW/capture-7ut27z']:
    folder = base / name
    raw, analysis = read(folder/'result.json'), read(folder/'input-latency-analysis.json')
    assert analysis['status'] == 'COLLECTION_VALIDATED' and analysis['budget'] == 'FAIL'
    assert analysis['upperBoundMs']['samples'] == 120 and len(analysis['negativeControls']) == 5
    assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit']['code'] == 0
    assert raw['sourcePreserved'] and raw['webglContext']['desynchronized'] is False
    assert raw['webglContext']['preserveDrawingBuffer'] is True
    inputs.append(dict(raw=str(folder/'result.json'), analysisPath=str(folder/'input-latency-analysis.json'),
                       analysis=analysis, retirement=raw['retirement']))
p95 = [v['analysis']['upperBoundMs']['p95'] for v in inputs]
assert not (p95[0] <= p95[1]-5 and p95[2] <= p95[1]-5)

restoration_path = base / 'private-patch-index-restoration.json'
if not restoration_path.exists():
    # Validate all sources before any mutation; never use repository-wide checkout.
    tested = read(root/'artifacts/engine-functional/N08/private-patch-index-window/run-3ciivE/result.json')
    expected = {str(pathlib.Path(p).resolve()): h for p, h in tested['hashes'].items()}
    for row in spec['sources']:
        assert sha(row['snapshot']) == row['sha256']
        assert sha(row['path']) == expected[row['path']] != row['sha256']
        assert not pathlib.Path(row['snapshot']).with_name('candidate-'+pathlib.Path(row['path']).name).exists()
    restored = []
    for row in spec['sources']:
        source, snapshot = pathlib.Path(row['path']), pathlib.Path(row['snapshot'])
        candidate = snapshot.with_name('candidate-'+source.name)
        shutil.copyfile(source, candidate)
        candidate_hash = sha(candidate)
        shutil.copyfile(snapshot, source)
        assert sha(source) == row['sha256']
        restored.append(dict(**row, candidate=str(candidate), candidateSha256=candidate_hash,
                             restoredSha256=sha(source)))
    restoration_path.write_text(json.dumps(dict(status='EXACT_BEFORE_RESTORED', sources=restored), indent=2)+'\n', encoding='utf8')
restoration = read(restoration_path)
assert restoration['status'] == 'EXACT_BEFORE_RESTORED'
snapshots = list(spec['sources'])
for row in restoration['sources']:
    assert sha(row['path']) == sha(row['snapshot']) == row['sha256'] == row['restoredSha256']
    snapshots.append(dict(path=row['path'], snapshot=row['candidate'], sha256=row['candidateSha256']))
old_test = base/'check-private-patch-index-before-lint.mjs'
snapshots.append(dict(path=str(root/'scripts/engine-product/check-private-patch-index.mjs'),
                      snapshot=str(old_test), sha256=sha(old_test)))
hashes, substitutions = {}, []


def bind(path, expected=None):
    path = pathlib.Path(path).resolve()
    actual = sha(path)
    if expected is not None and actual != expected:
        row = next((s for s in snapshots if pathlib.Path(s['path']).resolve() == path and s['sha256'] == expected), None)
        assert row, (str(path), actual, expected)
        substitutions.append(dict(source=str(path), snapshot=row['snapshot'], sha256=expected))
        path = pathlib.Path(row['snapshot']).resolve()
        actual = sha(path)
    assert expected is None or actual == expected, path
    hashes[str(path)] = actual
    return path


def gate(path, count, scope):
    path = bind(path)
    r = read(path)
    assert r['status'] == 'PASS' and len(r['cases']) == count
    assert all(c['status'] == 'PASS' for c in r['cases'])
    assert not r['failures'] and not r['skips'] and not r['changedInputs']
    for p, h in {**r['hashes'], **r.get('artifactHashes', {})}.items():
        bind(p, h)
    return dict(path=str(path), scope=scope, cases=r['cases'])


gates = []
for path, count, scope in [
    ('artifacts/engine-functional/N08/private-patch-index/run-XygFvd/result.json', 4, 'INITIAL_DIFFERENTIAL_CHECK_BEFORE_TEST_LINT_REPAIR'),
    ('artifacts/engine-functional/N08/private-patch-index/run-nPC0qT/result.json', 4, 'FINAL_DIFFERENTIAL_CHECK_AND_OBSERVED_SPARSE_WORK'),
    ('artifacts/engine-functional/N08/private-patch-owner/run-nfg6lq/result.json', 4, 'ORIGINAL_OWNERSHIP_AND_ACTUAL_WORKER_PARITY'),
    ('artifacts/engine-functional/N08/worker-render-fields/run-JhgMC1/result.json', 3, 'ORIGINAL_136TICK_WORKER_FIELDS_AND_FAILURE_BASELINES'),
    ('artifacts/engine-functional/N08/private-patch-index-window/run-3ciivE/result.json', 2, 'VIEWPORT_REGRESSION_NOT_INDEX_HIT_PROOF'),
    ('artifacts/r10-architecture/P68-01/run-I80otW/result.json', 4, 'ARCHITECTURE_GUARD'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-lcF9FG/result.json', 1, 'CANDIDATE_FIRST_INPUT_FAIL'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-lwuLXg/result.json', 1, 'EXACT_BEFORE_CONTROL_INPUT_FAIL'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-g2WoOJ/result.json', 1, 'CANDIDATE_REPEAT_INPUT_FAIL'),
]:
    gates.append(gate(path, count, scope))
work = gates[1]['cases'][0]['details']
assert work == dict(frames=60, entries=1152, changed=128, originalCallbacks=69120,
                    currentCallbacks=0, originalLookups=69120, currentLookups=7680)
quality = gates[4]['cases'][0]['details']
assert quality['actualPngEqual'] and quality['pointerEqual'] and quality['devicePngEqual']
assert quality['ownedAfterClose'] == quality['asyncProbe']['ownedSyncs'] == quality['asyncProbe']['blockingWaits'] == 0
assert quality['asyncProbe']['unchangedComposedFrames'] == 2 and not quality['asyncProbe']['errors']
assert gates[3]['cases'][0]['details']['ticks'] == 136
for name in ['studio-engine-profile-prepared-rYBaLO', 'input-composed-marker-prepared-o8Uwlu',
             'input-capture-page-prepared-y948rW', 'private-patch-index-control-yit7p2w1']:
    r = read(bind(base/name/'prepared.json'))
    assert r['profile']['objects'] == 1198 and not r['installed'] and not r['activeClientReplaced']
    for key in ['sourceHashes', 'artifactHashes', 'projectHashes']:
        for p, h in r[key].items():
            bind(p, h)
for row in inputs:
    bind(row['raw']); bind(row['analysisPath'])
    for p, h in row['analysis']['hashes'].items():
        bind(p, h)
previous_path = bind(base/'third-precheck-progress-nt2ais_z/result.json')
previous = read(previous_path)
for p, h in previous['hashes'].items():
    bind(p, h)
for p in [contract, pathlib.Path(__file__), restoration_path, old_test, spec['baseline'],
          root/'artifacts/r10-native-render-bridge-v1/run-PiAEpj/result.json',
          *base.glob('private-patch-index-*.log')]:
    bind(p)
record = dict(identity='n08-private-patch-index-progress/1', status='SPARSE_PATCH_INDEX_REJECTED_EXACT_RESTORE',
    qualification='NOT_RUN', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    contract=str(contract), gates=gates, inputs=inputs, inputP95Ms=p95, restoration=restoration,
    checks=dict(typesExit=0, initialLintExit=1, finalTargetedLintExit=0, windowAdapterLintExit=0,
                architectureExit=0, originalRenderBridgeExit=0,
                lintRepair='Test-only unused import, immutable variable and explicitly bound native intrinsic lint cleanup. Exact initial checker retained; all four differential cases rerun after cleanup.'),
    work=work, quality=quality,
    reusedCurrentEvidence=dict(path=str(previous_path), verifiedBindings=len(previous['hashes']),
        scope='Exact two-source restoration revalidates prior retained production bindings and sustained4200callback evidence. No rejected-candidate sustained run claimed.'),
    userObservation=dict(message='没有闪烁', scope='User reports no whole Studio flicker in observed run; not all-device qualification.'),
    findings=[
        'Sparse index eliminates69120 array callbacks and reduces lookups69120 to7680 across60actual1152-row fixture frames. Generic/failure/duplicate/reorder/capacity behavior and actual136tickWorker parity remain correct.',
        'Ordinary candidate109.2975/control107.5740/repeat102.4390ms all exceed100ms. Repeat improves5.135ms, firstregresses1.7235ms; frozen both-runs5ms retention criterion fails. Restore exact two production sources.',
        'Whole Game/Scene image, pointer, pending old frame, device and lifetime checks pass; fixture directly feeds snapshots so it is viewport regression evidence, not independent proof of patch-index use.',
        'All three120input captures passfive original negative controls andretire13processes normally. Keep capture/decode overhead inside measurement; no physical-input orfull-device qualification claim.',
    ], next='Continue unresolved100ms input and16.7ms complete-frame budgets from actual critical-path evidence; do not repeat sparse-index microoptimization. Preserve existing no-flicker settings,RAF-only publication,two preparation tasks andfullvalidation.',
    sourceSubstitutions=substitutions, hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='private-patch-index-progress-', dir=base))/'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('private-patch-index-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out.parent/'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成私有稳定数组稀疏索引实验并精确撤回：真实1152行夹具60帧消除69120次逐行回调，查找69120降至7680；4项差分/容量/失败检查、原所有权4项、136Tick真实Worker字段3项、画面/输入/设备/回收2项通过。普通候选109.2975ms、原版107.5740ms、复测102.4390ms均FAIL100ms；仅复测达到5ms收益，未满足双轮条件，已逐字节恢复两个生产文件。三轮各120输入、5负控及13进程回收通过，复核既有生产持续窗口证据；不宣称否决候选的持续验收。用户确认未见整窗闪烁，保持现有呈现设置。资格仍NOT_RUN。')
task['implementation']['remaining'][0] = '继续解决普通输入100ms和完整帧16.7ms预算；最新匹配生产对照P95=107.5740ms仍FAIL。私有稀疏索引虽减少遍历但109.2975/102.4390ms未满足双轮收益，已撤回；不要重复该微优化、候选替换、主屏障重叠、增轮询或整张阴影缓存。保留原负载、全部校验、60Hz权威Tick、RAF-only、两次0/4ms准备与用户确认无闪烁设置；全预设/重复/设备资格未完成。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), gates=len(gates), p95=p95, status=record['status'])))
