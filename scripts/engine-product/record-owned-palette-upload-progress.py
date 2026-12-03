"""Retain all three measurements and restore an unqualified upload experiment."""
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
contract = root / 'docs/development/contracts/N08-OWNED-PALETTE-UPLOAD.json'
spec = read(contract)
inputs = []
for name in ['input-capture-page-prepared-Kr6S1z/capture-seI8IO',
             'owned-palette-upload-control-tdplnll4/capture-Cen1ZX',
             'input-capture-page-prepared-Kr6S1z/capture-Xuokil']:
    folder = base / name
    raw, analysis = read(folder/'result.json'), read(folder/'input-latency-analysis.json')
    assert analysis['status'] == 'COLLECTION_VALIDATED'
    assert analysis['upperBoundMs']['samples'] == 120 and len(analysis['negativeControls']) == 5
    assert raw['retirement'] == dict(checked=13, alive=[]) and raw['exit']['code'] == 0
    assert raw['sourcePreserved'] and raw['webglContext']['desynchronized'] is False
    assert raw['webglContext']['preserveDrawingBuffer'] is True
    inputs.append(dict(raw=str(folder/'result.json'), analysisPath=str(folder/'input-latency-analysis.json'),
                       analysis=analysis, retirement=raw['retirement']))
p95 = [v['analysis']['upperBoundMs']['p95'] for v in inputs]
assert not (p95[0] <= p95[1]-5 and p95[2] <= p95[1]-5)
assert [v['analysis']['budget'] for v in inputs] == ['FAIL', 'FAIL', 'PASS']

# Archive exact candidates before restoring only the three contracted files.
restoration_path = base / 'owned-palette-upload-restoration.json'
if not restoration_path.exists():
    restored = []
    for row in spec['sources']:
        source, snapshot = pathlib.Path(row['path']), pathlib.Path(row['snapshot'])
        assert sha(snapshot) == row['sha256']
        candidate = snapshot.with_name('candidate-'+source.name)
        assert not candidate.exists() and sha(source) != row['sha256']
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
repair_path = base/'owned-palette-upload-lint-repair.json'
repair = read(repair_path)
assert repair['identicalEmittedRuntime'] and repair['originalLintExit'] == 1
assert sha(root/repair['snapshot']) == repair['beforeSha256']
assert restoration['sources'][0]['candidateSha256'] == repair['afterSha256']
snapshots.append(dict(path=repair['source'], snapshot=repair['snapshot'], sha256=repair['beforeSha256']))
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
    ('artifacts/engine-functional/N08/palette-admission/run-6nfOX1/result.json', 5, 'ORIGINAL_ADMISSION_ASSERTIONS'),
    ('artifacts/engine-functional/N08/owned-palette-upload/run-SFMK8f/result.json', 2, 'PRIVATE_UPLOAD_ISOLATION_AND_EXACT_VALUES'),
    ('artifacts/engine-functional/N08/owned-palette-upload-gpu/run-Aa7mcN/result.json', 2, 'FROZEN_CURRENT_ACTUAL_GPU_FIELDS_AND_COPY_WORK'),
    ('artifacts/engine-functional/N08/owned-palette-upload-window/run-7l5bWc/result.json', 2, 'WHOLE_GAME_SCENE_PIXELS_AND_LIFETIME'),
    ('artifacts/engine-functional/N08/certificate-copy-integration/run-IDFUCQ/result.json', 1, 'ORIGINAL_TEN_PRODUCTION_LIFECYCLE_CASES'),
    ('artifacts/engine-functional/R15/controller-async-pool/run-ie3zIZ/result.json', 1, 'ORIGINAL_TEN_ASYNC_CASES_AND_LARGE_OUTPUT_ORACLE'),
    ('artifacts/r10-architecture/P68-01/run-LatPtY/result.json', 4, 'ARCHITECTURE_GUARD'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-yrtJmr/result.json', 1, 'CANDIDATE_FIRST_INPUT_FAIL'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-ltA7h9/result.json', 1, 'EXACT_BEFORE_CONTROL_INPUT_FAIL'),
    ('artifacts/engine-functional/N08/input-diagnostics-off/run-grSzft/result.json', 1, 'CANDIDATE_REPEAT_NARROW_INPUT_PASS'),
]:
    gates.append(gate(path, count, scope))
before, candidate = [c['details'] for c in gates[2]['cases']]
for row in [before, candidate]:
    assert row['compared'] == 7864320 and row['ownedAfterClose'] == row['blockingWaits'] == 0
    assert row['genericMutationAfterSubmitIsolated']
