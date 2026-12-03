"""Bind the query ownership fix and actual failed ordinary/diagnostic windows."""
import hashlib
import json
import math
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
hashes = {}
memo = {}


def bind(path, expected=None):
    p = (ROOT / path).resolve()
    value = memo.setdefault(p, hashlib.sha256(p.read_bytes()).hexdigest())
    assert expected is None or value == expected, str(p)
    hashes[str(p)] = value
    return p


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


def gate(path, status, count):
    result = read(path)
    assert result['status'] == status and result['changedInputs'] == result['skips'] == []
    assert len(result['cases']) == count
    if status == 'PASS':
        assert result['failures'] == [] and all(c['status'] == 'PASS' for c in result['cases'])
    else:
        assert result['failures'] and any(c['status'] == 'FAIL' for c in result['cases'])
    for p, h in {**result['hashes'], **result.get('artifactHashes', {})}.items():
        bind(p, h)
    return result


query_path = 'artifacts/engine-functional/N08/workspace-query-copy/run-YW5biW/result.json'
query = gate(query_path, 'PASS', 3)
details = query['cases'][0]['details']
assert details['beforeLargeClones'] == 2 and details['afterLargeClones'] == 1
assert details['drawables'] > 1100 and details['callerRuntimeAndMetadataIsolated']
assert all(r['concurrentLargeClones'] == 4 and r['independent'] for r in query['cases'][1]['details']['rows'])
assert query['cases'][2]['details']['closedOwnerRejected']

history_path = 'artifacts/engine-product/N08/query-copy-history-check.log'
history = bind(history_path).read_text(encoding='utf8')
for identity in ['H01', 'H02', 'H03', 'H04', 'H05', 'H06', 'H07']:
    assert '✔ ' + identity in history
for summary in ['tests 7', 'pass 7', 'fail 0', 'cancelled 0', 'skipped 0', 'todo 0']:
    assert summary in history
bind('scripts/engine/check-r17-history-snapshot-semantics.mjs')
bind('artifacts/engine-product/N08/query-copy-typecheck.log')
bind('tsconfig.json')
bind('package-lock.json')

windows = []
for gate_id, prepared_id, capture_id, ticks, draws in [
    ('YYDTPl', '4RcCQt', 'XWwHEV', 238, 157),
    ('Dk3E3m', 'heZoq0', 'HCEJQi', 41, 28),
]:
    receipt = f'artifacts/engine-functional/N08/studio-engine-profile-window/run-{gate_id}/result.json'
    gate(receipt, 'FAIL', 1)
    base = f'artifacts/engine-product/N08/studio-engine-profile-prepared-{prepared_id}'
    raw_path = base + '/capture-' + capture_id + '/result.json'
    raw = read(raw_path)
    assert raw['status'] == 'FAIL' and raw['qualification'] == 'NOT_RUN'
    assert raw['progress'] == dict(status='COLLECTING', frames=draws, nativeTick=ticks, runtimeStatus='paused')
    assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
    ledger = read(base + '/capture-' + capture_id + '/ledger.json')['report']
    assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
    assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
    assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == ticks
    build = read(base + '/prepared.json')
    assert build['profile']['objects'] == 1198 and build['profile']['total'] == 4200
    assert build['profile']['progressObserver'] == 'existing-runtime-store-scalars'
    for p, h in {**build['sourceHashes'], **build['artifactHashes'], **build['projectHashes']}.items():
        bind(p, h)
    values = sorted(c['simulationMs'] for c in ledger['commits'])
    windows.append(dict(receipt=receipt, raw=raw_path, commits=ticks, draws=draws,
                        overload=raw['failedRuntime']['hostScheduleOverload'], cleanupExit=raw['cleanupExit'],
                        simulation=dict(samples=len(values), p50Ms=values[math.ceil(len(values) * .5) - 1],
                                        p95Ms=values[math.ceil(len(values) * .95) - 1], maxMs=values[-1]),
                        retirement='Normal cleanup exit0 observed; failed collector did not reach final PID/birth assertions or12negative controls.'))

