"""Bind current endpoint evidence while preserving the failed frame-count baseline."""
import datetime
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
base = root/'artifacts/engine-product/N08'
hashes = {}
historical = {}


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(p):
    p = Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p


def verify(rows):
    for p, h in rows.items():
        path = Path(p).resolve()
        if sha(path) != h:
            path = historical[(str(path).lower(), h)]
        assert sha(bind(path)) == h, p


previous = bind(base/'player-engine-partial-progress-tfwo6xze/result.json')
old = read(previous)
assert old['status'] == 'PLAYER_FULL_ENGINE_PRESENTATIONS_VALID_NATIVE_WINDOW_INCOMPLETE'
failed = read(bind(old['failedCollection']))
assert failed['status'] == 'FAIL_COLLECTION_OR_VERIFICATION' and 'ledger.afterTick >= 4200' in failed['error']
contract = bind(root/'docs/development/contracts/N08-PLAYER-COMMIT-ENDPOINT.json')
archives = []
for row in read(contract)['sources']:
    assert sha(bind(row['snapshot'])) == row['sha256']
    archives.append(row)
old_binary = bind(base/'player-commit-endpoint-before-brqlt2s8/ai-game-player.exe')
assert sha(old_binary) == 'f4417720edc1081136f312334647c661f9b1b53af5830129dd0fd23371fbd823'
archives.append(dict(path=str(root/'target/release/ai-game-player.exe'), snapshot=str(old_binary), sha256=sha(old_binary)))
stop_contract = bind(root/'docs/development/contracts/N08-PLAYER-COMMIT-ENDPOINT-STOP.json')
for row in read(stop_contract)['sources']:
    assert sha(bind(row['snapshot'])) == row['sha256']
    historical[(str(Path(row['path']).resolve()).lower(), row['sha256'])] = row['snapshot']
    archives.append(row)
superseded = base/'player-commit-endpoint-build-OUaiQm'
first_build = read(bind(superseded/'result.json'))
substitutions = {
    str(root/'crates/player/src/main.rs').lower(): superseded/'main.before-repair.rs',
    str(root/'crates/player/src/commit_profile.rs').lower(): superseded/'commit_profile.before-repair.rs',
    str(root/'target/release/ai-game-player.exe').lower(): superseded/'ai-game-player.before-repair.exe',
}
for name, digest in {**first_build['hashes'], **first_build['binaries']}.items():
    path = Path(name).resolve()
    assert sha(bind(substitutions.get(str(path).lower(), path))) == digest, name
for run in first_build['runs']:
    assert sha(bind(run['log'])) == run['logHash']
collector_failures = []
for folder, snapshot, reason in [
    ('player-commit-endpoint-WUI9SZ', 'collector.before-cli-repair.py', 'Incomplete control protocol was correctly rejected by earlier admission; test expected the later endpoint error.'),
    ('player-commit-endpoint-H3VtFo', 'collector.before-window-selection-repair.py', 'Owned process also had an auxiliary window; unique-window assumption failed before WM_CLOSE. Process was terminated and its retirement recorded.'),
]:
    directory = base/folder
    failed_path = bind(directory/'commit-window/result.json')
    failed_collector = read(failed_path)
    assert failed_collector['status'] == 'FAIL_COLLECTION_OR_VERIFICATION'
    for name, digest in failed_collector['hashes'].items():
        path = Path(name).resolve()
        if path == root/'scripts/engine-product/collect-player-commit-endpoint.py':
            path = directory/snapshot
            assert sha(bind(path)) == digest, name
        else:
            verify({str(path): digest})
    verify(failed_collector['artifacts'])
    collector_failures.append(dict(result=str(failed_path), reason=reason, error=failed_collector['error']))
target_failure = base/'player-commit-endpoint-NmkQsR/commit-window/result.json'
old_collector = bind(target_failure.parent.parent/'collector.before-target-stop.py')
historical[(str(root/'scripts/engine-product/collect-player-commit-endpoint.py').lower(), sha(old_collector))] = old_collector
target_failed = read(bind(target_failure))
assert target_failed['status'] == 'FAIL_COLLECTION_OR_VERIFICATION'
verify(target_failed['hashes'])
verify(target_failed['artifacts'])
terminal = next(json.loads(line) for line in (target_failure.parent/'native4200/stderr.txt').read_text(encoding='utf8').splitlines()
                if line.startswith('{') and json.loads(line).get('stage') == 'window-loop-ended')
