"""Keep exact private admission work separate from historical and window failures."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract_path = 'docs/development/contracts/N08-PUBLICATION-MEMBERSHIP-REUSE.json'
contract = load(contract_path)
before = load(contract['before'])
frozen = {row['sha256']: row['snapshot'] for row in before['sources']}
for path in ['artifacts/engine-product/N08/publication-membership-first-candidate/native-runtime-publication.ts',
             'artifacts/engine-product/N08/publication-membership-first-candidate/check.mjs',
             'artifacts/engine-product/N08/publication-membership-prelint/check.mjs']:
    frozen[sha(path)] = path
hashes, substitutions = {}, []

def bind(p, expected=None, snapshot=None):
    p = str(p)
    if expected is not None and sha(p) != expected:
        replacement = snapshot or frozen.get(expected)
        assert replacement, p
        substitutions.append(dict(source=p, snapshot=str(replacement), sha256=expected))
        p = str(replacement)
    actual = sha(p)
    assert expected is None or actual == expected, p
    hashes[p] = actual

def gate(path, expected):
    report = load(path)
    assert report['changedInputs'] == report['skips'] == []
    assert [row['status'] for row in report['cases']] == expected
    assert len(report['failures']) == expected.count('FAIL')
    assert report['status'] == ('FAIL' if 'FAIL' in expected else 'PASS')
    for p, h in {**report['hashes'], **report['artifactHashes']}.items():
        snapshot = report['sourceSnapshots'].get(p)
        bind(p, h, pathlib.Path(path).parent / snapshot if snapshot else None)
    bind(path)
    return report

baseline_path = 'artifacts/engine-functional/N08/publication-membership-baseline/run-hDxjI5/result.json'
gate(baseline_path, ['PASS'] * 3)
check_path = 'artifacts/engine-functional/N08/publication-membership-reuse/run-ZaBT5E/result.json'
check = gate(check_path, ['PASS'] * 3)
work = check['cases'][0]['details']
assert work['totals'] == [dict(baseIds=37312, memberships=128), dict(baseIds=1166, memberships=4)]
assert check['cases'][1]['details']['rejected'] == 11
delta_path = 'artifacts/engine-functional/R15/studio-render-publication-delta/run-Pm1LKv/result.json'
delta = gate(delta_path, ['PASS'])
assert delta['cases'][0]['details']['actualTicks'] == 96 and delta['cases'][0]['details']['negativeCandidates'] == 768
ownership_path = 'artifacts/engine-functional/R18/render-transfer-ownership/run-Ah8QRR/result.json'
ownership = gate(ownership_path, ['FAIL', 'PASS', 'PASS', 'FAIL', 'PASS'])
ownership_baseline_path = 'artifacts/engine-product/N08/publication-membership-ownership-baseline-ENjoXS/result.json'
ownership_baseline = load(ownership_baseline_path)
assert ownership_baseline['status'] == 'SAME_TWO_FAILURES_REPRODUCED_BEFORE_CHANGE'
gate(ownership_baseline['report'], ['FAIL', 'PASS', 'PASS', 'FAIL', 'PASS'])
for p, h in ownership_baseline['hashes'].items(): bind(p, h)
refresh_path = 'artifacts/r10-publication-refresh-ownership-v1/run-IsNAGZ/result.json'
refresh = load(refresh_path)
assert refresh['status'] == 'PASS' and len(refresh['rows']) == 3
for p, h in refresh['hashes'].items(): bind(p, h)
folder = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-YWN5lH'
prepared = load(folder / 'prepared.json')
assert prepared['profile']['objects'] == 1198 and prepared['profile']['total'] == 4200
assert not any(prepared['profile'].get(k) for k in ['scheduleTimeline', 'queryTrace', 'presentationPhases'])
for p, h in {**prepared['sourceHashes'], **prepared['artifactHashes'], **prepared['projectHashes']}.items(): bind(p, h)
window_gate = 'artifacts/engine-functional/N08/studio-engine-profile-window/run-bquiE4/result.json'
gate(window_gate, ['FAIL'])
raw_path = folder / 'capture-1eGpSG/result.json'
raw = load(raw_path)
ledger_path = raw_path.parent / 'ledger.json'
ledger = load(ledger_path)['report']
assert raw['status'] == 'FAIL' and raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
assert raw['progress']['nativeTick'] == 278 and raw['progress']['frames'] == 202
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == 278
for path in ['artifacts/engine-product/N08/publication-membership-typecheck.log',
             'artifacts/engine-product/N08/publication-membership-lint-final.log',
             'artifacts/engine-product/N08/publication-membership-baseline-helper-lint.log']:
    assert 'error ' not in pathlib.Path(path).read_text(encoding='utf8'); bind(path)
# Preserve intermediate successful receipts and their exact sources, without
# claiming their earlier negative coverage established final proof correctness.
gate('artifacts/engine-functional/N08/publication-membership-reuse/run-Xu9zEp/result.json', ['PASS'] * 3)
gate('artifacts/engine-functional/N08/publication-membership-reuse/run-QSKZ05/result.json', ['PASS'] * 3)
for p in [__file__, contract_path, contract['before'], ownership_baseline_path, refresh_path, folder / 'prepared.json', raw_path, ledger_path,
          raw_path.parent / 'failure.png', 'artifacts/engine-product/N08/publication-membership-prelint/lint.log',
          'artifacts/engine-product/N08/publication-membership-ownership-baseline.log', *frozen.values()]: bind(p)
window = dict(gate=window_gate, raw=str(raw_path), status='FAIL', nativeTicks=278, draws=202,
              overload=raw['failedRuntime']['hostScheduleOverload'], completeLedger=True, normalCleanup=True,
              finalPidBirthAndTwelveNegativeControls='NOT_REACHED')
record = dict(identity='n08-publication-membership-progress/1', status='PRIVATE_UNCHANGED_MEMBERSHIP_REUSE_IMPLEMENTED_EXACT_WORK_VERIFIED',
              qualification='NOT_RUN', before=contract['before'], baseline=baseline_path, check=check_path, exactWork=work,
              originalDelta=delta_path, originalRefresh=refresh_path, originalOwnership=dict(current=ownership_path, before=ownership_baseline_path, passed=3, failed=2, unchangedAssertions=True),
              validation='3new cases+1original96tick delta case+3of5ownership cases pass; original refresh3repetitions pass. Two ownership failures reproduce before change. Final typecheck/targeted lint pass.',
              window=window, visualInspection='Actual failure.png inspected: full mesh grid/blue actors/Combined277 and paused state, no missing-resource placeholder.',
              intermediateCorrections='First candidate recorded the proof too early; inspection moved registration after complete membership checks and strengthened retry-of-invalid-base assertions. Initial3passes did not prove this case. Test-local lint names fixed. Original baseline helper first failed esbuild Unicode regex compilation; corrected without changing original test assertions.',
              hashes=hashes, sourceSubstitutions=substitutions, limitations=[
                  'Private deeply immutable arrays reuse only complete previous membership proof for empty unchanged deltas. Dirty/order/generic data, every identity and full controller numeric validation remain unchanged; no strong retained membership Set.',
                  'Exact37312→1166IDvisits and128→4Sets are work counts, not timings. Current window failed earlier than the preceding candidate; neither direction establishes comparative performance. Full acceptance is still NOT_RUN.',
                  'Historical stream identity rejection and126/128publication count failures remain explicit, reproduced under frozen pre-change code. No assertions removed or lowered.',
                  'Original memory failure/admin heap wait, user-deferred listening and all load/DPI/repeat/GPU/presentation/input/long-run requirements remain.'])
out = pathlib.Path(tempfile.mkdtemp(prefix='publication-membership-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = load(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['status'] = record['status']
task['implementation']['completed'].append('私有发布空增量复用已完整校验且深度不可变的基础数组成员证明；真实Worker32Tick保持完整值一致，基础ID扫描37312→1166、成员集合构建128→4，无新增强持有集合。新增3项、原96Tick/768负例发布增量及刷新3轮通过，类型和定向lint通过；原所有权套件3/5通过，两处历史身份/126对128失败已用修改前源码原样复现并保留。原规模窗口Tick278/202绘制因105.009041ms积压暂停，正常清理，不能计为性能验收。')
task['implementation']['remaining'][0] = '继续私有成员证明复用后的普通窗口调度积压及完整帧整改；原规模当前仍Tick278失败，核实主线程事件循环/发布/实际提交延迟原因，避免仅靠零散工作计数推断性能。保持60Hz与100ms保护，并完成全部负载/DPI/三次重复/真实呈现/输入/持续档案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], window=window), ensure_ascii=True))
