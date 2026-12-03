"""Record current ownership reuse and the still-failed ordinary load window."""
import hashlib
import json
import math
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
hashes = {}
memo = {}
substitutions = []
snapshots = [
    'artifacts/engine-product/N08/viewport-owned-before-zta9v_4u/viewport-resource-targets.ts',
    'artifacts/engine-product/N08/transferred-charge-before-tygott2g/runtime-publication-charge.ts',
    'artifacts/engine-functional/N08/viewport-owned-targets/run-ktjGpW/check-at-failure.mjs',
    'artifacts/engine-product/N08/studio-engine-profile-prepared-O20aOW/prepare-query-only.mjs',
]


def sha(p):
    if p not in memo:
        memo[p] = hashlib.sha256(p.read_bytes()).hexdigest()
    return memo[p]


def bind(path, expected=None):
    p = (ROOT / path).resolve()
    if expected is not None and sha(p) != expected:
        matches = [(ROOT / s).resolve() for s in snapshots if sha((ROOT / s).resolve()) == expected]
        assert len(matches) == 1, str(p)
        substitutions.append(dict(source=str(p), snapshot=str(matches[0]), sha256=expected))
        p = matches[0]
    value = sha(p)
    assert expected is None or value == expected, str(p)
    hashes[str(p)] = value
    return p


def read(p):
    return json.loads(bind(p).read_text(encoding='utf8'))


def gate(p, status, count):
    r = read(p)
    assert r['status'] == status and r['changedInputs'] == r['skips'] == []
    assert len(r['cases']) == count
    if status == 'PASS':
        assert r['failures'] == [] and all(c['status'] == 'PASS' for c in r['cases'])
    else:
        assert r['failures'] and any(c['status'] == 'FAIL' for c in r['cases'])
    for name, h in {**r['hashes'], **r.get('artifactHashes', {})}.items():
        bind(name, h)
    return r


checks = [
    ('artifacts/engine-functional/N08/viewport-owned-targets/run-vk7bkp/result.json', 2),
    ('artifacts/engine-functional/R18/viewport-target-single-pass/run-qnLgCW/result.json', 2),
    ('artifacts/engine-functional/R16/render-payload-ownership/run-0jRn0I/result.json', 4),
    ('artifacts/engine-functional/N08/transferred-charge/run-JBVx8Z/result.json', 2),
    ('artifacts/engine-functional/N08/publication-charge-allocation/run-LzoD2a/result.json', 2),
    ('artifacts/r10-architecture/P68-01/run-thL93L/result.json', 4),
]
results = [gate(path, 'PASS', count) for path, count in checks]
assert results[0]['cases'][0]['details']['oldOwnKeyVisits'] == 25610
assert results[0]['cases'][0]['details']['newOwnKeyVisits'] == 0
assert results[3]['cases'][0]['details']['oldReads'] == 117760
assert results[3]['cases'][0]['details']['newReads'] == 0
port_path = 'artifacts/engine-product/N02/port-bounds-O5t1n7/result.json'
port = read(port_path)
assert port['status'] == 'PASS' and len(port['cases']) == 9 and all(c['status'] == 'PASS' for c in port['cases'])
for p, h in port['hashes'].items():
    bind(p, h)
failed_test = 'artifacts/engine-functional/N08/viewport-owned-targets/run-ktjGpW/result.json'
test = gate(failed_test, 'FAIL', 2)
assert test['cases'][0]['status'] == 'PASS' and 'Missing expected exception' in test['cases'][1]['error']

attempts = [
    ('rVErMC', 'XkLPXg', 'GJ2l4l', 238, 165),
    ('g8fXrt', 'fqan6j', 'yi4eYa', 260, 191),
    ('8eZqGG', 'O20aOW', '1e8tq9', 150, 108),
    ('QdBOLl', 'PdtDEI', 'IB5mvu', 250, 170),
]
windows = []
for identity, prepared, capture, ticks, frames in attempts:
    path = f'artifacts/engine-functional/N08/studio-engine-profile-window/run-{identity}/result.json'
    gate(path, 'FAIL', 1)
    root = f'artifacts/engine-product/N08/studio-engine-profile-prepared-{prepared}'
    raw_path = root + '/capture-' + capture + '/result.json'
    raw = read(raw_path)
    assert raw['status'] == 'FAIL' and raw['qualification'] == 'NOT_RUN'
    assert raw['progress'] == dict(status='COLLECTING', frames=frames, nativeTick=ticks, runtimeStatus='paused')
    assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
    ledger = read(root + '/capture-' + capture + '/ledger.json')['report']
    assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
    assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
    assert len(ledger['commits']) == len(ledger['completionClock']['commits']) == ticks
    build = read(root + '/prepared.json')
    assert build['profile']['objects'] == 1198 and build['profile']['total'] == 4200
    assert build['profile']['progressObserver'] == 'existing-runtime-store-scalars'
    for p, h in {**build['sourceHashes'], **build['artifactHashes'], **build['projectHashes']}.items():
        bind(p, h)
    windows.append(dict(receipt=path, raw=raw_path, commits=ticks, draws=frames, overload=raw['failedRuntime']['hostScheduleOverload'],
                        cleanupExit=raw['cleanupExit'], retirement='Normal cleanup exit observed; failed collector did not run final PID/birth retirement assertion.'))

