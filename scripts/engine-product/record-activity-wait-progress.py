"""Bind the invalid finish intervention, verified waits, and rejected output hint."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes = {}


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with pathlib.Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    actual = hashes.get(str(p)) or sha(p)
    assert expected is None or actual == expected, (str(p), expected, actual)
    hashes[str(p)] = actual
    return p


def bound(p):
    d = read(bind(p))
    for key in ('hashes', 'sourceHashes', 'artifactHashes'):
        for name, h in d.get(key, {}).items():
            bind(name, h)
    return d


def gate(task, run):
    p = root / 'artifacts/engine-functional/N08' / task / run / 'result.json'
    g = bound(p)
    assert g['status'] == 'PASS' and len(g['cases']) == 1
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    assert g['cases'][0]['status'] == 'PASS'
    return dict(path=str(p), details=g['cases'][0]['details'])


invalid = gate('activity-query-drain', 'run-TYbDCV')
drain = gate('activity-fence-drain', 'run-B1TJVs')
service = gate('fence-service-query', 'run-3Sx0Rk')
life = gate('certificate-output-copy-lifecycle', 'run-WyQxpU')
local = gate('certificate-output-copy-pairs', 'run-HtmH0h')
retraction = bound(base / 'activity-query-drain-retraction.json')
assert retraction['status'] == 'INVALID_GPU_DRAIN_INTERVENTION'
assert retraction['collectionGate'] == invalid['path']
bind(retraction['collectionGate'], retraction['collectionGateSha256'])
bind(retraction['source'], retraction['sourceSha256'])
bind(retraction['sourceReceipt'], retraction['sourceReceiptSha256'])
source = pathlib.Path(retraction['source']).read_text()
assert 'ContextGL()->Flush();  // Intentionally a flush, not a finish.' in source
for evidence in (invalid, drain, service):
    d = evidence['details']
    assert d['triples'] == 31 and d['allocated'] == d['deleted']
    assert d['ownedAfterClose'] == 0 and d['productionChanged'] is False
for evidence in (drain, service):
    assert len(evidence['details']['controls']) == 5
assert drain['details']['stats']['fence-certificate']['drainPolls'] >= 1
assert service['details']['stats']['fence-query']['drainPolls'] >= 1
assert len(life['details']['cases']) == 10
assert len(life['details']['faults']) == len(life['details']['allocationPattern']) + 2 == 12
assert life['details']['ownedAfterClose'] == 0
assert life['details']['allocated'] == life['details']['deleted']
trial = local['details']
assert trial['pairs'] == 31 and len(trial['controls']) == 4
assert trial['allocated'] == trial['deleted'] == 220 and trial['ownedAfterClose'] == 0
assert trial['decision'] == 'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED'
assert 0 < trial['reduction'] < .10
bind(trial['candidate'], trial['candidateSha256'])

for name in ('N08-ACTIVITY-QUERY-DRAIN.json', 'N08-ACTIVITY-FENCE-DRAIN.json',
             'N08-FENCE-SERVICE-QUERY.json', 'N08-CERTIFICATE-OUTPUT-COPY.json'):
    bound(root / 'docs/development/contracts' / name)
for name in ('activity-query-drain', 'activity-fence-drain', 'fence-service-query',
             'certificate-output-copy-lifecycle', 'certificate-output-copy-pairs'):
    for suffix in ('lint', 'check'):
        p = bind(base / f'{name}-{suffix}.log')
        if suffix == 'lint':
            assert not p.read_text(encoding='utf8').strip()
    bind(root / 'scripts/engine-product' / f'check-{name}.mjs')

prior = bound(base / 'flush-guard-scopes-progress-i7rx5nn3/result.json')
for name, h in prior['productionSources'].items():
    bind(name, h)
receipt = bound(base / 'gpu-sync-source-dv5pkvx1/sources.json')
for row in receipt['rows']:
    bind(row['source'], row['sha256'])
bind(__file__)
record = dict(
    identity='n08-activity-wait-progress/1',
    status='FINISH_DRAIN_RETRACTED_ACTUAL_READY_WAITS_MEASURED_OUTPUT_HINT_REJECTED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    productionChanged=False, qualification='NOT_RUN',
    invalidFinishIntervention=dict(**invalid, interpretation='INVALID_GPU_DRAIN_INTERVENTION',
                                  retraction=str(base / 'activity-query-drain-retraction.json')),
    actualFenceDrain=drain, postFenceServiceQuery=service,
    candidateLifecycle=life, candidateLocalTrial=local,
    productionSources=prior['productionSources'],
    findings=[
        'Current ownedContexts and rememberWebGlContext remember a caller-supplied surface; neither creates an exclusive context owner. They cannot authorize a persistent inactivity cache. Generic activity checks and active-after-delete counterexample remain binding.',
        'First31triple finish experiment kept both original queries, certified bounds and330/330resources, but finish was not an actual drain. Matching upstream152 WebGL implementation calls Flush. Preserve raw timing; withdraw its presumed wait-before-query interpretation. This is not binary build attestation.',
        'Actual-ready31triples retained both queries, exact certified bounds and408/408resources. Certificate query median0.9ms before drain versus0.2ms after completed preceding fence. Additional fence readiness194.5ms/50polls includes service work, browser cache and callbacks; full diagnostic transaction210.2ms versus15.7ms baseline. This is not a production input latency or GPU execution measurement.',
        'Separate31triple post-fence getError intervention costs0.9ms but mid-fence wait remains185ms/48polls versus187.2ms/48polls. No evidence it removes the large wait; do not install service-query nudges or intermediate fences.',
        'One-line certificate output READ-to-COPY candidate preserves both original activity queries, shader/pack/read/validation and final fence. Original10lifecycle scenarios and12allocation/fence faults pass, including actual loss/rebuild and complete retirement.31alternating localpairs: total8.4to7.9ms,5.95percent below frozen10percent; readmedian0.2ms both. Candidate rejected without ordinary trial. Large source-arena COPY adopted earlier is unchanged.',
        'No production sources changed; synchronized RAF presentation, preserved drawing buffer and existing preparation cadence remain. No new input/wholeframe qualification, N08A1/A2/A3 stillNOT_RUN. Existing listening/admin heap deferrals unchanged.'
    ],
    next='Attribute the newly observed early-fence ~190ms wait with a bounded diagnostic trace that correlates command-service fence completion, readback-shadow updates, browser cache tasks and actual polls. Reuse prior ordinary trace scopes only within their coverage; this isolated mid-fence case is new. Do not repeat failed2to1query, output-hint or getError-nudge candidates. A future owner path must create/own the context and revoke raw access/lifetime; current borrowed surface maps do not prove that contract.',
    hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='activity-wait-progress-', dir=base))
p = out / 'result.json'
p.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('activity-wait-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('原生等待进一步分离：首组31三联gl.finish仅Flush，已保留采集并撤回“GPU排空”解释；实际fence就绪31三联使证书前活动查询中位0.9→0.2ms，但额外等待194.5ms/50轮询，不能用作优化或普通输入延迟。再31三联post-fence getError成本0.9ms，等待仍185ms对187.2ms，未消除异常等待。证书结果缓冲READ→COPY隔离候选通过原10生命周期/12故障与资源回收；31对完整事务8.4→7.9ms仅5.95%，低于事前10%拒绝采用。生产SHA、防闪烁路径不变；现有ownedContexts只记录借入surface，不足以授权全局活动状态缓存。')
task['implementation']['remaining'][0] = '保持防闪烁生产路径与全部GPU校验；N08A1/A2/A3仍NOT_RUN。针对新观察的中途fence约190ms等待，用有界trace关联服务端fence完成、READ影子副本、浏览器cache任务和轮询，不能把它当普通输入延迟或纯GPU执行。gl.finish在该Chromium只Flush，禁止作排空证据。不要重试已拒绝2→1查询、结果缓冲COPY、post-fence getError候选。全局活动状态复用需真正创建并独占上下文、原始访问撤销与代际生命周期；当前借入surface映射不是所有权证明。继续原完整帧/普通输入和各档案资格，N06/N08-01暂缓不变。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(p), bindings=len(hashes), productionChanged=False,
                      localDecision=trial['decision'])))