assert terminal['tick'] == 4200 and terminal['details']['commitLedger']['failure'] == 'STEP_FAILED'
assert terminal['details']['commitLedger']['afterTick'] == 4202
collector_failures.append(dict(result=str(target_failure), reason='Actual 3D shutdown cancelled an extra in-flight step after target delivery; ledger correctly invalidated. Repaired with existing scheduler stop_at frontier before resume.', error=target_failed['error']))
prior_mixed = base/'player-commit-endpoint-pdHTkD'
superseded_passes = []
for suffix in ['commit-window/result.json', 'window/result.json']:
    path = bind(prior_mixed/suffix)
    r = read(path)
    assert r['status'].startswith('PASS')
    verify(r['hashes'])
    verify(r['artifacts'])
    superseded_passes.append(str(path))
cases = []
compatibility = []
for argument in sys.argv[1:]:
    prepared = Path(argument).resolve()
    assert prepared.is_relative_to(base)
    result_path = bind(prepared/'commit-window/result.json')
    result = read(result_path)
    assert result['status'] == 'PASS_COMMIT_ENDPOINT_COLLECTION' and len(result['checks']) == 11
    verify(result['hashes'])
    verify(result['artifacts'])
    baseline = read(bind(prepared/'baseline.json'))
    bind(prepared/'build-binding.json')
    build = read(bind(baseline['sourceReceipt']))
    assert build['status'] == 'PASS' and not build['changedInputs'] and len(build['runs']) == 4
    assert [r['coverage']['passed'] for r in build['runs'][:3]] == [3, 5, 10]
    assert all(r['coverage']['failedAndIgnoredZero'] for r in build['runs'][:3])
    verify(build['hashes'])
    verify(build['binaries'])
    for run in build['runs']:
        assert run['status'] == 'PASS' and sha(bind(run['log'])) == run['logHash']
    report = read(bind(prepared/'commit-window/native-window.json'))
    measurement = result['measurement']
    assert measurement['measurement']['fixedWindow']['intervals'] == 3600
    assert report['ticksExecuted'] == report['commitLedger']['afterTick'] == 4200
    assert len(measurement['negativeControls']) == 14
    costs = sorted(r['simulationMs'] for r in report['commitLedger']['commits'] if 600 < r['tick'] <= 4200)
    assert len(costs) == 3600
    cases.append(dict(preset=baseline['preset'], objects=baseline['objects'], seed=baseline['seed'],
                      result=str(result_path), checks=result['checks'], measurement=measurement,
                      framesPresented=result['framesPresented'], elapsedMs=result['elapsedMs'],
                      simulationP95Ms=costs[3419], simulationMaxMs=max(costs)))
    if (prepared/'window/result.json').exists():
        legacy_path = bind(prepared/'window/result.json')
        legacy = read(legacy_path)
        assert legacy['status'] == 'PASS_4200_ORDINARY_PRESENTATION_COLLECTION'
        assert legacy['summary']['matchedGpuPairs'] == 4200 and legacy['summary']['measuredPresentations'] == 3600
        assert len(legacy['negativeControls']) == 6 and len(legacy['cliControls']) == 5
        assert all(c['status'] == 'PASS' for c in legacy['cliControls'])
        verify(legacy['hashes'])
        verify(legacy['artifacts'])
        compatibility.append(dict(preset=baseline['preset'], result=str(legacy_path), summary=legacy['summary'],
                                  negativeControls=legacy['negativeControls']))
assert cases and len({c['preset'] for c in cases}) == len(cases)
assert compatibility
for name in ['build-player-commit-endpoint.mjs', 'prepare-player-commit-endpoint.mjs',
             'collect-player-commit-endpoint.py', 'collect-player-frame-compatibility.py', 'record-player-commit-endpoint.py']:
    bind(root/'scripts/engine-product'/name)
for name in ['player-commit-endpoint-unit-before-integration.log', 'player-commit-endpoint-unit.log',
             'player-commit-endpoint-build.log', 'player-commit-endpoint-final-build.log',
             'player-commit-endpoint-target-stop-build.log']:
    bind(base/name)
