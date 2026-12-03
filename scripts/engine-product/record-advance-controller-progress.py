"""Bind actual compound-delivery coverage separately from window qualification."""
import hashlib
import json
import pathlib
import re
import sys
import tempfile

root = pathlib.Path.cwd()
load = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
prepared_path, capture_path, window_gate_path, player_path = map(pathlib.Path, sys.argv[1:])
contract_path = 'docs/development/contracts/N08-ADVANCE-CONTROLLER-DELIVERY.json'
contract = load(contract_path)
before = load(contract['before'])
frozen = {row['sha256']: row['snapshot'] for row in before['sources']}
frozen[before['runtime']['sha256']] = before['runtime']['snapshot']
first_test = 'artifacts/engine-product/N08/advance-controller-first-tests/check-delivery.mjs'
frozen[sha(first_test)] = first_test
json_comparison = 'artifacts/engine-product/N08/advance-controller-json-comparison/check-delivery.mjs'
frozen[sha(json_comparison)] = json_comparison
hashes, substitutions = {}, []

def bind(path, expected=None):
    path = str(path)
    if expected is not None and sha(path) != expected:
        replacement = frozen.get(expected)
        assert replacement, path
        substitutions.append(dict(source=path, snapshot=replacement, sha256=expected))
        path = replacement
    actual = sha(path)
    assert expected is None or expected == actual, path
    hashes[path] = actual

def gate(path, statuses):
    report = load(path)
    assert report['changedInputs'] == report['skips'] == []
    assert [c['status'] for c in report['cases']] == statuses
    assert len(report['failures']) == statuses.count('FAIL')
    assert report['status'] == ('FAIL' if 'FAIL' in statuses else 'PASS')
    for p, h in {**report['hashes'], **report.get('artifactHashes', {})}.items(): bind(p, h)
    bind(path)
    return report

delivery_path = 'artifacts/engine-functional/N08/advance-controller-delivery/run-o6QhiR/result.json'
delivery = gate(delivery_path, ['PASS'] * 3)
assert delivery['cases'][0]['details']['completePhysicsSaveEqual']
assert delivery['cases'][0]['details']['ticks'] == 64
assert all(row['combined'] == 1 and row['separate'] == 2 for row in delivery['cases'][1]['details']['rows'])
assert delivery['cases'][2]['details']['rejected'] == 11
gate('artifacts/engine-functional/N08/advance-controller-delivery/run-OgCuHz/result.json', ['FAIL', 'PASS', 'PASS'])
gate('artifacts/engine-functional/N08/advance-controller-delivery/run-yC6NdP/result.json', ['PASS'] * 3)
process_path = 'artifacts/engine-functional/N08/advance-controller-process/run-GZO164/result.json'
gate(process_path, ['PASS'])
publication_path = 'artifacts/engine-functional/N08/stable-animation-delivery/run-ZXotYE/result.json'
gate(publication_path, ['PASS'])
gate('artifacts/r10-architecture/P64-02/run-AlwryA/result.json', ['PASS'] * 3)
gate('artifacts/r10-architecture/P68-01/run-9sJCN2/result.json', ['PASS'] * 4)

runtime_path = 'artifacts/engine-product/N08/studio-commit-clock-build-iYdW13/result.json'
for path in [runtime_path, player_path]:
    report = load(path)
    assert report['status'] == 'PASS' and report['changedInputs'] == []
    assert all(row['status'] == 'PASS' and row['exit'] == 0 for row in report['runs'])
    for p, h in {**report['hashes'], **report['binaries']}.items(): bind(p, h)
    for row in report['runs']: bind(row['log'], row['logHash'])
    bind(path)
assert len(load(runtime_path)['runs'][0]['cases']) == 20
assert load(player_path)['runs'][0]['coverage']['passed'] == 5
rust_logs = {}
for name, count in [('pose-regression', 10), ('process-regression', None)]:
    path = f'artifacts/engine-product/N08/advance-controller-{name}.log'
    content = pathlib.Path(path).read_text(encoding='utf8')
    cases = re.findall(r'^test (\S+) \.\.\. (\S+)$', content, re.M)
    assert cases and all(status == 'ok' for _, status in cases)
    assert count is None or len(cases) == count
    assert f'test result: ok. {len(cases)} passed; 0 failed; 0 ignored;' in content
    rust_logs[name] = dict(path=path, cases=cases)
    bind(path)