assert [r['hash'] for r in before['poses']] == [r['hash'] for r in candidate['poses']]
assert before['work'] == dict(ownedCopies=1152, ownedDispatchCopies=1152, genericDispatchCopies=1152)
assert candidate['work'] == dict(ownedCopies=0, ownedDispatchCopies=0, genericDispatchCopies=1152)
quality = gates[3]['cases'][0]['details']
assert quality['actualPngEqual'] and quality['pointerEqual'] and quality['devicePngEqual']
assert quality['ownedAfterClose'] == quality['asyncProbe']['ownedSyncs'] == quality['asyncProbe']['blockingWaits'] == 0
assert quality['asyncProbe']['unchangedComposedFrames'] == 2 and not quality['asyncProbe']['errors']
assert len(gates[4]['cases'][0]['details']['cases']) == 10
multi = gates[5]['cases'][0]['details']
assert len(multi['cases']) == 10 and multi['actualFieldsCompared'] == 3145728
assert multi['multichunkFieldsCompared'] == 6291456 and multi['ownedAfterClose'] == 0
for name in ['studio-engine-profile-prepared-OEm0rT', 'input-composed-marker-prepared-t8GOxc',
             'input-capture-page-prepared-Kr6S1z', 'owned-palette-upload-control-tdplnll4']:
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
for p in [contract, pathlib.Path(__file__), restoration_path, repair_path, base/'owned-palette-upload-build.log']:
    bind(p)
record = dict(identity='n08-owned-palette-upload-progress/1', status='UPLOAD_EXPERIMENT_REJECTED_EXACT_RESTORE',
    qualification='NOT_RUN', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    contract=str(contract), gates=gates, inputs=inputs, inputP95Ms=p95, restoration=restoration,
    checks=dict(typesExit=0, initialLintExit=1, finalTargetedLintExit=0, architectureExit=0,
                lintRepair=repair, scope='Functional checks preceded a comment-only lint annotation; exact tested snapshot and identical emitted-runtime receipt retained.'),
    reusedCurrentEvidence=dict(path=str(previous_path), verifiedBindings=len(previous['hashes']),
        scope='Exact production restoration revalidates all prior retained-source bindings, including full Game/Scene and sustained4200callback evidence. No rejected-candidate sustained run claimed.'),
    findings=[
        'Private upload eliminates1152 pending and1152 dispatch copies across10actualposes. All7864320GPUfields perbranch andcomplete output hashes match, generic mutation stays isolated, andoriginal10lifecycle/10async cases pass.',
        'Candidate128.8714/control106.4054/repeat98.2059ms: repeatalone meets100ms, firstdoesnot. Frozen both-runs5ms improvement criterion fails; exactrestore allthreefiles.',
        'Firstcandidate observerP9539.4221ms versuscontrol24.8181/repeat24.5603ms. Preserve the complete upper-bound samples; do not subtract overhead or infer the runtime change caused the difference.',
        'Original lint reported unbound native method despite explicit call binding; annotation changedcomments only. Initial failure and exactpreannotation source retained.',
    ], next='Locate ordinary input-to-commit-to-publication waiting before another performance change. Stable no-flicker settings,RAF-only publication,two preparation tasks,fullvalidation andbudgets unchanged.',
    sourceSubstitutions=substitutions, hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='owned-palette-upload-progress-', dir=base))/'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('owned-palette-upload-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path, out.parent/'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成私有矩阵直接上传实验并精确撤回：10姿态每分支7864320字段及完整输出哈希一致，消除1152次待处理复制和1152次派发复制；通用可变输入隔离、原5项准入、2项私有隔离、生产10项生命周期、异步10项及大输出、Game/Scene完整画面/设备/回收通过。候选128.8714ms、相邻原版106.4054ms、复测98.2059ms；复测单轮PASS100ms但未满足双轮至少5ms收益，已恢复三个生产文件。首轮观测P95=39.4221ms、对照24.8181ms、复测24.5603ms如实保留，不减去观测开销、不推断因果。复核原保留证据10414绑定；N08-02资格仍NOT_RUN。')
task['implementation']['remaining'][0] = '继续定位输入提交至画面发布的等待并解决100ms/完整帧16.7ms预算。最新匹配生产原版P95=106.4054ms仍FAIL；矩阵上传候选128.8714/98.2059ms未达双轮收益，已精确撤回。保持证书成功路径回退工作削减、全部校验、原负载、60Hz权威Tick、RAF-only、两次0/4ms准备和无闪烁配置；全预设/重复/完整帧/设备资格未完成。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), gates=len(gates), p95=p95, status=record['status'])))
