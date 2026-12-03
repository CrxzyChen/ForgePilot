"""Preserve functional channel evidence and rejected ordinary input trials."""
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
snapshots = []
for name in ['CHANNEL', 'TASK', 'HOST-DISPATCH']:
    c = read(root / f'docs/development/contracts/N08-RENDER-WORKER-{name}.json')
    snapshots.extend(c.get('sources', [c['source']] if 'source' in c else []))
for directory in ['render-worker-channel-before-context-report-n1xnh2a6', 'render-worker-rejected-integration-kq8v8wy5']:
    snapshots.extend(read(base / directory / 'snapshots.json'))
snapshots.append(dict(path=str(root / 'scripts/engine-product/prepare-render-worker-profile.mjs'),
    snapshot=str(base / 'prepare-render-worker-profile-before-control-return.mjs'),
    sha256=sha(base / 'prepare-render-worker-profile-before-control-return.mjs')))
hashes, substitutions = {}, []


def bind(path, expected=None):
    path = pathlib.Path(path).resolve()
    actual = sha(path)
    if expected is not None and actual != expected:
        row = next((r for r in snapshots if pathlib.Path(r['path']).resolve() == path and r['sha256'] == expected), None)
        assert row, (str(path), actual, expected)
        substitutions.append(dict(source=str(path), snapshot=row['snapshot'], sha256=expected))
        path = pathlib.Path(row['snapshot']); actual = sha(path)
    assert expected is None or actual == expected, path
    hashes[str(path)] = actual
    return path


gates = []
for rel, count in [
    ('engine-functional/N08/render-worker-channel/run-OHR2Sv', 1),
    ('engine-functional/N08/render-worker-channel/run-mAPNLU', 1),
    ('engine-functional/N08/render-worker-ordinary/run-bwkFzS', 1),
    ('engine-functional/N08/render-worker-ordinary/run-XWDh09', 1),
    ('engine-functional/N08/render-worker-ordinary/run-W3IXVj', 1),
    ('engine-functional/N08/render-worker-picture-lifecycle/run-0zKSgA', 1),
    ('engine-functional/N08/render-worker-picture-window/run-BDgiNs', 2),
    ('r10-architecture/P68-01/run-qEFHN5', 4),
]:
    path = bind(root / 'artifacts' / rel / 'result.json'); r = read(path)
    assert r['status'] == 'PASS' and len(r['cases']) == count
    assert all(c['status'] == 'PASS' for c in r['cases'])
    assert not r['failures'] and not r['skips'] and not r['changedInputs']
    for p, h in {**r['hashes'], **r.get('artifactHashes', {})}.items(): bind(p, h)
    gates.append(dict(path=str(path), cases=r['cases'], failures=r['failures'], skips=r['skips']))

channel = gates[0]['cases'][0]['details']
assert channel['terminated'] and not channel['retired']['forced']
assert channel['retired']['reply']['frames'] == 3 and channel['retired']['reply']['submissions'] == 6
assert channel['retired']['reply']['resources']['bytes'] == channel['retired']['reply']['images']['bytes'] == 0
assert channel['textureDifferences'] > 0 and all(r['allPixelsEqual'] and r['observedSnapshotRetained'] for r in channel['rows'])
assert len(gates[5]['cases'][0]['details']['cases']) == 13

trials = []
for name, logs in [
    ('worker-and-host-raf', ['render-worker-input-final-candidate', 'render-worker-input-control-retry', 'render-worker-input-final-repeat']),
    ('worker-private-task', ['render-worker-task-candidate', 'render-worker-task-control', 'render-worker-task-repeat']),
    ('worker-and-host-request-tasks', ['render-worker-dispatch-candidate', 'render-worker-dispatch-control', 'render-worker-dispatch-repeat']),
]:
    samples = []
    for log in logs:
        lines = bind(base / (log + '.log')).read_text(encoding='utf8').splitlines()
        receipt = read(bind(pathlib.Path(lines[-2].split('; ')[-1]) / 'result.json'))
        assert receipt['status'] == 'PASS' and len(receipt['cases']) == 1 and not receipt['failures'] and not receipt['skips'] and not receipt['changedInputs']
        for p, h in {**receipt['hashes'], **receipt.get('artifactHashes', {})}.items(): bind(p, h)
        raw_path = bind(json.loads(lines[-1])['raw']); raw = read(raw_path)
        analysis_path = bind(raw_path.parent / 'input-latency-analysis.json'); analysis = read(analysis_path)
        assert analysis['status'] == 'COLLECTION_VALIDATED' and analysis['upperBoundMs']['samples'] == 120
        assert len(analysis['negativeControls']) == 5
        assert not raw['retirement']['alive']
        for p, h in analysis['hashes'].items(): bind(p, h)
        samples.append(dict(raw=str(raw_path), analysis=str(analysis_path), p95=analysis['upperBoundMs']['p95'], budget=analysis['budget'], negativeControls=analysis['negativeControls']))
    improve = [samples[1]['p95'] - samples[i]['p95'] for i in [0, 2]]
    retain = all(n >= 5 for n in improve)
    assert not retain
    trials.append(dict(name=name, samples=samples, improvementMs=improve, retained=retain))

