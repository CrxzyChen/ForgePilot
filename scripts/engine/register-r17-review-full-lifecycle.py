"""Register a completed scoped diagnostic; never promote formal cases."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def ref(path):
    path = Path(path).resolve()
    return {'path': str(path), 'sha256': sha(path)}


driver_path = Path(sys.argv[1]).resolve()
driver = read(driver_path)
assert driver['status'] == 'SCOPED_REVIEW_FULL_DIAGNOSTIC_VERIFIED'
assert driver['terminal'] is True
assert [s['name'] for s in driver['steps']] == ['collector', 'verification', 'analysis']
for step in driver['steps']:
    assert step['terminal'] is True and step['code'] == 0 and step['signal'] is None
for path, digest in driver['inputs'].items():
    assert sha(path) == digest, path
matrix_path = Path(driver['matrix'])
matrix = read(matrix_path)
verification_path = matrix_path.parent / 'review-verified.json'
analysis_path = matrix_path.parent / 'review-analysis.json'
verification, analysis = read(verification_path), read(analysis_path)
assert verification['status'] == 'SCOPED_REVIEW_FULL_DIAGNOSTIC_VERIFIED'
expected = {'cells': 1, 'forward': 864, 'verifiedUndos': 864, 'actions': 6048, 'requiredSkips': 0, 'reviewCalls': 2592, 'exactActionJoins': 2592, 'workerRecords': 864, 'detailSpans': 6912}
assert {k: verification['coverage'][k] for k in expected} == expected
assert verification['coverage']['completeReplies'] >= 6048
assert analysis['coverage'] == verification['coverage']
assert len(analysis['samples']) == 2592 and len(analysis['groups']) == 48
assert len(analysis['detailGroups']) == 48
assert analysis['status'] == 'SCOPED_INSTRUMENTED_FULL_REVIEW_LIFECYCLE_ANALYZED'
assert analysis['verification'] == ref(verification_path)
assert verification['matrix'] == ref(matrix_path)
assert matrix['changedInputs'] == []
for path, digest in matrix['bindings'].items():
    assert sha(path) == digest, path
for group in analysis['groups']:
    assert group['handlerMs']['count'] == (8 if group['phase'] == 'warm' else 100)
assert all(r['qualification'] == 'NOT_RUN' and r['formalAdmission'] is False
           for r in [driver, matrix, verification, analysis])
base = Path('artifacts/engine-functional/r17-review-full-lifecycle')
preflight = read(base / 'preflight.json')
assert sha(preflight['controls']['path']) == preflight['controls']['sha256']
controls = read(preflight['controls']['path'])
assert controls['status'] == 'SCOPED_PRIVATE_REVIEW_DETAIL_CONTROLS_VERIFIED'
assert len(controls['controls']) == 10
for path, digest in controls['bindings'].items():
    assert sha(path) == digest, path
for path, digest in preflight['protectedHashes'].items():
    assert sha(path) == digest, path
status_path = Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json')
before = read(status_path)
after = copy.deepcopy(before)
out = Path(tempfile.mkdtemp(prefix='registration-', dir=base))
(out / 'status-before.json').write_bytes(status_path.read_bytes())
slow_actions = {(s['phase'], s['ordinal'], s['slot'], s['actionKind'])
                for s in analysis['aboveReferenceSamples']}
record = {'status': 'SCOPED_REVIEW_FULL_LIFECYCLE_REGISTERED', 'driver': ref(driver_path),
          'verification': ref(verification_path), 'analysis': ref(analysis_path),
          'coverage': verification['coverage'], 'aboveReferenceActionCount': len(slow_actions),
          'priorControlFailure': ref(base / 'control-failure-l0xwuiff/record.json'),
          'priorVerifierFailure': ref(base / 'verification-failure-8_cdm5od/record.json'),
          'observerControls': preflight['controls'],
          'preflight': ref(base / 'preflight.json'),
          'registrationScript': ref(__file__),
          'statusBefore': ref(out / 'status-before.json'),
          'limits': analysis['limits'], 'productionRepair': 'NONE_DIAGNOSTIC_ONLY',
          'qualification': 'NOT_RUN', 'formalAdmission': False}
record_path = out / 'record.json'
record_path.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
after['currentReviewFullLifecycleDiagnostic'] = {
    'status': record['status'], 'record': ref(record_path), 'coverage': record['coverage'],
    'aboveReferenceActionCount': len(slow_actions), 'qualification': 'NOT_RUN', 'formalAdmission': False}
after['next'] = ('Use the completed full-capture worker/approval detail diagnostic to select the next targeted repair; do not rerun either completed diagnostic. '
                 'A fresh instrumented full-mode run cannot clear the historical full-capture tails. '
                 'Retain all outliers and distinguish revision validation, worker request, and domain approval; '
                 'do not repeat the full 18-cell qualification without a demonstrated relevant repair. '
                 'GPU capture and second physical audio remain owner-deferred; formal dependencies and 33/48 unchanged.')
if before.get('currentOrdinaryApprovalIsolation', {}).get('implementation') == 'NOT_IMPLEMENTED':
    after['next'] = before['next']
for key in before:
    if key not in ['currentReviewFullLifecycleDiagnostic', 'next']:
        assert after[key] == before[key], key
status_path.write_text(json.dumps(after, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
assert read(status_path) == after
print(json.dumps({'record': str(record_path), 'status': record['status'],
                  'coverage': record['coverage'], 'aboveReferenceActionCount': len(slow_actions)}, ensure_ascii=False))
