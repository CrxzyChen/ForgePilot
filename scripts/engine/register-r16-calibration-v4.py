"""Register the preserved V3 failure, V4 repair controls and new reference execution."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
def read(path): return json.loads(Path(path).read_text(encoding='utf-8-sig'))
def sha(path):
    with Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def write(path, value):
    path = Path(path); temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temporary.replace(path)

protected = {
    'lib/roadmap.ts': '328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e',
    'docs/design/ENGINE-FUNCTIONAL-PLAN.json': 'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd',
    'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json': '17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669',
    'docs/design/R18-COMBINED-CONTRACT-v1.json': '5cf2f0169c7d638567a7271fca6cd7370e6aaf5e31e4720a9b5516354b79238e',
    'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json': '36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65',
}
for p, h in protected.items(): assert sha(ROOT / p) == h, p
matrix = ROOT / 'artifacts/engine-functional/r16-bounded-calibration-observer/prepared-v4-rcgbq4k6'
prior = matrix.parent / 'prepared-Fi5u2e'
base = ROOT / 'artifacts/engine-functional/r16-timeline-writer'
refs = {'failedMatrix': prior / 'result.json', 'failureBaseline': base / 'baseline-lrbrbbmg/result.json',
        'writerChecks': base / 'checks-maizcl3y/result.json', 'adapterChecks': base / 'adapter-4dncz7eb/result.json',
        'preservedInitialHarnessFailure': base / 'checks-7l1wwzzg/result.json',
        'prepared': matrix / 'prepared.json', 'executionStart': matrix / 'execution-start.json'}
assert read(refs['failedMatrix'])['status'] == 'FAIL'
assert read(refs['writerChecks'])['status'] == 'PASS' and len(read(refs['writerChecks'])['cases']) == 8
assert read(refs['adapterChecks'])['status'] == 'PASS_V4_ADAPTER_AND_AUDIT_SCOPE'
for key in ['writerChecks', 'adapterChecks']:
    value = read(refs[key])
    for p, h in value['hashes'].items(): assert sha(p) == h, p
assert read(refs['executionStart'])['status'] == 'STARTED'
assert not (matrix / 'result.json').exists(), 'Terminal matrix requires a different registration'
out = Path(tempfile.mkdtemp(prefix='registered-', dir=base))
summary = {'writerCases': 8, 'writerAdmissionCorruptions': 7, 'childErrorControls': 4,
    'currentChildSchemaBaselines': 2, 'exactProbeReconstructions': 6,
    'preservedFailedV3Slots': 24, 'preservedFailedV3Gaps': 10, 'oldUnexecutedArms': 4,
    'pendingRecordLimit': 128, 'pendingUtf8ByteLimit': 1048576, 'preparedV4Parents': 6}
next_action = ('Continue the new fixed V4 bounded-calibration matrix: tool session95577, prepared-v4-rcgbq4k6. '
    'Confirm the same session/controller is live before waiting; do not restart from an observation timeout. '
    'Old session81998 is terminalFAIL: first active completed, first idle has24missing slots in10gaps, fourarms NOT_RUN. '
    'Its workbench workloads passed but observation failed; keep it failed. V4 isolates disk write/flush in a bounded128record/1MiB FIFO, '
    'includes in-flight bytes, preserves100ms cadence and zero missing-slot tolerance, rejects overflow/IO/unfinishedclose, and stops promptly if the observer exits. '
    'Eight writer/native cases and V4 adapter/probe/audit controls pass. No product source or app rebuild. '
    'Keep frozen inputs unchanged during this matrix. After all6terminalsuccess, run python -X utf8 scripts/engine/audit-r16-bounded-calibration-v4.py '
    'artifacts/engine-functional/r16-bounded-calibration-observer/prepared-v4-rcgbq4k6/result.json. '
    'Do not combine oldV3/newV4 arms or rerun for favorable memory values. Numeric tolerance remains null and formal33/48 unchanged. '
    'Unique cause of old scheduling gaps is unproven; no claim that the writer repair guarantees OS scheduling or memory qualification. '
    'GPUadmin/secondaudio remain deferred and native192DPI unavailable.')
record = {'identity': 'r16-bounded-calibration-v4-registration/1',
    'status': 'PASS_WRITER_SCOPE_REFERENCE_EXECUTION_STARTED', 'summary': summary,
    'originalCases': ['P86-02-C2', 'P90-02-C4', 'P91-02-C3'],
    'references': {k: {'path': str(p), 'sha256': sha(p)} for k, p in refs.items()},
    'source': {str(p): sha(p) for p in [Path(__file__).resolve(), ROOT / 'docs/testing/R16-OWNED-MEMORY-TIMELINE-V4.json']},
    'liveObservation': {'toolSession': 95577, 'observation': 'Launch tool returned live session and observerLive true at cycle0; execution-start alone is not proof of later liveness.'},
    'preservedFailures': ['V3firstidle24skippedslots', 'initial test harness referenced a selector not re-exported by the V2 reader; original selector assertions preserved through its actual namespace',
        'Old calibration auditor indexes an optional absent child.failure field; two real successful child records reproduce the error. V4 uses optional access while preserving status/errors/console rejection.'],
    'nextAction': next_action, 'numericTolerance': None, 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'record.json', record)
pointer = {'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'),
           'status': record['status'], 'summary': summary, 'qualification': 'NOT_RUN', 'formalAdmission': False}
changed = []
def update(value):
    if isinstance(value, dict):
        return {k: update(v) for k, v in value.items()}
    if isinstance(value, list): return [update(v) for v in value]
    if isinstance(value, str) and value.startswith('Continue the already-started current bounded-calibration reference matrix:'):
        return next_action
    return value
for name in ['ENGINE-DELIVERY-QUEUE-v1.json', 'R17-INDEPENDENT-CONSTRUCTION-STATUS.json', 'R18-INDEPENDENT-CONSTRUCTION-STATUS.json']:
    path = ROOT / 'docs/testing' / name
    before = path.read_bytes(); (out / (name + '.before')).write_bytes(before)
    document = update(read(path))
    document['currentBoundedCalibrationV4'] = pointer
    document['currentBoundedCalibrationObserver']['executionOutcome'] = {
        'status': 'FAIL_OBSERVER_COVERAGE', 'result': record['references']['failedMatrix'],
        'skippedSlots': 24, 'notRunArms': 4, 'oldToolSession': '81998_EXITED_1'}
    write(path, document)
    changed.append({'path': str(path), 'before': hashlib.sha256(before).hexdigest(), 'after': sha(path)})
for p, h in protected.items(): assert sha(ROOT / p) == h, p
plan = read(ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json')
assert sum(r['accepted'] for r in plan['rounds']) == 33 and plan['fixedTaskCount'] == 48
write(out / 'registration.json', {'status': 'REGISTERED_SCOPED_REPAIR_AND_LIVE_REFERENCE_ONLY',
    'record': pointer, 'documents': changed, 'protected': protected, 'formalProgress': '33/48',
    'R17Scoped': '23/24', 'R18Scoped': '17/24', 'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'registration': str(out / 'registration.json'), 'formalProgress': '33/48', 'nextSession': 95577}))
