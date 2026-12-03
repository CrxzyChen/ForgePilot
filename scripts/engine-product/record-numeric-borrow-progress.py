"""Record exact matrix reuse and the separate ordinary-window outcome."""
import hashlib
import json
import math
import pathlib
import sys
import tempfile

ROOT = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
contract_path = 'docs/development/contracts/N08-PRIVATE-NUMERIC-MATRIX-BORROW.json'
contract = read(contract_path)
before = read(contract['before'])
substitutions = {str((ROOT / r['source']).resolve()).lower(): r for r in before['sources']}
probe_path = 'artifacts/engine-product/N08/transfer-walk-probe-ooYXaq/result.json'
probe = read(probe_path)
probe_source = ROOT / 'scripts/engine-product/probe-transfer-owned-walk.mjs'
substitutions[str(probe_source.resolve()).lower()] = dict(snapshot='artifacts/engine-product/N08/transfer-walk-probe-ooYXaq/probe-at-run.mjs', sha256=probe['hashes'][str(probe_source)])
hashes = {}


def bind(path, expected=None):
    path = str(path)
    actual = sha(path)
    if expected is not None and actual != expected:
        row = substitutions.get(str(pathlib.Path(path).resolve()).lower())
        assert row and row['sha256'] == expected, path
        path = row['snapshot']
        actual = sha(path)
    assert expected is None or actual == expected, path
    hashes[path] = actual


def gate(path, status, count):
    result = read(path)
    assert result['status'] == status and result['changedInputs'] == [] and result['skips'] == []
    assert len(result['cases']) == count and all(c['status'] == status for c in result['cases'])
    assert len(result['failures']) == (0 if status == 'PASS' else 1)
    for p, h in {**result['hashes'], **result['artifactHashes']}.items():
        bind(p, h)
    bind(path)
    return result


checks = [
    ('artifacts/engine-functional/N08/private-numeric-matrix-borrow/run-vxFoTb/result.json', 3),
    ('artifacts/engine-functional/R18/frame-matrix-borrow/run-zwxfqO/result.json', 3),
    ('artifacts/engine-functional/R15/studio-numeric-cache/run-FDkTfp/result.json', 2),
    ('artifacts/engine-functional/R18/projected-frustum/run-tO7qYl/result.json', 3),
    ('artifacts/engine-functional/R15/studio-matrix-output/run-aUrQv7/result.json', 1),
]
results = [gate(path, 'PASS', count) for path, count in checks]
copies = results[0]['cases'][0]['details']['results']
assert [(r['drawables'], r['slices']) for r in copies] == [(1152, 8064), (1152, 1152)]
assert all(r['resolutions'] == 6912 and r['frames'] == 6 and r['consumers'] == 8 for r in copies)
for p, h in probe['hashes'].items():
    bind(p, h)
assert probe['status'] == 'MEASURED_CANDIDATE_NOT_IMPLEMENTED' and len(probe['rows']) == 10
for i in range(5):
    pair = {r['name']: r for r in probe['rows'] if r['pass'] == i}
    assert pair['candidate']['p50Ms'] > pair['before']['p50Ms']
bind(probe_path)

phase_gate = 'artifacts/engine-functional/N08/studio-presentation-phases/run-eJCfJF/result.json'
gate(phase_gate, 'PASS', 1)
phase_raw = 'artifacts/engine-product/N08/studio-engine-profile-prepared-HfVyK0/capture-kDGP45/result.json'
phase_runtime = read(phase_raw)
assert phase_runtime['profileRuntime']['status'] == 'paused'
assert phase_runtime['profileRuntime']['hostScheduleOverload']['tick'] == 264
assert phase_runtime['retirement']['alive'] == [] and phase_runtime['exit'] == dict(code=0, signal=None)
phase_path = before['phase']
phases = read(phase_path)
assert len(phases['rows']) == 128


