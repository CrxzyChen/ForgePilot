"""Register the completed original mixed remainder without promoting the matrix."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
def ref(p):
    p = Path(p).resolve()
    with p.open('rb') as f:
        return dict(path=str(p), sha256=hashlib.file_digest(f, 'sha256').hexdigest())
def bound(r):
    assert ref(r['path']) == r, r['path']

verification_path = Path(sys.argv[1]).resolve()
state_path = Path(sys.argv[2]).resolve()
v, state = read(verification_path), read(state_path)
prior_registration_failures = []
if len(sys.argv) > 3:
    failed_path = Path(sys.argv[3]).resolve()
    failed = read(failed_path)
    assert failed['status'] == 'FAIL_REPORTING_ENDPOINT_COUNT'
    assert Path(failed['verification']).resolve() == verification_path
    bound(failed['script'])
    prior_registration_failures.append(ref(failed_path))
assert v['status'] == 'SCOPED_PREVIEW_CLEANUP_REPLAY_VERIFIED'
assert v['qualification'] == 'NOT_RUN' and v['formalAdmission'] is False
for key in ['matrix', 'prepared', 'policy', 'verifier', 'originalVerifier', 'driverExit', 'driverRecord', 'driverStdout']:
    bound(v[key])
assert Path(v['matrix']['path']).resolve() == Path(state['matrix']).resolve()
assert Path(v['driverExit']['path']).resolve() == Path(state['driverExit']).resolve()
matrix, exit_record = read(v['matrix']['path']), read(v['driverExit']['path'])
assert exit_record['exitCode'] == 0 and exit_record['signal'] is None
assert matrix['identity'] == 'r17-current-mixed-capture-remainder/1'
assert matrix['status'] == 'COLLECTED_PREVIEW_CLEANUP_REPLAY_REQUIRES_REVIEW'
assert not matrix['changedInputs']
expected = [('mixed', 3, 'common'), ('mixed', 3, 'full')]
assert [(c['preset'], c['repetition'], c['captureMode']) for c in matrix['cells']] == expected
for p, h in (matrix['bindings'] | matrix['artifacts']).items():
    assert ref(p)['sha256'] == h, p
coverage = v['coverage']
assert {k: coverage[k] for k in ['cells', 'forward', 'verifiedUndos', 'actions', 'measuredGroups', 'pilotGroups', 'requiredSkips', 'commonOnlyCells', 'fullCaptureCells']} == dict(cells=2, forward=1728, verifiedUndos=1728, actions=12096, measuredGroups=112, pilotGroups=0, requiredSkips=0, commonOnlyCells=1, fullCaptureCells=1)
assert v['sourcePair'] == 'EXACT_SOURCE_AND_OPERATION_EQUIVALENCE'
rows = []
for c in matrix['cells']:
    raw = read(c['result'])
    assert raw['status'] == 'PASS' and raw['initial'] == raw['undos'][-1]['restored']
    assert raw['applicationExit'] == dict(code=0, signal=None) and not raw['forcedCleanup']
    assert raw['projectClose']['ok']
    rows.append(dict(id=c['id'], sourceFilesRestored=len(raw['initial']), normalExit=True, forcedCleanup=False))
groups = [d for d in v['distributions'] if d['phase'] == 'measured']
assert len(groups) == 112
endpoints = []
for d in groups:
    expected_metrics = {'settledMs', 'firstAnimationFrameMs', 'secondAnimationFrameMs'}
    if d['kind'] == 'undo':
        expected_metrics.add('actualReplyMs')
    assert set(d['metrics']) == expected_metrics
    for endpoint, metric in d['metrics'].items():
        assert metric['n'] == 100
        endpoints.append({k:d[k] for k in ['captureMode', 'slot', 'kind']} | dict(endpoint=endpoint, **metric))
assert sum(d['kind'] == 'undo' for d in groups) == 16
assert len(endpoints) == 352
paired = [p for p in v['pairedDescriptiveMetrics'] if p['phase'] == 'measured']
assert len(paired) == 176 and all(p['common']['n'] == p['full']['n'] == 100 for p in paired)
protected = {'lib/roadmap.ts':'328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e',
             'docs/design/ENGINE-FUNCTIONAL-PLAN.json':'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd',
             'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json':'17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669',
             'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json':'36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65'}
for p, h in protected.items():
    assert ref(ROOT / p)['sha256'] == h, p
out = Path(tempfile.mkdtemp(prefix='registration-', dir=state_path.parent))
summary = dict(identity='r17-current-mixed-remainder-registration/1',
    status='SCOPED_CURRENT_MIXED_REMAINDER_VERIFIED', verification=ref(verification_path),
    matrix=v['matrix'], driverExit=v['driverExit'], prepared=v['prepared'], policy=v['policy'],
    registrar=ref(__file__), coverage=coverage, cells=rows,
    timing=dict(measuredGroups=112, endpointGroups=352,
                aboveReferenceP95=[r for r in endpoints if r['p95'] > 1000],
                worstSecondFrameP95=max((r for r in endpoints if r['endpoint']=='secondAnimationFrameMs'), key=lambda r:r['p95']),
                pairedDescriptiveGroups=len(paired),
                scope='Only mixed repetition3 common/full, each slot100 measured samples. Common has shared instrumentation; no pure observer overhead or whole qualification.'),
    originalFailedBatchesPreserved=True, priorRegistrationFailures=prior_registration_failures,
    protectedSources=protected,
    qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33,total=48),
    limits=['Original18-session interrupted/failed batch stays incomplete; no mixed-source assembly becomes a uniform current qualification.',
            'Other presets/repetitions, common observation cost, physical input/compositor, memory/GPU and full R16/R17/R18 qualification remain separate.'])
report = out / 'record.json'
report.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
state.update(status='SCOPED_TWO_REMAINING_SESSIONS_VERIFIED', terminal=True, driverExitCode=0,
             verification=ref(verification_path), registration=ref(report),
             next='Two originally unexecuted mixed sessions complete with current source. Keep failed historical batch unchanged. Continue outstanding original qualification dimensions; do not rerun these unchanged sessions.')
state_path.write_text(json.dumps(state, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
s = read(status_path)
s['currentMixedCaptureRemainder'].update(status=summary['status'], record=ref(report), coverage=coverage,
                                        qualification='NOT_RUN', formalAdmission=False)
s['next'] = '当前mixed第三轮common/full两完整会话已独立核验1728修改1728撤销12096动作、112测量组，各槽100样本；源码配对与正常退出通过。原18会话失败批次保留，不跨源码版本拼成完整资格。复用这些已验证范围，推进剩余内存/GPU、观察成本及原整轮资格；R16正式依赖、第二输出暂缓和正式33/48不变。'
status_path.write_text(json.dumps(s, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(record=ref(report), status=summary['status'], coverage=coverage,
                      aboveReferenceEndpointGroups=len(summary['timing']['aboveReferenceP95']))))