query_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-O20aOW/capture-1e8tq9/query-trace.json'
phase_path = 'artifacts/engine-product/N08/studio-engine-profile-prepared-PdtDEI/capture-IB5mvu/query-trace.json'
query, phases = read(query_path), read(phase_path)
assert query['dropped'] == phases['dropped'] == 0
first_overload = next(r for r in query['rows'] if r['kind'] == 'overload')
assert first_overload['tick'] == 150
assert all(not (r['startMs'] <= first_overload['startMs'] <= r['endMs']) for r in query['rows'] if r['kind'] != 'overload')
assert min(r['startMs'] for r in query['rows'] if r['kind'] == 'query-clone' and r['tick'] > 1) > first_overload['endMs']
stats = {}
for kind in ['scheduled-advance', 'commit-publish', 'schedule-ack', 'snapshot', 'query-clone']:
    rows = [r for r in phases['rows'] if r['kind'] == kind]
    values = sorted(r['endMs'] - r['startMs'] for r in rows)
    assert values and min(values) >= 0
    stats[kind] = dict(samples=len(values), p50Ms=values[math.ceil(len(values) * .5) - 1], p95Ms=values[math.ceil(len(values) * .95) - 1], maxMs=values[-1])
slow = next(r for r in phases['rows'] if r['kind'] == 'scheduled-advance' and r['tick'] == 248)
overlap = [r for r in phases['rows'] if r['kind'] in ['snapshot', 'query-clone'] and r['startMs'] >= slow['startMs'] and r['endMs'] <= slow['endMs']]
assert len(overlap) == 2 and slow['endMs'] - slow['startMs'] > 65
assert next(r for r in phases['rows'] if r['kind'] == 'overload')['tick'] == 250
for name in ['N08-VIEWPORT-OWNED-RESOURCE-TARGETS.json', 'N08-TRANSFERRED-CHARGE.json', 'N08-WORKSPACE-QUERY-TRACE.json', 'N08-HOST-TICK-PHASES.json']:
    bind('docs/development/contracts/' + name)
for name in ['viewport-owned-typecheck.log', 'transferred-charge-typecheck.log', 'transferred-charge-guard.log']:
    bind('artifacts/engine-product/N08/' + name)
bind('artifacts/engine-product/N08/studio-engine-profile-prepared-fqan6j/capture-yi4eYa/failure.png')
bind(__file__)
out = Path(tempfile.mkdtemp(prefix='owned-hotpath-progress-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
record = dict(identity='n08-owned-hotpath-progress/1', status='OWNED_DATA_REUSE_IMPLEMENTED_HOST_TICK_TAIL_MEASURED', qualification='NOT_RUN',
              checks=[dict(receipt=p, cases=n) for p, n in checks], portBounds=port_path, preservedTestFailure=failed_test,
              windows=windows, queryTrace=query_path, hostPhases=phase_path, phaseStatistics=stats,
              nestedLongTail=dict(advance=slow, includedQueries=overlap, additive=False),
              visualReview=dict(status='INSPECTED', screenshot='artifacts/engine-product/N08/studio-engine-profile-prepared-fqan6j/capture-yi4eYa/failure.png',
                                finding='Complete neutral mixed grid/actors/Combined259 UI visible, approved shell retained, paused Tick260. Not frame qualification.'),
              sourceSnapshots=substitutions, hashes=hashes,
              limitations=[
                  'Two product hot paths reuse existing private same-realm ownership proofs; public callers retain original validators. Differential values, budgets and errors pass. No claim that descriptor counts are CPU time or that this resolves overload.',
                  'Original failure test used a duplicate resource key whose later entry replaced the intended invalid BigInt target. A unique key repairs the fixture; saved failure remains FAIL, original product assertions unchanged.',
                  'Four actual windows fail before required4200 capture. Normal cleanup exit0 and complete committed ledgers observed; no successful full-window corruption controls or complete PID/birth retirement gate claim.',
                  'Query-only trace overload occurs before the first periodic refresh. A second phased trace has snapshot+clone inside65.104ms scheduled advance atTick248, then overload atTick250. Refresh contributes to that observed tail but is not a unique cause for all overloads.',
                  'Phase values are main wall time and inclusive. The acknowledgement tick field is the scheduler permit, not the native session tick. Publish is nested within advance; never sum them as independent cost.',
                  'All full-load/frame/GPU/input qualification remains incomplete, as do N08-01 numeric memory failure/Windows heap privilege diagnostics and user-deferred N06 listening. No installation/publication.'
              ])
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = ROOT / 'docs/development/ENGINE-PLAN.json'
plan = json.loads(plan_path.read_text(encoding='utf8'))
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(ROOT).as_posix())
task['implementation']['status'] = record['status']
task['implementation']['completed'].append('复用既有私有传输所有权，消除资源选择重复不可变检查及消息计费的重复描述符读取；真实消息通道分别从25610/117760次降至0，保持结果、字节、节点数、边界及普通调用方校验。定向语义、原始计费/端口限制、依赖与类型检查通过。四次实际mixed窗口仍在Tick238/260/150/250过载，未完成4200要求；分段实测保留模拟往返、发布、调度确认及工作区查询，发现一次65.104ms往返包含同步快照/复制长尾，另一次失败发生在周期查询之前。')
task['implementation']['remaining'][0] = '继续减少普通主进程的模拟往返与同步工作区快照长尾，保持独立调用方快照、文件新鲜度、顺序提交和100ms过载保护；以当前完整mixed4200窗口验证，再完成所有负载/DPI、重复与持续档案。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=record['status'], phases=stats), ensure_ascii=True))
