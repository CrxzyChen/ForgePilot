"""Audit bounded pre-service ownership without promoting it to memory qualification."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
paths = dict(
    baseline='artifacts/engine-functional/R17/P88-02-compute-startup-admission/run-kdciQX/result.json',
    startup='artifacts/engine-functional/R17/P88-02-compute-startup-admission/run-hRed7X/result.json',
    release='artifacts/engine-functional/R17/P88-02-compute-release-admission/run-0PWTtN/result.json',
    releaseInitial='artifacts/engine-functional/R17/P88-02-compute-release-admission/run-2TJqOC/result.json',
    write='artifacts/engine-functional/r17-mcp-output-native/run-8vxfrp0q/result.json',
    admission='artifacts/r9-task-admission-7J97Fz/result.json',
    coordinator='artifacts/r9-task-coordinator-lzuiwy/result.json',
    transport='artifacts/r9-task-transport-USrG4U/result.json',
    guard='artifacts/r10-architecture/P68-01/run-ff8lSW/result.json',
    regression='artifacts/engine-functional/r17-compute-startup-regression/run-_n01veyy/result.json',
    static='artifacts/engine-functional/r17-compute-startup-verification/run-op4d6gh7/result.json',
)


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()


reports = {k: read(ROOT / p) for k, p in paths.items()}
paths['writeGate'] = reports['write']['actorReceipt']; reports['writeGate'] = read(paths['writeGate'])
for label, r in reports.items():
    for p, h in {**r.get('hashes', {}), **r.get('sources', {})}.items():
        target = Path(p)
        if label == 'baseline': target = (ROOT / paths[label]).parent / r['sourceSnapshots'][p]
        if label == 'releaseInitial' and target.name == 'check-r17-compute-release-admission.mjs': target = (ROOT / paths[label]).parent / 'actor-before.mjs'
        assert sha(target) == h, (label, p)
    for p, h in r.get('artifactHashes', {}).items(): assert sha(p) == h, p
for label in ['baseline', 'startup', 'release']:
    reports[label + 'Raw'] = read(next(p for p in reports[label]['artifactHashes'] if p.endswith('observations.json')))
prepared_path = next(p for p in reports['write']['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items(): assert sha(p) == h, p
actor = str(ROOT / 'scripts/engine/check-r17-compute-startup-admission.mjs')
assert reports['baseline']['hashes'][actor] == reports['startup']['hashes'][actor]


def audit(d):
    assert d['baseline']['status'] == 'FAIL' and len(d['baseline']['failures']) == 1 and not d['baseline']['changedInputs']
    assert len([s for s in d['baselineRaw']['held']['states'] if s['result'] == 'pending']) == 19
    assert not d['baselineRaw']['held']['initialized'] and not d['baselineRaw']['held']['executions']
    assert not any(s['closed'] for s in d['baselineRaw']['beforeRelease']['states'])
    assert d['releaseInitial']['status'] == 'FAIL' and len(d['releaseInitial']['failures']) == 1
    assert 'ERR_SERVER_NOT_RUNNING' in d['releaseInitial']['failures'][0]['error']
    for key, count in [('startup', 1), ('release', 2), ('writeGate', 3), ('guard', 4)]:
        r = d[key]
        assert r['status'] == 'PASS' and len(r['cases']) == count and r['failures'] == r['skips'] == r['changedInputs'] == []
        assert all(c['status'] == 'PASS' for c in r['cases'])
    raw = d['startupRaw']
    assert raw['budget']['concurrency'] == 2 and raw['budget']['waiting'] == 16
    assert not raw['held']['initialized'] and raw['held']['executions'] == 0
    assert len([s for s in raw['held']['states'] if s['result'] == 'pending']) == 18
    assert raw['held']['states'][18]['code'] == raw['beforeRelease']['states'][19]['code'] == 'TASK_BUSY'
    assert len([s for s in raw['beforeRelease']['states'] if s['closed']]) == 2
    assert all(s['closed'] and not s.get('closedError') for s in raw['afterRelease'])
    assert len(raw['recovery']) == raw['executions'] == raw['workerExits'] == 18 and raw['remainingWorkers'] == 0
    assert all(s['result'] == 'success' and s['value'] == 6 and s['closed'] for s in raw['recovery'])
    assert all(sum(t['status'] == 'queued' for t in s) <= 16 and sum(t['status'] != 'queued' for t in s) <= 2 for s in raw['snapshots'])
    assert raw['performanceQualification'] == 'NOT_RUN'
    known, unknown = d['releaseRaw']
    assert len(known['waves']) == 3
    for wave in known['waves']:
        assert len(wave['results']) == len(wave['closed']) == 18
        assert all(r['code'] == 'TASK_DISCOVERY_INVALID' for r in wave['results']) and all(r['confirmed'] for r in wave['closed'])
    assert len(unknown['closed']) == 18 and all(not r['confirmed'] and r['code'] == 'TASK_TRANSPORT_CLOSED' for r in unknown['closed'])
    assert unknown['probeResult']['code'] == 'TASK_BUSY' and unknown['probeClosed']['confirmed']
    assert unknown['started'] == unknown['exited'] == 2 and unknown['remainingWorkers'] == 0
    for i, c in enumerate(d['writeGate']['cases']):
        v = c['details']; assert v['restored'] and v['reportUnchanged'] and v['fullReviewPreserved']
        assert v['initialTransactionCount'] == (0 if i == 2 else 1) and v['lostApplyReplyAbsent'] and not v['originalKilled']
        assert v['expiredProofRejected'] if i == 2 else v['duplicateApplyNoNewTransaction']
        assert v['performanceQualification'] == v['inFlightTransactionInterruption'] == 'NOT_RUN'
    r = d['write']; assert r['status'] == 'PASS_SCOPED_DELIVERY' and not r['changedInputs'] and not r['formalAdmission']
    assert r['coverage']['unavailable'] == r['coverage']['late'] == [] and r['retirement']['consecutiveEmptySamples'] == 5
    assert r['qualification'] == r['activeMutationQuiescence'] == r['retentionQualification'] == 'NOT_RUN'
    for key, count in [('admission', 9), ('coordinator', 5), ('transport', 4)]:
        assert d[key]['passed'] and len(d[key]['checks']) == count
    assert all(c['exitCode'] == 0 and c['unchanged'] for c in d['regression']['checks'])
    assert all(c['exitCode'] == 0 for c in d['static']['checks'])


audit(reports)
controls = []
mutations = {
    'missing-overload-rejection': lambda d: d['startupRaw']['held']['states'][18].update(code='OTHER'),
    'cancel-frees-before-close': lambda d: d['startupRaw']['beforeRelease']['states'][0].update(closed=True),
    'leaked-recovery-capacity': lambda d: d['startupRaw']['recovery'].pop(),
    'unconfirmed-close-accepted': lambda d: d['releaseRaw'][1]['closed'][0].update(confirmed=True),
    'lost-unknown-slot': lambda d: d['releaseRaw'][1]['probeResult'].update(code='OTHER'),
    'known-failure-leaks': lambda d: d['releaseRaw'][0]['waves'][2]['closed'][0].update(confirmed=False),
    'false-memory-qualification': lambda d: d['write'].update(retentionQualification='PASS'),
    'false-performance-qualification': lambda d: d['startupRaw'].update(performanceQualification='PASS'),
    'failed-write-regression': lambda d: d['writeGate']['cases'][2]['details'].update(initialTransactionCount=1),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(reports); mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
base = ROOT / 'artifacts/engine-functional/r17-compute-startup-record'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = dict(identity='r17-compute-startup-admission/1', status='PASS_SCOPED_STARTUP_ADMISSION', reports=paths, prepared=prepared_path,
              productChange='Shared computation client bounds outstanding ownership to existing2active+16waiting budget before discovery. Confirmed close releases once; cancellation/result or unknown remote release do not.',
              frozenBaseline='Actual initialized-but-not-ready local service accepted19pre-handshake promises. Original0/1 failure, actor and input snapshots retained.',
              preservedFixtureFailure='Release test first closed its fixture server twice after semantic assertions. Original1/2 ERR_SERVER_NOT_RUNNING retained; only test cleanup now closes once.',
              checks=dict(startup=1, release=2, actualNativeWriteJourney=3, originalTaskAdmission=9, originalCoordinator=5, originalTransport=4, dependencyGuard=4, total=28, lint='PASS', targetedTypecheck='PASS'),
              negativeControls=controls, qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48; R16 3/6; R17 0/6',
              limitations=['Controlled service initialization is not normal startup performance', 'Per-host18total does not replace authoritative global2running/16waiting scheduling', 'Unknown remote releases retain local capacity; no inferred cleanup or automatic replay', 'Raw MCP input framing, pre-admission DTO allocation, progress, media, payload byte capacity and RSS retention remain separate', 'No full installed distribution or round qualification'],
              hashes={str(ROOT / p): sha(ROOT / p) for p in [*paths.values(), prepared_path, str(Path(__file__).resolve()), 'docs/design/R17-COMPUTE-STARTUP-ADMISSION-v1.json', 'artifacts/engine-functional/R17/P88-02-compute-release-admission/run-2TJqOC/actor-before.mjs']})
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), checks=28, negativeControls=len(controls))))
