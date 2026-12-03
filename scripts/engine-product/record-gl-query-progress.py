"""Bind GL wall attribution, failed isolated trials and their preserved sources."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root / 'artifacts/engine-product/N08'
hashes = {}
aliases = {}
used_aliases = []


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with pathlib.Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


alias_records = [
    base / 'certificate-owned-batch-fixture-failure-iw9msmkg/failure.json',
    base / 'certificate-owned-batch-fixture-unpack-mc0uful6/failure.json',
    base / 'certificate-owned-batch-state-failure-js_ig4wd/failure.json',
    base / 'certificate-foreign-state-process-failure-_05m75lr/failure.json',
    base / 'certificate-foreign-state-grouped-hwpt7z6f/aliases.json',
    root / 'docs/development/contracts/N08-CERTIFICATE-FEEDBACK-ISOLATION.json',
]
for p in alias_records:
    data = read(p)
    for source, row in data.get('aliases', data.get('priorAliases', data)).items():
        if isinstance(row, dict) and 'snapshot' in row:
            assert sha(row['snapshot']) == row['sha256']
            aliases[(source, row['sha256'])] = row['snapshot']


def bind(p, expected=None):
    p = pathlib.Path(p).resolve()
    actual = hashes.get(str(p)) or sha(p)
    if expected is not None and expected != actual:
        snapshot = aliases.get((str(p), expected))
        assert snapshot, (str(p), expected, actual)
        assert sha(snapshot) == expected
        used_aliases.append(dict(source=str(p), sha256=expected, snapshot=snapshot))
        return bind(snapshot, expected)
    hashes[str(p)] = actual
    return p


def bound(p):
    p = bind(p)
    data = read(p)
    for key in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes', 'candidateHashes'):
        for path, h in data.get(key, {}).items():
            bind(path, h)
    return data


def gate(task, run, status):
    p = root / 'artifacts/engine-functional/N08' / task / run / 'result.json'
    g = bound(p)
    assert g['status'] == status and len(g['cases']) == 1
    assert g['cases'][0]['status'] == status and not g['skips'] and not g['changedInputs']
    assert len(g['failures']) == (0 if status == 'PASS' else 1)
    return p, g


diagnostics = []
for name, folder, run, calls, roots in (
    ('gl-submission-scopes', 'input-capture-page-prepared-YNqwwa/capture-A09NPE', 'run-C5XjNs', 46632, 522),
    ('gl-query-scopes', 'input-capture-page-prepared-213LUL/capture-cxfYKM', 'run-lIqvlX', 44488, 498),
):
    path = base / folder
    analysis = bound(path / (name + '-analysis.json'))
    raw = bound(path / 'result.json')
    bound(path.parent / 'prepared.json')
    gp, _ = gate(name, run, 'PASS')
    assert raw['exit'] == dict(code=0, signal=None)
    assert len(raw['inputs']) == 120 and raw['retirement'] == dict(checked=13, alive=[])
    assert analysis['calls'] == calls and analysis['roots'] == roots
    assert len(analysis['controls']) == 6 and len(analysis['inputControls']) == 5
    assert abs(sum(r['selfMs'] for r in analysis['rows']) - analysis['rootMs']) < .01
    diagnostics.append(dict(gate=str(gp), analysis=str(path / (name + '-analysis.json')), calls=calls, roots=roots,
                            rootMs=analysis['rootMs'], rows=analysis['rows'], inputP95Ms=analysis['inputP95Ms'],
                            inputBudget='PASS' if analysis['inputP95Ms'] <= 100 else 'FAIL', retirement=raw['retirement'],
                            originalInputControls=5, newScopeControls=6, qualification='NOT_RUN'))

failures = []
for task, run, reason in (
    ('certificate-owned-batch', 'run-o5Ef5N', 'Incomplete foreign framebuffer fixture: SUMMARY_GL1286; fixture repaired, original failure retained.'),
    ('certificate-owned-batch', 'run-yrW5Sp', 'Foreign texImage2D(null) with unpack buffer bound could not allocate; fixture uses texStorage2D afterward.'),
    ('certificate-owned-batch', 'run-prchX0', 'Combined candidate fails MORPH_CERTIFICATE_STATUS under foreign state; no timing pairs collected.'),
    ('certificate-owned-batch', 'run-1fw9MG', 'Unmodified original also fails same foreign-state case before candidate is reached.'),
    ('certificate-foreign-state', 'run-SHZU2y', 'Original all-state case affects subsequent contexts in same GPU process; later WebGL initialization failures preserved. Replaced by process-isolated attribution.'),
    ('certificate-owned-batch', 'run-6MfszP', 'Private certificate feedback object trial also fails in baseline arm; it does not establish a fix. No timing pairs collected.'),
):
    p, g = gate(task, run, 'FAIL')
    failures.append(dict(gate=str(p), reason=reason, actual=g['failures']))

state_diagnostics = []
for run, count, failing in (
    ('run-cuWfNQ', 18, {'all', 'bindings'}),
    ('run-8mWRvB', 14, {'feedback'}),
):
    p, g = gate('certificate-foreign-state', run, 'PASS')
    rows = g['cases'][0]['details']['rows']
    assert len(rows) == count
    for row in rows:
        assert row['status'] == 'OBSERVED' and len(row['observations']) == 1
        observation = row['observations'][0]
        assert observation['status'] == ('FAIL' if row['variant'] in failing else 'PASS')
        if row['variant'] in failing:
            assert 'MORPH_CERTIFICATE_STATUS' in observation['error'] and observation['restored'] is False
    state_diagnostics.append(dict(gate=str(p), scope='Observation collection PASS, explicitly not functional acceptance', rows=rows))

contracts = {}
for name in ('N08-GL-SUBMISSION-SCOPES.json', 'N08-GL-QUERY-SCOPES.json', 'N08-CERTIFICATE-OWNED-BATCH.json', 'N08-CERTIFICATE-FEEDBACK-ISOLATION.json'):
    spec = bound(root / 'docs/development/contracts' / name)
    contracts[name] = spec
    for row in spec.get('sources', []):
        bind(row['path'], row['sha256'])
        bind(row['snapshot'], row['sha256'])
    if 'source' in spec:
        bind(spec['source']['path'], spec['source']['sha256'])
for p in alias_records:
    bind(p)
for p in aliases.values():
    bind(p)
for name in ('prepare-gl-submission-scopes.mjs', 'capture-gl-submission-scopes.mjs', 'analyze-gl-submission-scopes.py',
             'prepare-gl-query-scopes.mjs', 'capture-gl-query-scopes.mjs', 'analyze-gl-query-scopes.py',
             'check-certificate-owned-batch.mjs', 'certificate-owned-batch-probe.mjs', 'check-certificate-foreign-state.mjs'):
    bind(root / 'scripts/engine-product' / name)
for pattern in ('gl-submission-scopes-*.log', 'gl-query-scopes-*.log', 'certificate-owned-batch-*.log', 'certificate-foreign-state-*.log'):
    for p in base.glob(pattern):
        bind(p)
for name in ('gl-submission-scopes-lint.log', 'gl-query-scopes-lint.log', 'certificate-owned-batch-lint.log', 'certificate-foreign-state-lint.log'):
    assert not (base / name).read_text(encoding='utf8').strip()
bind(__file__)
query = diagnostics[1]
active_ms = sum(r['selfMs'] for r in query['rows'] if r['name'].endswith(':feedback-active-query'))
record = dict(identity='n08-gl-query-progress/1', status='GL_QUERY_WAIT_ATTRIBUTED_TRIALS_NOT_ADOPTED_FOREIGN_FEEDBACK_FAILURE_RECORDED',
              qualification='NOT_RUN', createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              diagnostics=diagnostics, activeFeedbackQueries=dict(totalMs=active_ms, measuredUnionMs=query['rootMs'], fraction=active_ms/query['rootMs'],
                  skinningMeanMs=55.799999833106995/166, certificateMeanMs=100.59999990463257/166),
              failedTrials=failures, stateDiagnostics=state_diagnostics, productionChanged=False,
              productionSources=contracts['N08-GL-QUERY-SCOPES.json']['sourceHashes'],
              candidateDecision='NOT_ADOPTED_FUNCTIONAL_GATE_FAILED_BEFORE_PERFORMANCE_MEASUREMENT', localTimingPairs=0,
              findings=[
                  'First grouped capture: GL query expressions277.1ms of422.3ms measured synchronous union. Finer capture: two feedback-active queries156.4ms of403.7ms,38.74percent;166 skin batches and166 certificate enqueues. Mean skinning query0.336ms and certificate query0.606ms. Other certificate getParameter43.3ms/getError34.5ms/getBufferParameter8.7ms; getUniformLocation1.4ms. Do not repeat uniform caching as the main bottleneck.',
                  'API-expression wall includes arguments, browser/driver servicing, GC and preemption. This is not exact GPU execution or a physical-display measurement. Nested exclusive durations conserve the measured root union.',
                  'Owned synchronous batch trial keeps original skinning guard and generic certificate guard, allows no caller callbacks between stages, returns counters after submission. It was never installed. Complete foreign-state correctness fails before any31pair cost measurement; no performance or production benefit claimed.',
                  'Two original/candidate bindings diagnostics use18and14independent processes. All-state/binding-group and then inactive foreign transform-feedback binding each reproduce MORPH_CERTIFICATE_STATUS in both arms, with failed state-restoration comparison. Six other individual binding groups and default/raster/pack/unpack cases pass in their diagnostic contexts. Observation gate PASS means complete attribution records, not behavior PASS.',
                  'A separate isolated private certificate feedback-object candidate did not resolve the original-arm failure. Keep original guards and production state. Do not infer a driver root cause solely from GPU-process exit logs; exact failure stage remains unproven.',
              ],
              limitations=[
                  'Diagnostic inputP95104.644FAIL/97.9338PASS are instrumented captures, not ordinary production qualification.',
                  'No new full production lifecycle, full-frame or ordinary optimization trial is claimed. A1/A2/A3 remainNOT_RUN. N06 listening/N08-01 privileged heap deferrals unchanged.',
                  'Fixed RAF-only/0and4ms/synchronizedpreserved context source hashes unchanged. This is preservation of the previously verified non-flickering path, not a new human flicker acceptance.',
              ],
              next='Keep current production path. Attribute inactive-foreign-feedback failure before adopting shared-query submission: distinguish skinning, queued certificate readback and fixture buffer readiness; retain unsatisfied case rather than weakening it. Only after correctness can a reduced-query trial enter whole-transaction and ordinary-input comparison. No roadmap acceptance advances.',
              sourceAliases=used_aliases, hashes=hashes)
out = pathlib.Path(tempfile.mkdtemp(prefix='gl-query-progress-', dir=base))
result = out / 'result.json'
result.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
plan_path = root / 'docs/development/ENGINE-PLAN.json'
plan = read(plan_path)
task = next(t for m in plan['milestones'] for t in m['tasks'] if t['id'] == 'N08-02')
assert task['status'] == 'IMPLEMENTING' and all(a['status'] == 'NOT_RUN' for a in task['acceptance'])
assert not any('gl-query-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path, out / 'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成GL表达式两级计时：46632/44488调用、各120输入及13回收、原5输入控制+新6守恒控制通过；细分166变形/证书批次中两处反馈活动查询156.4/403.7ms占38.74%，均值0.336/0.606ms，uniform仅1.4ms。诊断输入P95104.644失败/97.9338通过单独保留。同步合并检查候选未安装：非默认状态校验失败，原路径亦失败；18+14独立进程将触发条件缩至未活动的外部TF绑定，其余单项绑定通过。独立证书TF对象试验亦未修复，31对计时尚未开始；原生产及防闪烁SHA不变，所有失败/夹具修复快照保留，N08验收未推进。')
task['implementation']['remaining'][0] = '保持现有防闪烁和已采用图片/palette路径；两处反馈活动查询已定位为本段主要等待(约39%)。先继续归因非默认TF绑定下原路径和候选共有的证书状态失败，区分变形/异步回读/夹具缓冲就绪，不能删除或弱化该用例；同步合并查询和独立证书TF对象均未采用、未进入性能计时。正确性成立后再做完整事务及普通输入对照，继续完整帧/各档案资格；A1/A2/A3仍NOT_RUN，N06/N08-01暂缓不变。'
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(result), bindings=len(hashes), aliases=len(used_aliases), productionChanged=False, activeQueryFraction=active_ms/query['rootMs'])))