prepared = load(prepared_path)
assert prepared['profile']['objects'] == 1198 and prepared['profile']['total'] == 4200
assert not any(prepared['profile'].get(k) for k in ['scheduleTimeline', 'queryTrace', 'presentationPhases'])
for p, h in {**prepared['sourceHashes'], **prepared['artifactHashes'], **prepared['projectHashes']}.items(): bind(p, h)
raw = load(capture_path)
window = gate(window_gate_path, [raw['status']])
ledger_path = capture_path.parent / 'ledger.json'
ledger = load(ledger_path)['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits'])
exit_receipt = raw.get('exit', raw.get('cleanupExit'))
assert exit_receipt == dict(code=0, signal=None) and not raw.get('forcedCleanup')
if raw['status'] == 'PASS':
    assert raw['progress']['frames'] == 4200 and len(ledger['commits']) >= 4200
    assert len(raw['negativeControls']) == 12
else:
    assert raw['status'] == 'FAIL' and raw['failedRuntime']['hostScheduleOverload']

for name in ['typecheck-final', 'oxlint-final']:
    path = f'artifacts/engine-product/N08/advance-controller-{name}.log'
    assert 'error ' not in pathlib.Path(path).read_text(encoding='utf8').lower()
    bind(path)
for p in [__file__, contract_path, contract['before'], prepared_path, capture_path, ledger_path,
          'artifacts/engine-product/N08/advance-controller-first-tests/advance_controller_tests.rs',
          'artifacts/engine-product/N08/advance-controller-first-tests/rust-tests.log',
          'artifacts/engine-product/N08/advance-controller-lint.log',
          'artifacts/engine-product/N08/advance-controller-oxlint.log', *frozen.values()]: bind(p)
for p in capture_path.parent.glob('*.png'): bind(p)
window_summary = dict(status=raw['status'], raw=str(capture_path), gate=str(window_gate_path), progress=raw['progress'],
                      commits=len(ledger['commits']), normalExit=exit_receipt,
                      overload=raw.get('failedRuntime', {}).get('hostScheduleOverload'),
                      measurement=raw.get('measurement'), finalPidAndNegativeControls='PASSED' if raw['status'] == 'PASS' else 'NOT_REACHED')
record = dict(identity='n08-advance-controller-progress/1', status='COMPOUND_COMMIT_AND_CONTROLLER_DELIVERY_IMPLEMENTED', qualification='NOT_RUN',
              before=contract['before'], delivery=delivery_path, process=process_path, publication=publication_path, rust=rust_logs,
              builds=[runtime_path, str(player_path)], window=window_summary, hashes=hashes, sourceSubstitutions=substitutions,
              correctedTestFailures='Initial Rust and Worker comparisons used component-only checkpoint on physical fixtures and correctly rejected SDK_PHYSICS_SAVE_UNAVAILABLE. Replaced test capture with complete solver persistence; product refusal unchanged. Strengthened session-identity normalization from JSON roundtrip to structuredClone so final comparison retains ArrayBuffer bytes, typed arrays and signed zero; all3cases pass again. Intermediate sources/receipts retained. Initial ESLint invocation used an unavailable configuration; repository oxlint then found one unbound-method test warning, resolved with explicit .call(this) justification.',
              limitations=['One native request replaces two per ordinary full-controller Tick; exact work and value equality do not establish comparative timing or full performance qualification.',
                           'Postcommit presentation failures retain the commit receipt and invalidate/dispose the host session. This does not establish solver rollback or external-I/O rollback.',
                           'Original memory failure/admin terminal wait, user-deferred listening, historical ownership failures and all load/DPI/repeat/GPU/presentation/input/long-run requirements remain.'])
out = pathlib.Path(tempfile.mkdtemp(prefix='advance-controller-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = load(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['status'] = record['status']
task['implementation']['completed'].append(f'普通全控制器入口采用有版本的内部 advance_controller 请求，原生提交后从已提交矩阵缓存取得32角色姿态；每Tick原生请求2→1，保留完整回执、完整数值校验和失败会话边界。32角色180Tick完整物理/姿态对照、真实Worker64Tick画面/音频/UI/完整物理存档、11回执负例及真实编码失败重试通过；原10姿态、20会话、5Player提交账本和架构/类型/lint通过。当前原规模窗口{raw["status"]}：{len(ledger["commits"])}原生提交、{raw["progress"]["frames"]}绘制，完整账本零遗漏并正常退出；完整性能验收仍NOT_RUN。')
task['implementation']['remaining'][0] = '继续合并提交与姿态交付后的普通窗口完整帧、吞吐尾部与资格矩阵；当前窗口结果见最新证据，不把请求次数下降等同速度或完成验收。保持60Hz与100ms保护，完成全部负载/DPI/三次重复/真实呈现/输入/持续档案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], window=window_summary), ensure_ascii=True))