record = dict(identity='n08-player-commit-endpoint-progress/1',
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              status='COMMIT_ENDPOINT_IMPLEMENTED_AND_ORDINARY_WINDOWS_MEASURED',
              previous=str(previous), previousSourceArchives=archives,
              previousBindingScope='Previous immutable report and original failure retained. Replaced main.rs and executable resolve through exact-hash archives; previous unrelated artifacts are not requalified by this report.',
              contract=str(contract), stopContract=str(stop_contract), cases=cases, frameCompatibility=compatibility,
              retainedCollectorFailures=collector_failures, qualification='NOT_RUN',
              supersededMixedAndFramePasses=superseded_passes,
              findings=[
                  'Opt-in --profile-commits uses the ordinary native scheduler and existing bounded ledger. It ends by admitted Tick target, independently of presentation count, and allocates neither full CPU frame collection nor GPU timestamp queries.',
                  'Only target-driven event-loop exit can succeed. Worker completion during manual close cannot fabricate success. The bounded watchdog caps event-loop waits without introducing repeating polls. Automated collection windows do not activate over the user client.',
                  'Actual 3D capture reached 4200 but shutdown cancelled an extra in-flight step; STEP_FAILED and exit1 are retained. Existing scheduler stop_at now stops admission at target before delivery and before window teardown. The real-worker delayed-delivery regression and current windows require an exact4200 frontier; ledger failure checks were not weakened.',
                  'Three endpoint boundary tests, five unchanged ledger tests and ten unchanged complete-frame tests pass with no failures or ignores. Actual CLI rejection, legacy one-frame profile, owned-window WM_CLOSE rejection and full 600..4200 clock windows pass; fourteen original clock corruption controls retained per window.',
                  'Current binary also passes the original 4200-presentation/GPU-pair collector with all assertions retained, five CLI controls and six corrupt-data controls. Frame-count and commit-count endpoints remain separate; the earlier missing-native-endpoint failure is not rewritten.',
                  'Audio, UI, renderer, window and worker retirement are checked at their actual owner boundaries. Process PID and birth identity are retired. These observations do not establish acoustic quality, driver residency or physical display latency.',
                  'Initial integration attempt ran zero matching tests; that log remains and is not a success. Initial builds were superseded after UI-report retirement lookup, target-exit classification and actual in-flight close race were repaired. Two collector setup failures are separately retained; current tests and build cover the product repairs.',
                  'User reports no Studio flicker. Conservative composed presentation remains unchanged. Restored ordinary input P95 100.8041ms failure remains; no stable input performance claim. Listening acceptance and elevated heap capture remain deferred.',
              ],
              next='Continue current-source ordinary input latency optimization and remaining N08-02 host/full-frame qualification. Keep fixed fixtures, no-flicker settings, original budgets, failures and device deferrals. Three repetitions, DPI matrix, physical input/display scope and long-run qualification remain incomplete.',
              hashes=hashes)
out = Path(tempfile.mkdtemp(prefix='player-commit-endpoint-progress-', dir=base))
result_path = out/'result.json'
result_path.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root/'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
shutil.copyfile(plan_path, out/'ENGINE-PLAN.before.json')
task['evidence'].append(result_path.relative_to(root).as_posix())
task['implementation']['completed'].append('Player 新增按原生提交计数结束的显式诊断入口，与呈现帧数解耦；提前关窗不能因 Worker 最后完成而误报成功，截止时间限制事件循环等待，关闭后从回收记录保留 UI 视口。3 项新边界、原有 5 项账本及 10 项完整帧测试无失败/忽略；当前 Release 普通窗口完成固定 600..4200 Tick 的 3600 间隔采集、14 时戳负控、实际 CLI/旧按帧模式/提前关闭/全部所有者与进程回收检查。记录 '+','.join(c['preset'] for c in cases)+' 单窗口数据，旧 3223 Tick 失败保留，性能资格仍未完成。用户确认无闪烁，保留呈现设置和输入 P95 100.8041ms 未稳定达标基线。')
task['implementation']['remaining'][0] = record['next']
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result_path), cases=cases, hashes=len(hashes))))
