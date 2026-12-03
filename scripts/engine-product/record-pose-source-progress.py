"""Bind source-owned pose reuse, original assertions, native parity and window evidence."""
import hashlib
import json
import math
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
after_path, player_build_path, prepared_path, window_path, raw_path = sys.argv[1:]
hashes, memo, substitutions = {}, {}, []
snapshot_paths = [
    'artifacts/engine-product/N08/pose-source-before-LUDDSE/controller_pose.rs',
    'artifacts/engine-product/N08/pose-source-before-LUDDSE/tests-before.rs',
    'artifacts/engine-product/N08/studio-engine-profile-prepared-heZoq0/prepare-receive-before-pose.mjs',
    'artifacts/engine-product/N08/studio-engine-profile-prepared-TqL4Ji/app/target/debug/game-runtime.exe',
    'artifacts/engine-product/N08/studio-engine-profile-prepared-TqL4Ji/app/target/debug/ai-game-player.exe',
    'artifacts/engine-product/N08/studio-engine-profile-prepared-TqL4Ji/app/target/debug/ui-runtime-v2.exe',
]


def sha(p):
    if p not in memo:
        memo[p] = hashlib.sha256(p.read_bytes()).hexdigest()
    return memo[p]


def bind(path, expected=None):
    p = (ROOT / path).resolve()
    if expected is not None and sha(p) != expected:
        matches = [(ROOT / s).resolve() for s in snapshot_paths if sha((ROOT / s).resolve()) == expected]
        assert len(matches) == 1, str(p)
        substitutions.append(dict(source=str(p), snapshot=str(matches[0]), sha256=expected))
        p = matches[0]
    assert expected is None or sha(p) == expected
    hashes[str(p)] = sha(p)
    return p


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


def gate(path, status):
    result = read(path)
    assert result['status'] == status and result['skips'] == result['changedInputs'] == []
    assert len(result['cases']) == 1
    if status == 'PASS':
        assert result['failures'] == [] and result['cases'][0]['status'] == 'PASS'
    else:
        assert result['failures'] and result['cases'][0]['status'] == 'FAIL'
    for p, h in {**result['hashes'], **result.get('artifactHashes', {})}.items():
        bind(p, h)
    return result


def cargo(path, passed, ignored):
    log = bind(path).read_text(encoding='utf8')
    cases = [dict(id=m[0], status=m[1]) for m in re.findall(r'^test (\S+) \.\.\. (ok|ignored[^\r\n]*|FAILED)$', log, re.M)]
    assert len([c for c in cases if c['status'] == 'ok']) == passed
    assert len([c for c in cases if c['status'].startswith('ignored')]) == ignored
    assert all(c['status'] != 'FAILED' for c in cases)
    assert 'test result: FAILED' not in log
    return dict(log=path, passed=passed, ignored=ignored, cases=cases)


before_path = 'artifacts/engine-product/N08/pose-source-before-LUDDSE/result.json'
before, after = read(before_path), read(after_path)
assert before['status'] == 'VERIFIED_BASELINE_NOT_IMPLEMENTATION'
assert after['status'] == 'VERIFIED_RUNTIME_PARITY_NOT_WINDOW_QUALIFICATION'
for result in [before, after]:
    assert len(result['rows']) == result['normalCloses'] == 2 and result['qualification'] == 'NOT_RUN'
    for row in result['rows']:
        assert row['status'] == 'PASS' and row['closed']
        assert len(row['actorHashes']) == len(row['poses']) == 601 and len(row['advances']) == 600
        assert row['actorHashes'] == before['rows'][0]['actorHashes']
    for p, h in result['bindings'].items():
        bind(p, h)

checks = [cargo('artifacts/engine-product/N08/pose-source-animation-tests-final.log', 63, 1),
          cargo('artifacts/engine-product/N08/pose-source-runtime-tests-final.log', 48, 0)]
for c in ['exact_source_reuse_keeps_original_bits_keys_independent_actors_and_capacity',
          'source_reuse_preserves_invalid_hits_failures_eviction_and_source_replacement',
          'source_reuse_never_reuses_actor_constraints_or_socket_worlds']:
    assert any(r['id'].endswith(c) for r in checks[0]['cases'])
assert any(c['id'] == 'neutral_crossfades_and_skin_palettes_match_typescript' and c['status'].startswith('ignored') for c in checks[0]['cases'])
studio_path = 'artifacts/engine-product/N08/studio-commit-clock-build-JAfzqh/result.json'
studio, player = read(studio_path), read(player_build_path)
for result in [studio, player]:
    assert result['status'] == 'PASS' and result['changedInputs'] == []
    assert all(r['status'] == 'PASS' and r['exit'] == 0 for r in result['runs'])
    for p, h in {**result['hashes'], **result['binaries']}.items():
        bind(p, h)
    for run in result['runs']:
        bind(run['log'], run['logHash'])
assert len(studio['runs'][0]['cases']) == 20
assert player['runs'][0]['coverage']['passed'] == 5

failed_path = 'artifacts/engine-product/N08/pose-source-test-failure-g3o_8fzf/result.json'
failed = read(failed_path)
assert failed['status'] == 'FAIL' and (failed['passed'], failed['failed'], failed['ignored']) == (61, 1, 0)
for row in failed['sources']:
    bind(row['snapshot'], row['sha256'])
