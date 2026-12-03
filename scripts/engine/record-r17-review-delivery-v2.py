"""Bind internal delivery evidence without admitting the unfinished public protocol."""
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return dict(path=str(ROOT / path), sha256=sha(path))


def verify(bindings):
    for path, expected in bindings.items():
        assert sha(path) == expected, path


gate_path = Path('artifacts/engine-functional/R17/P88-01-review-delivery-v2/run-hCWsPq/result.json')
method_path = Path('artifacts/engine-functional/r17-review-delivery-verification/run-O0wxJs/result.json')
guard_path = Path('artifacts/r10-architecture/P68-01/run-ey7rJL/result.json')
failure_path = Path('artifacts/engine-functional/R17/P88-01-review-delivery-v2/run-JDsgV7/result.json')
snapshot_path = failure_path.with_name('failure-snapshot-binding.json')
gate, method, guard, failure, snapshot = map(read, [gate_path, method_path, guard_path, failure_path, snapshot_path])
for result in [gate, guard]:
    assert result['status'] == 'PASS' and result['changedInputs'] == result['skips'] == []
    assert all(c['status'] == 'PASS' for c in result['cases'])
    verify(result['hashes'])
assert len(gate['cases']) == 9 and len(guard['cases']) == 4
assert gate['cases'][0]['details']['approval'] is None and gate['cases'][0]['details']['sourceUnchanged']
assert method['status'] == 'PASS' and method['diagnostics'] == method['lintExitCode'] == 0
verify(method['hashes'])
verify(method['artifactHashes'])
assert failure['status'] == 'FAIL' and len(failure['failures']) == 1
assert failure['failures'][0]['id'] == 'actual-changeset-snapshot-reconstruction-no-approval'
assert failure['changedInputs'] == failure['skips'] == []
assert snapshot['hashes'] == failure['hashes']
for path, copied in snapshot['sourceSnapshots'].items():
    assert sha(Path(copied)) == snapshot['hashes'][path], path

status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
previous = status_path.read_bytes()
status = json.loads(previous)
public_record_ref = status['currentReviewEnvelope']
assert sha(Path(public_record_ref['path'])) == public_record_ref['sha256']
public_record = read(Path(public_record_ref['path']))
public_gate = read(Path(public_record['current']['path']))
verify(public_gate['hashes'])
verify(public_gate['artifactHashes'])
assert [c['status'] for c in public_gate['cases']] == ['FAIL', 'FAIL', 'PASS', 'PASS', 'PASS']
assert 'studio/server/review-delivery-store.ts' not in public_gate['hashes']
verify(read(Path('artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json'))['protectedHashes'])
parent = ROOT / 'artifacts/engine-functional/r17-review-delivery-record'
parent.mkdir(parents=True, exist_ok=True)
output = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
record = dict(
    identity='r17-review-delivery-current-record/2', status='INTERNAL_COMPONENT_VERIFIED_PUBLIC_INTEGRATION_REQUIRED',
    contract=ref(Path('docs/design/R17-REVIEW-DELIVERY-CONTRACT-v2.json')),
    gate=ref(gate_path), method=ref(method_path), dependencyGuard=ref(guard_path),
    preservedFailure=ref(failure_path), failureSourceSnapshots=ref(snapshot_path),
    correction='The actual ChangeSet structurally satisfied ReviewBinding but contained extra fields. Spreading that object leaked the full snapshot into every manifest/page. Copy only id/proposalHash/baseFingerprint. Preserved actual failed run and587 unchanged pre-fix input snapshots; test assertions unchanged.',
    production=ref(Path('studio/server/review-delivery-store.ts')),
    originalPublicEnvelopeRecord=public_record_ref,
    measuredScope='Nine internal component cases: actual domain proposal snapshot reconstructed, exact JSON envelope sizing, Unicode/escaping, duplicate/missing/out-of-order pages, owner and revision isolation, completion/one-shot receipts, abort/cancel/timer expiry/disposal and actual128MiB UTF8/UTF16 retention boundaries. The domain proposal stayed awaiting approval and project bytes unchanged.',
    limitations=[
        'No public tool imports this component yet. Original MCP aggregate-proposal rejection and oversized complete-read failures remain unchanged; no default-path delivery or whole-review acceptance is claimed.',
        'A delivery receipt proves only all admitted snapshot pages were generated for the host. MCP integration must commit delivery consistently with output/cancellation and retain native authorization; this is not a proof of human comprehension or an approval grant.',
        'Complete file/asset evidence for null/omitted binary or large text previews is still required; a delivered DTO alone cannot stand in for it.',
        'Retention counters and boundary rejection are not measured process RSS, transient serialization peaks, source/bundled parity or performance qualification.',
        'Expiry was exercised through the real timer callback under Node controlled timer advancement, not by waiting five wall-clock minutes.'
    ],
    next='Integrate versioned full-review manifests/pages/completion with MCP output, cancellation and native apply authorization. Cover complete before/after file or structured asset evidence and actual propose/apply/addressed rollback; then admit aggregate previews under the versioned path and preserve legacy tests.',
    qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33, total=48),
)
record_path = output / 'record.json'
record_path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
(output / 'status-before.json').write_bytes(previous)
status['currentReviewDelivery'] = ref(record_path)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(record_path), internalCases=9, publicIntegration=False, remainingPublicFailures=2, formalProgress='33/48')))
