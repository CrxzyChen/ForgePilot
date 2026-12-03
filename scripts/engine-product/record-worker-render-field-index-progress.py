"""Preserve the first implementation and bind incremental receiver-index evidence."""
import hashlib
import json
import pathlib
import sys
import tempfile

root = pathlib.Path.cwd()
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
key = lambda p: str(pathlib.Path(p).resolve()).lower()
hashes, archived = {}, {}


def include(p):
    hashes[str(p)] = sha(p)


before_path = 'artifacts/engine-product/N08/worker-render-fields-index-before-q4sf0m49/result.json'
include(before_path)
for row in read(before_path)['sources']:
    assert sha(row['snapshot']) == row['sha256']
    archived[key(row['source']), row['sha256']] = row['snapshot']
    include(row['snapshot'])


def bind(mapping):
    for p, h in mapping.items():
        if sha(p) == h:
            include(p)
        else:
            snapshot = archived.get((key(p), h))
            assert snapshot, p
            assert sha(snapshot) == h
            include(snapshot)


previous_path = 'artifacts/engine-product/N08/worker-render-fields-progress-pxwgx38i/result.json'
previous = read(previous_path)
bind(previous['hashes'])
include(previous_path)


def gate(path, count, expected='PASS'):
    g = read(path)
    assert g['status'] == expected and len(g['cases']) == count
    assert g['skips'] == g['changedInputs'] == []
    assert len(g['failures']) == sum(c['status'] == 'FAIL' for c in g['cases'])
    if expected == 'PASS':
        assert not g['failures'] and all(c['status'] == 'PASS' for c in g['cases'])
    bind(g['hashes'])
    bind(g.get('artifactHashes', {}))
    include(path)
    return g


checks = []
for path, count in [
    ('artifacts/engine-functional/N08/worker-render-field-index/run-gDsfGq/result.json', 1),
    ('artifacts/engine-functional/N08/worker-render-fields/run-mI6sXq/result.json', 3),
    ('artifacts/engine-functional/N08/worker-render-field-receipts/run-tf5LXa/result.json', 3),
    ('artifacts/engine-functional/N08/transferred-scalar-charge/run-UGMeLf/result.json', 2),
    ('artifacts/r10-architecture/P68-01/run-hpiGvS/result.json', 4),
]:
    g = gate(path, count)
    checks.append(dict(path=path, cases=count))
    if 'field-index/' in path:
        assert g['cases'][0]['details'] == dict(baselineEntries=1000, changedEntries=128, indexWritesForUpdate=128,
                                               priorArrayEnumeration=0, failureAtomic=True, remainingAfterRemoval=872, clearEntries=0)
    if '/worker-render-fields/' in path:
        assert g['cases'][0]['details']['fullFramesEqual'] == 137
        assert g['cases'][0]['details']['immutableObjectReuses'] == 6157
    if '/worker-render-field-receipts/' in path:
        assert all(c['details']['actualChildRetired'] and c['details']['noContinuation'] and
                   c['details']['residency'] == dict(worker=0, native=0, requests=0) for c in g['cases'])
    if 'scalar-charge/' in path:
        assert g['cases'][0]['details']['ticks'] == 136 and g['cases'][0]['details']['exactBytesAndLogicalVisits']
        assert g['cases'][1]['details']['comparisons'] == 107
host_path = 'artifacts/r10-native-session-host-v1/run-QBIE1l/result.json'
host = read(host_path)
assert host['correctness'] == 'PASS' and len(host['runs']) == 3 and host['closeMs'] < 1000
assert host['workerCrash'] == dict(childExited=True, pendingRejected=True, residency=dict(worker=0, native=0, requests=0))
bind(host['hashes'])
include(host_path)