phase_gate = 'artifacts/engine-functional/N08/studio-engine-profile-window/run-fgeqNf/result.json'
gate(phase_gate, 'FAIL')
trace_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-TqL4Ji/capture-cWRILy/query-trace.json'
trace = read(trace_path)
assert trace['dropped'] == 0
phase_stats = {}
for kind in ['worker-pose-roundtrip', 'worker-pose-decode', 'worker-pose-inflate', 'worker-pose-admission']:
    values = sorted(r['endMs'] - r['startMs'] for r in trace['rows'] if r['kind'] == kind and r['tick'] > 1)
    assert len(values) == 26 and min(values) >= 0
    phase_stats[kind] = dict(samples=len(values), p50Ms=values[12], p95Ms=values[24], maxMs=values[-1])

prepared, raw = read(prepared_path), read(raw_path)
assert prepared['profile']['objects'] == 1198 and prepared['profile']['total'] == 4200
assert prepared['profile']['progressObserver'] == 'existing-runtime-store-scalars'
assert not prepared['profile'].get('queryTrace')
for p, h in {**prepared['sourceHashes'], **prepared['artifactHashes'], **prepared['projectHashes']}.items():
    bind(p, h)
assert raw['status'] in ['PASS', 'FAIL']
gate(window_path, raw['status'])
exit_receipt = raw.get('exit') if raw['status'] == 'PASS' else raw.get('cleanupExit')
assert exit_receipt == dict(code=0, signal=None) and not raw.get('forcedCleanup')
ledger = read(str(Path(raw_path).parent / 'ledger.json'))['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits'])
window = dict(receipt=window_path, raw=raw_path, status=raw['status'], commits=len(ledger['commits']),
              progress=raw.get('progress'), measurement=raw.get('measurement'),
              overload=raw.get('failedRuntime', {}).get('hostScheduleOverload'), cleanupExit=exit_receipt)
if raw['status'] == 'FAIL':
    window['retirement'] = 'Normal cleanup only; failed capture does not establish final PID/birth assertions or12negative controls.'
else:
    assert len(raw['negativeControls']) == 12
    assert len(raw['draws']['frames']) == 4200 and len(ledger['commits']) >= 4200
    assert raw['retirement']['checked'] > 0 and raw['retirement']['alive'] == []
    window['negativeControls'] = raw['negativeControls']
    window['retirement'] = raw['retirement']

for name in ['N08-POSE-SOURCE-REUSE.json', 'N08-POSE-DECODE-PHASES.json']:
    bind('docs/development/contracts/' + name)
bind(__file__)
out = Path(tempfile.mkdtemp(prefix='pose-source-progress-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
record = dict(identity='n08-pose-source-progress/1', status='SOURCE_POSE_REUSE_IMPLEMENTED_NATIVE_PARITY_VERIFIED', qualification='NOT_RUN',
              baseline=before_path, nativeParity=after_path, beforeTiming=before['summary'], afterTiming=after['summary'],
              originalAndAddedChecks=checks, builds=[studio_path, player_build_path], preservedTestFailure=failed_path,
              phaseGate=phase_gate, phaseTrace=trace_path, phaseStatistics=phase_stats, window=window,
              sourceSnapshots=substitutions, hashes=hashes,
              limitations=[
                  'Cache shares only immutable-source composition and node hierarchy matrices. All constraints, bone matrices, affine validation and ordered socket multiplication remain per actor. Tests compare each f64 bit with the frozen original algorithm.',
                  'Two600Tick current mixed runtime repetitions match all601canonical32actor hashes against two saved pre-change runs. Hashes use canonical JSON; bit-level guarantees come from differential Rust checks, not JSON signed-zero representation.',
                  'The native timing pairs are headless diagnostics, not an ordinary window or60Hz qualification. One complete-scene ordinary window is recorded separately with unchanged4200requirement and100ms protection.',
                  'One new differential fixture initially violated the existing clip epoch rule;61of62unit cases passed and one failed. Original oracle rejected that input. Corrected valid phases preserve all assertions; saved failure remainsFAIL.',
                  'Original cross-language neutral fixture ignore is preserved. N08qualification, numeric memory failure/heap privilege issue and user-deferred listening remain incomplete. No installation/publication.'
              ])
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = ROOT / 'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(ROOT).as_posix())
task['implementation']['status'] = record['status']
task['implementation']['completed'].append('普通共享动画库复用同源、同精确采样条件的约束前姿态与节点矩阵，保持每角色IK、骨骼矩阵、仿射校验及挂点乘法顺序；缓存限定32项/512KiB计费、资源所有者隔离且失败不入缓存。原算法逐浮点位对照和容量/失败/替换检查、动画63项通过及1项原忽略、运行时48项、会话20项和Player5项通过。两次600Tick当前mixed原生运行的全部601份32角色姿态与保存基线一致；当前普通完整窗口结果为'+raw['status']+'，详见绑定回执，未扩大为完整性能资格。')
task['implementation']['remaining'][0] = '以当前共享动画源复用实现继续完成原规模mixed4200普通窗口，保留100ms保护和实际失败；随后推进全部负载/DPI、重复、真实呈现/输入与持续档案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], window=window), ensure_ascii=True))