# Failed setup runs are preserved as diagnostics, not promoted to source-bound
# implementation acceptance or complete input measurements.
diagnostics = []
for rel in ['engine-functional/N08/render-worker-ordinary/run-JPFecE',
            'engine-functional/N08/input-render-worker/run-aqdDKW',
            'engine-functional/N08/input-render-worker/run-OYhod2',
            'engine-functional/N08/input-render-worker/run-6Oa3Ys']:
    p = bind(root / 'artifacts' / rel / 'result.json'); r = read(p)
    assert r['status'] == 'FAIL'
    diagnostics.append(dict(path=str(p), failures=r['failures'], scope='PRESERVED_DIAGNOSTIC_NOT_ACCEPTANCE'))

original = next(r for r in snapshots if str(r['path']).replace('\\', '/') == 'studio/electron/renderer/EngineViewport.tsx')
assert sha(root / original['path']) == original['sha256']
for p in [pathlib.Path(__file__), *root.glob('docs/development/contracts/N08-RENDER-WORKER-*.json'),
          base / 'render-worker-restored-types.log', base / 'render-worker-retained-lint.log']:
    bind(p)
record = dict(identity='n08-render-worker-channel-progress/1', status='CHANNEL_IMPLEMENTED_ORDINARY_DEFAULT_REJECTED', qualification='NOT_RUN',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), gates=gates, trials=trials, diagnostics=diagnostics,
    checks=dict(typesExit=0, lintExit=0, architectureCases=4),
    userObservation=dict(status='NO_WHOLE_STUDIO_FLICKER_REPORTED', source='User message: 没有闪烁', scope='User-observed window only; not acceptance of subsequent Worker experiments'),
    restored=dict(source=original['path'], sha256=original['sha256'], scope='Only ordinary EngineViewport entry restored exactly; Worker private task clock also restored. No system, runtime solver or external I/O rollback claimed.'),
    findings=[
        'Production channel owns resident resources and cloned image orientations, admits explicit frame headers, retains host observation identity, binds bitmap/overlay/picking to the published snapshot, and bounds two submitted snapshots plus one latest request. Six views over three real frames match the direct reference including generic and glTF texture overrides; graceful resource/image release is zero.',
        'Ordinary integration was implemented and tested. Equal asset-source maps previously recreated Worker lifetimes; stable source version fixed residency. Full Workbench cold entry previously awaited non-image OBJ resources; explicit sprite/material image selection fixed first publication. The working integration is archived, not the current default.',
        'All three candidate/control/repeat series failed the predeclared two-times-five-ms retention rule. Single budget passes (Worker95.5662ms, direct99.7182ms) do not qualify N08-02. Original100ms input and16.7ms frame budgets and workload remain unchanged. Captures run with no concurrent tool workloads.',
        'Restored direct Game/Scene regression passes original pixels, pointer behavior,5200ms idle, device loss/recovery and GL retirement. Thirteen bitmap/GL lifecycle cases pass. Ordinary Worker resource/project replacement and actual recovery remain unaccepted; no full engine qualification claimed.',
    ], next=[
        'Keep the non-flickering direct ordinary entry. Attribute remaining end-to-end latency with source-bound stage measurements before another optimization; do not repeat rejected micro-optimizations or select only favorable runs.',
        'Reuse archived Worker integration only with materially changed scheduling/handoff evidence and complete resource-generation/project-switch/recovery validation before restoring a default.',
        'Complete required sustained frame, DPI and other profile gates; retain explicit audio listening and privileged heap diagnostic deferrals.',
    ], sourceSubstitutions=substitutions, hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='render-worker-channel-progress-', dir=base)) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'; plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
shutil.copyfile(plan_path, out.parent / 'ENGINE-PLAN.before.json')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('用户反馈整窗无闪烁。Worker通道及普通入口试验已实现并验证：修复等值资源表导致Worker重建、非图片资源阻塞首帧；真实三帧六视图混合像素/纹理方向/原宿主观察身份一致，普通32角色128部件驻留和回收、13项位图/GL生命周期通过。三组输入候选/直接对照/复测P95分别137.1015/114.4187/152.6965、117.1213/104.3431/95.5662、121.7553/99.7182/120.3127ms，均不满足双次至少5ms改善条件，默认入口精确恢复直接呈现，试验源码和失败完整保留；恢复后Game/Scene像素、指针、空闲、设备恢复与释放通过。单次输入过线不升级N08-02，资格NOT_RUN。')
task['implementation']['remaining'][0] = '继续解决输入100ms和完整帧16.7ms预算。Worker通道功能已验证，但三组普通入口对照均未满足稳定收益，当前默认已恢复无闪烁直接路径。下一步依据分阶段实测定位合成等待/移交成本；不得重复已否决微优化或挑选单次过线。重新启用Worker前还需资源修订/代际替换、项目切换和实际设备恢复验证；持续负载、DPI和其他剖面验收仍待完成。保留原负载、完整校验和权威Tick。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), gates=len(gates), bindings=len(hashes), status=record['status'])))