ordinary_path = sys.argv[1]
ordinary = gate(ordinary_path, 1, read(ordinary_path)['status'])
raw_paths = [p for p in ordinary['artifactHashes'] if pathlib.Path(p).name == 'result.json' and pathlib.Path(p).parent.name.startswith('capture-')]
assert len(raw_paths) == 1
raw_path = pathlib.Path(raw_paths[0])
raw = read(raw_path)
ledger = read(raw_path.parent / 'ledger.json')['report']
assert ledger['status'] == ledger['completionClock']['status'] == 'COMPLETE'
assert ledger['omitted'] == ledger['completionClock']['omitted'] == 0
if raw['status'] == 'FAIL':
    assert ordinary['failures'] and raw['progress']['runtimeStatus'] == 'paused'
    assert raw['failedRuntime']['hostScheduleOverload']['initialDebtNs'] > 100000000
    assert raw['cleanupExit'] == dict(code=0, signal=None) and not raw.get('forcedCleanup')
else:
    assert raw['status'] == 'PASS' and not ordinary['failures']
    assert raw['retirement'] == dict(checked=13, alive=[])
    assert len(raw['negativeControls']) == 12
    assert raw['exit'] == dict(code=0, signal=None)

for name in ['behavior', 'worker', 'receipts', 'typecheck', 'charge', 'host', 'guard', 'lint', 'ordinary-prepare', 'ordinary']:
    p = root / ('artifacts/engine-product/N08/worker-render-field-index-' + name + '.log')
    include(p)
    if name in ['typecheck', 'lint']:
        assert not p.read_text(encoding='utf8').strip()
include(__file__)
include('docs/development/contracts/N08-WORKER-RENDER-FIELD-INDEX.json')
record = dict(identity='n08-worker-render-field-index-progress/1', status='CURRENT_RECEIVER_INDEX_IMPLEMENTED', qualification='NOT_RUN',
              previous=previous_path, implementation='Receiver current-entry index changes only after full original admission. Update work follows changed rows; membership removes retired IDs. No per-Tick index construction from all previous drawable entries; no numeric or frame history retention.',
              checks=checks, host=host_path, typecheck='PASS', lint='PASS',
              ordinary=dict(gate=ordinary_path, raw=str(raw_path), status=raw['status'], progress=raw.get('progress'),
                            overload=raw.get('failedRuntime', {}).get('hostScheduleOverload'), commits=len(ledger['commits']),
                            ledger='COMPLETE', omitted=0, cleanup=raw.get('cleanupExit', raw.get('exit')), retirement=raw.get('retirement')),
              limitations=['The prior functional implementation and its137tick ordinary failure remain historical evidence with exact pre-refinement source snapshots.',
                           'Incremental index work counters and exact frame parity do not establish sustained throughput, full-frame/input latency or memory improvement. Current ordinary result is retained without widening its scope.',
                           'No Rust changes/build, installation or publication. Listening, elevated heap terminal and explicit physical-device deferrals remain pending.'], hashes=hashes)
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('worker-render-field-index-progress-' in p for p in task['evidence'])
out = pathlib.Path(tempfile.mkdtemp(prefix='worker-render-field-index-progress-', dir=root / 'artifacts/engine-product/N08')) / 'result.json'
out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
progress = raw.get('progress', {})
task['implementation']['completed'].append('接收端字段复用索引改为只随验收后的增量更新，移除每Tick全绘制项Map重建；1000条目/128变化仅128次索引写入，失败索引不变、成员移除与清空释放通过。原137帧完整对照、3项真实损坏回执清理、136Tick计费、宿主、类型/lint/架构检查再次通过。最新普通窗口状态' + raw['status'] + '，提交' + str(len(ledger['commits'])) + '、绘制' + str(progress.get('frames', '见原始报告')) + '，完整账本零遗漏，性能总资格仍未验收。')
task['implementation']['remaining'][0] = 'Worker不可变字段增量及接收端增量索引已接入。继续依据最新普通窗口证据定位Tick120动态转换后的冷/热发布和完成确认等待，推进保持同步输入、暂停/存档/失败会话顺序的调度隔离；不能把局部工作量减少视为60Hz/100ms、全部负载/DPI、完整帧和输入资格通过。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), boundFiles=len(hashes), ordinary=raw['status'], commits=len(ledger['commits'])), ensure_ascii=True))
