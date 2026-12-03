"""Bind exact projection work, retained regressions and the separate window failure."""
import hashlib
import json
import pathlib
import tempfile

root = pathlib.Path.cwd()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract_path = 'docs/development/contracts/N08-STABLE-ANIMATION-PROJECTION.json'
contract = load(contract_path)
before = load(contract['before'])
frozen = {row['sha256']: row['snapshot'] for row in before['sources']}
first_source = 'artifacts/engine-product/N08/stable-animation-first-validation/native-render-projection.ts'
frozen[sha(first_source)] = first_source
hashes, substitutions = {}, []

def bind(p, expected=None):
    p = str(p)
    if expected is not None and sha(p) != expected:
        replacement = frozen.get(expected)
        assert replacement, p
        substitutions.append(dict(source=p, snapshot=replacement, sha256=expected))
        p = replacement
    actual = sha(p)
    assert expected is None or actual == expected, p
    hashes[p] = actual

def gate(path, count, status='PASS'):
    report = load(path)
    assert report['status'] == status and report['changedInputs'] == report['skips'] == []
    assert len(report['cases']) == count and all(row['status'] == status for row in report['cases'])
    assert len(report['failures']) == (0 if status == 'PASS' else 1)
    for p, h in {**report['hashes'], **report['artifactHashes']}.items(): bind(p, h)
    bind(path)
    return report

checks = [
    ('artifacts/engine-functional/N08/stable-animation-projection/run-ub6TXM/result.json', 3),
    ('artifacts/engine-functional/R15/point-light-world-projection/run-1KSBHt/result.json', 3),
    ('artifacts/engine-functional/N08/worker-controller-layout/run-uS7CS9/result.json', 4),
    ('artifacts/engine-functional/R15/worker-wire-buffer-ownership/run-rSsrGw/result.json', 3),
    ('artifacts/engine-functional/N08/stable-animation-original-clocks/run-Mi9Hiq/result.json', 1),
]
reports = [gate(p, count) for p, count in checks]
work = reports[0]['cases'][0]['details']
assert work['convertedBefore'] == work['unchangedEntriesOmitted'] == 4096 and work['convertedAfter'] == 0
assert reports[0]['cases'][1]['details']['changedCases'] == 13
assert reports[0]['cases'][2]['details']['rejected'] == 6
assert reports[-1]['cases'][0]['details']['nativeTicks'] == 60
probe = load(before['probe'])
assert len(probe['rows']) == 33 and all(row['changed'] == row['equalEntries'] == 128 and row['changedBytes'] == 146504 for row in probe['rows'][1:])
for p, h in probe['hashes'].items(): bind(p, h)
# Keep the first successful semantic run and its failed TypeScript validation.
gate('artifacts/engine-functional/N08/stable-animation-projection/run-RZIDSG/result.json', 3)
folder = root / 'artifacts/engine-product/N08/studio-engine-profile-prepared-XapfnH'
prepared = load(folder / 'prepared.json')
assert prepared['profile']['objects'] == 1198 and prepared['profile']['total'] == 4200
assert not any(prepared['profile'].get(k) for k in ['scheduleTimeline', 'queryTrace', 'presentationPhases'])
for p, h in {**prepared['sourceHashes'], **prepared['artifactHashes'], **prepared['projectHashes']}.items(): bind(p, h)
window_gate = 'artifacts/engine-functional/N08/studio-engine-profile-window/run-x2qHv0/result.json'
gate(window_gate, 1, 'FAIL')
raw_path = folder / 'capture-QoZUx7/result.json'
raw = load(raw_path)
ledger_path = raw_path.parent / 'ledger.json'
ledger = load(ledger_path)['report']
assert raw['status'] == 'FAIL' and raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
assert raw['progress']['nativeTick'] == 3351 and raw['progress']['frames'] == 2276
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == 3351
typecheck = 'artifacts/engine-product/N08/stable-animation-typecheck-final.log'
assert 'error TS' not in pathlib.Path(typecheck).read_text(encoding='utf8')
logs = [typecheck, 'artifacts/engine-product/N08/stable-animation-first-validation/typecheck.log',
        'artifacts/engine-product/N08/stable-animation-lint.log',
        'artifacts/engine-product/N08/stable-animation-original-clocks-lint.log']
for path in logs[2:]: assert ': error ' not in pathlib.Path(path).read_text(encoding='utf8')
for p in [__file__, contract_path, contract['before'], before['probe'], first_source, folder / 'prepared.json', raw_path, ledger_path, raw_path.parent / 'failure.png', *logs]: bind(p)
window = dict(gate=window_gate, raw=str(raw_path), status='FAIL', nativeTicks=3351, draws=2276,
              overload=raw['failedRuntime']['hostScheduleOverload'], completeLedger=True, normalCleanup=True,
              finalPidBirthAndTwelveNegativeControls='NOT_REACHED')
record = dict(identity='n08-stable-animation-progress/1', status='STABLE_ANIMATION_PROJECTION_IMPLEMENTED_EXACT_WORK_VERIFIED',
              qualification='NOT_RUN', before=contract['before'], checks=checks, exactWork=work, window=window,
              firstValidation='Semantic3/3 passed; TypeScript union narrowing failed, preserved and then fixed. Final typecheck and targeted lint passed.',
              visualInspection='Actual failure.png inspected: complete grid, blue animated parts and Combined3350, paused at3351; no missing-scene or resource-error placeholder.',
              hashes=hashes, sourceSubstitutions=substitutions,
              limitations=['Every dirty clock still receives complete existing admission; current pose packets remain independent. No numeric/world/SDK semantics, capacity, workload or scheduler threshold changed.',
                           '4096 omitted conversions and146504JSONbytes per tick are exact work/representation measures, not timing or V8 allocation measurements.',
                           'This ordinary window still failed at101.912350ms debt. A later overload tick than previous windows does not establish a stable speedup or qualify performance.',
                           'All load/DPI/repeat/full-frame/presentation/input/long-run acceptance remains incomplete. Hearing deferred; heap tracing awaits an actual elevated terminal.'])
out = pathlib.Path(tempfile.mkdtemp(prefix='stable-animation-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = load(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['status'] = record['status']
task['implementation']['completed'].append('修复真实混合场景每Tick重建128个值相同绘制项的问题；保留完整动画准入和独立姿态更新，32个真实Tick的4096次重复转换降为0且完整输出等值。新增及原投影/Worker/时钟回归14项通过，含3个新建SDK项目60Tick的暂停、恢复、跳转、倍速和保存加载；类型及定向lint通过。原规模窗口在Tick3351/2276次绘制因101.912350ms积压暂停，完整日志及正常清理保留，性能验收仍未通过。')
task['implementation']['remaining'][0] = '继续静态动画绘制项复用后的完整帧与调度积压整改；以当前源码和实际窗口定位剩余CPU/接收间隔，完成全部负载/DPI/三次重复/真实呈现/输入/持续档案，保持60Hz与100ms保护，不将精确工作减少当作性能资格。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], cases=14, window=window), ensure_ascii=True))
