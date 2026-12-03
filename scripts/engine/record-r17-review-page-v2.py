"""Preserve the three-defect baseline and scope the one implemented fix."""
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
    for path, value in bindings.items():
        assert sha(path) == value, path


baseline_path = Path('artifacts/engine-functional/R17/P88-01-review-envelope-v2/run-4EmskD/result.json')
current_path = Path('artifacts/engine-functional/R17/P88-01-review-envelope-v2/run-BPBMYH/result.json')
controls_path = Path('artifacts/engine-functional/R17/P88-01-review-page-controls/run-Pc3Eik/result.json')
methods_path = Path('artifacts/engine-functional/r17-review-page-verification/run-D52sgs/result.json')
guard_path = Path('artifacts/r10-architecture/P68-01/run-br6Xur/result.json')
original_path = Path('artifacts/change-file-review-AQhK0q/result.json')
baseline, current, controls, methods, guard, original = map(read, [baseline_path, current_path, controls_path, methods_path, guard_path, original_path])
assert baseline['scope'] == 'BASELINE' and baseline['status'] == 'FAIL'
assert [c['status'] for c in baseline['cases']] == ['FAIL', 'FAIL', 'FAIL', 'PASS', 'PASS']
assert [c['status'] for c in current['cases']] == ['FAIL', 'FAIL', 'PASS', 'PASS', 'PASS']
assert [c['id'] for c in baseline['cases']] == [c['id'] for c in current['cases']]
assert baseline['changedInputs'] == baseline['skips'] == []
for path, snapshot in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / snapshot) == baseline['hashes'][path], path
verify(baseline['artifactHashes'])
for result in [current, controls, guard]:
    assert result['changedInputs'] == result['skips'] == []
    verify(result['hashes'])
    verify(result.get('artifactHashes', {}))
assert controls['status'] == guard['status'] == methods['status'] == 'PASS'
assert len(controls['cases']) == 6 and all(c['status'] == 'PASS' for c in controls['cases'])
assert len(guard['cases']) == 4 and all(c['status'] == 'PASS' for c in guard['cases'])
assert methods['diagnostics'] == methods['lintExitCode'] == 0
verify(methods['hashes'])
verify(methods['artifactHashes'])
assert original['passed'] and original['sourceUnchanged'] and original['bytes'] == 700012
verify(read(Path('artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json'))['protectedHashes'])


def observations(result):
    path = next(p for p in result['artifactHashes'] if p.endswith('observations.json'))
    return {o['id']: o for o in read(Path(path))['observations']}


before, after = observations(baseline), observations(current)
key = 'escaped-file-page-complete-envelope'
assert before[key]['reconstruction']['maxBytes'] == 426843
assert after[key]['reconstruction']['maxBytes'] == 262144
assert after[key]['reconstruction']['pages'] == 15
assert before[key]['reconstruction']['sha256'] == after[key]['reconstruction']['sha256']
assert after[key]['reconstruction']['oversize'] == []
parent = ROOT / 'artifacts/engine-functional/r17-review-page-record'
parent.mkdir(parents=True, exist_ok=True)
output = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
record = dict(
    identity='r17-review-page-current-record/2',
    status='SCOPED_FILE_PAGE_ENVELOPE_VERIFIED_TWO_FULL_REVIEW_FAILURES_REMAIN',
    profile=ref(Path('docs/testing/R17-REVIEW-ENVELOPE-PROFILE-v2.json')),
    baseline=ref(baseline_path), current=ref(current_path), controls=ref(controls_path),
    methods=ref(methods_path), dependencyGuard=ref(guard_path), originalFileReview=ref(original_path),
    baselineSourceSnapshots=len(baseline['sourceSnapshots']),
    measured=dict(beforeMaximumWireBytes=426843, afterMaximumWireBytes=262144,
                  utf16Units=300000, currentPages=15, reconstructedSha256=after[key]['reconstruction']['sha256']),
    productSources={p: sha(Path(p)) for p in ['studio/server/mcp-review-page.ts', 'studio/server/engine-mcp-server.ts']},
    passedScope='Actual MCP file pages including JSON-RPC id, LF, duplicated text/structured payload and escaping; complete file reconstruction, stale/out-of-scope rejection. Six boundary controls and original domain file-review regression. No source write or approval from reading.',
    preservedFailures=[dict(id=c['id'], error=c['error']) for c in current['cases'] if c['status'] == 'FAIL'],
    limitations=[
        'Full aggregate proposal pagination remains unavailable: two140000-byte files still reject CHANGESET_DIFF_BUDGET_EXCEEDED. The corresponding gate stops at admission; it does not yet test the unreachable whole-review lifecycle.',
        'change.read still returns481705-byte full response for120000-byte text; no silent truncation was introduced to make it pass.',
        'Complete-review version/manifest/page counts, missing-page detection, expiring cursor ownership and approval binding are NOT_IMPLEMENTED. Existing read_file pagination grants no approval.',
        'This increment adds no retained page cache or asynchronous queue. Memory peaks, full protocol cancellation/queue behavior, source/bundled parity and performance qualification remain NOT_RUN.',
        'Original large-asset and cache evidence predates the MCP transport source change; do not treat those full source bindings as current without a scope-specific refresh.'
    ],
    next='Freeze and implement full-review pagination and complete-review approval binding against the preserved failures, then cover actual propose/read-all/apply/addressed inverse with missing/stale/cross-session/cancel cases. Continue R16/R18 requirements separately.',
    qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33, total=48),
)
record_path = output / 'record.json'
record_path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
snapshot = status_path.read_bytes()
(output / 'status-before.json').write_bytes(snapshot)
status = json.loads(snapshot)
status['currentReviewEnvelope'] = ref(record_path)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(record_path), scopedCasesPassed=3, controls=6, remainingFailures=2, formalProgress='33/48')))