def stats(values):
    values = sorted(values)
    assert all(math.isfinite(v) and v >= 0 for v in values)
    return dict(samples=len(values), p50Ms=values[(len(values)-1)//2], p95Ms=values[math.ceil(len(values)*.95)-1], maxMs=values[-1])


phase_stats = {k: stats([r[k] for r in phases['rows']]) for k in ['elapsedMs', 'waitMs']}
phase_stats['phases'] = {k: stats([r['phases'].get(k, 0) for r in phases['rows']]) for k in sorted({k for r in phases['rows'] for k in r['phases']})}
phase_stats['subcosts'] = {k: stats([r['subcosts'].get(k, 0) for r in phases['rows']]) for k in sorted({k for r in phases['rows'] for k in r['subcosts']})}

window_gate, raw_path = sys.argv[1:]
raw = read(raw_path)
assert raw['status'] in ['PASS', 'FAIL']
gate(window_gate, raw['status'], 1)
prepared_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-vgqKMi/prepared.json'
prepared = read(prepared_path)
assert prepared['profile']['objects'] == 1198 and prepared['profile']['total'] == 4200
assert not prepared['profile'].get('presentationPhases') and not prepared['profile'].get('queryTrace')
for p, h in {**prepared['sourceHashes'], **prepared['artifactHashes'], **prepared['projectHashes']}.items():
    bind(p, h)
exit_receipt = raw.get('exit') if raw['status'] == 'PASS' else raw.get('cleanupExit')
assert exit_receipt == dict(code=0, signal=None) and not raw.get('forcedCleanup')
ledger_path = str(pathlib.Path(raw_path).parent / 'ledger.json')
ledger = read(ledger_path)['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
assert len(ledger['commits']) == len(ledger['completionClock']['commits'])
window = dict(receipt=window_gate, raw=raw_path, status=raw['status'], commits=len(ledger['commits']),
              progress=raw.get('progress'), measurement=raw.get('measurement'), overload=raw.get('failedRuntime', {}).get('hostScheduleOverload'), exit=exit_receipt)
if raw['status'] == 'PASS':
    assert len(raw['draws']['frames']) == 4200 and len(raw['negativeControls']) == 12
    assert raw['retirement']['checked'] > 0 and raw['retirement']['alive'] == []
    window.update(retirement=raw['retirement'], negativeControls=raw['negativeControls'])
else:
    window['retirement'] = 'Normal cleanup only; failed window does not establish final PID/birth checks or12negative controls.'
for path in [contract_path, contract['before'], phase_raw, phase_path, prepared_path, raw_path, ledger_path, __file__,
             'docs/development/contracts/N08-PRESENTATION-PHASES.json',
             'artifacts/engine-product/N08/numeric-borrow-typecheck.log',
             'artifacts/engine-product/N08/numeric-borrow-lint.log',
             'artifacts/engine-product/N08/numeric-borrow-lint-corrected.log',
             'artifacts/engine-product/N08/numeric-borrow-check-before-lint.mjs']:
    bind(path)
out = pathlib.Path(tempfile.mkdtemp(prefix='numeric-borrow-progress-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
record = dict(identity='n08-private-numeric-matrix-borrow-progress/1', status='PRIVATE_NUMERIC_BORROW_IMPLEMENTED_EXACT_WORK_VERIFIED',
              qualification='NOT_RUN', before=contract['before'], checks=checks, copyWork=copies, phaseGate=phase_gate,
              phaseOutcome='CAPTURE_COMPLETE_RUNTIME_OVERLOAD_AT264', phaseStatistics=phase_stats,
              rejectedCandidate=probe_path, rejection='Own-key traversal candidate median was slower in every one of five alternating current full-payload pairs; not applied to product.',
              window=window, sourceSnapshots=list(substitutions.values()), hashes=hashes,
              limitations=[
                  'Private numeric rows may be borrowed only by proven private renderer data and read-only consumers. Generic outputs and unproven resolver scratch still copy; original numeric keys, errors, capacities and generation cleanup remain.',
                  'Exact six-frame/eight-consumer work checks remove6912redundant16-float slices in current1152drawable data. Counts are not window timing or full-frame acceptance.',
                  'CPU phases exclude suspended time; waitMs includes scheduler delay and validation transaction wait, not GPU elapsed time. Instrumented phase run overloaded at264; capturePASS is not runtime-performancePASS.',
                  'Initial lint found two issues in new diagnostic scripts; exact old sources/logs are retained and corrected checks pass. Original assertion suites were not weakened.',
                  'N08whole qualification, prior failures, administrator-terminal requirement and user-deferred listening remain incomplete. No installation/publication.'
              ])
out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = ROOT / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(ROOT).as_posix())
task['implementation']['status'] = record['status']
task['implementation']['completed'].append('普通WebGL渲染接入已证明私有的数值矩阵只读借用，保持泛型复制/逐值比较/容量/失效与输入隔离；1152实际矩阵、6帧×8消费者对照中slice8064→1152、数值一致，新增3项及原矩阵/视锥9项通过。同步准备/异步等待128行诊断在Tick264超载，保留失败；另一遍历候选五轮中位数均更慢，未接入。当前原规模4200窗口结果为'+raw['status']+'，未扩展为完整帧资格。')
task['implementation']['remaining'][0] = '继续当前矩阵借用普通窗口及完整帧成本整改；保留阶段诊断Tick264超载与所有原失败，验证收益后完成全部负载/DPI/三次重复/真实呈现/输入/持续档案。原100ms保护、输出校验和预算不变。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], window=window), ensure_ascii=True))