trace_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-heZoq0/capture-HCEJQi/query-trace.json'
trace = read(trace_path)
assert trace['dropped'] == 0
statistics = {}
for kind in sorted({r['kind'] for r in trace['rows']}):
    rows = [r for r in trace['rows'] if r['kind'] == kind]
    values = sorted(r['endMs'] - r['startMs'] for r in rows)
    assert min(values) >= 0
    statistics[kind] = dict(samples=len(values), p50Ms=values[math.ceil(len(values) * .5) - 1],
                            p95Ms=values[math.ceil(len(values) * .95) - 1], maxMs=values[-1])
for kind in ['worker-advance', 'worker-native-request', 'worker-projection', 'worker-pose-completion']:
    assert statistics[kind]['samples'] == 41
assert statistics['query-metadata-clone']['samples'] == 3
assert statistics['query-metadata-clone']['maxMs'] < 1  # Observation of this capture only, not a product budget.
assert statistics['scheduled-advance']['samples'] == statistics['schedule-ack']['samples'] == 40

failure_paths = [
    'artifacts/engine-product/N08/receive-trace-build.log',
    'artifacts/engine-product/N08/receive-trace-adapter-hA0zfV/before.mjs',
    'artifacts/engine-product/N08/receive-trace-build-corrected.log',
    'artifacts/engine-product/N08/studio-engine-profile-prepared-8nJMAe/prepare-at-failure.mjs',
]
for p in failure_paths:
    bind(p)
for name in ['N08-WORKSPACE-QUERY-COPY.json', 'N08-WORKER-RECEIVE-PHASES.json']:
    bind('docs/development/contracts/' + name)
bind(__file__)
out = Path(tempfile.mkdtemp(prefix='query-copy-progress-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
record = dict(identity='n08-query-copy-progress/1', status='QUERY_COPY_REUSE_IMPLEMENTED_WORKER_RECEIVE_PHASES_MEASURED',
              qualification='NOT_RUN', queryGate=query_path, history=dict(log=history_path, cases=7, passed=7, failed=0, skipped=0),
              checks=dict(typecheckExitCode=0, targetedLintExitCode=0), windows=windows,
              trace=trace_path, phases=statistics, preservedDiagnosticBuildFailures=failure_paths, hashes=hashes,
              limitations=[
                  'Single waiter reuses the runtime copy already detached by snapshot(); all metadata remains cloned. Concurrent waiters keep original full independent clones. No live borrowing or completed query cache.',
                  'Standard full mixed window still fails atTick238. Instrumented window fails atTick41. Timing trace changes diagnostic overhead; no before/after speedup inference or qualification from either incomplete capture.',
                  'Worker native request, projection, pose completion, advance and main receive/publish are inclusive wall times with overlaps, not additive CPU measurements. Worker timestamps converted using explicit timeOrigin offset.',
                  'Three observed metadata clones below1ms do not establish a general budget or eliminate the remaining full snapshot operation.',
                  'First diagnostic build failed from nested Windows path escaping; second failed an exact replacement uniqueness assertion. Both failure logs and source snapshots preserved; corrected isolated build succeeded.',
                  'N08-02 acceptance remains NOT_RUN. N08-01 numeric memory failure/heap privilege limitation and user-deferred N06 actual listening remain outstanding. No install/publication.'
              ])
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = ROOT / 'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(ROOT).as_posix())
task['implementation']['status'] = record['status']
task['implementation']['completed'].append('消除普通工作区单等待者查询对已独立运行时快照的第二次完整复制；真实当前SDK混合宿主3项检查及原始H01–H07语义、类型和定向lint通过，并发等待者、元数据隔离、外部文件新鲜度及关闭拒绝均保留。实际完整mixed窗口仍于Tick238/157draws过载；隔离Worker/接收分段诊断于Tick41/28draws过载，记录原生请求、投影、姿态完成及主进程接收，不据此宣称完整窗口或性能资格通过。')
task['implementation']['remaining'][0] = '依据已绑定的Worker原生请求、投影、姿态完成及主进程接收/发布阶段继续减少普通入口长尾；保持完整数值/身份校验、调用方隔离、有序提交及100ms保护，以原规模mixed4200窗口验证后推进所有负载/DPI、重复与持续档案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], phases=statistics), ensure_ascii=True))
