"""Record versioned paged admission without promoting an R17 task or performance gate."""
import hashlib
import json
import tempfile
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))


@lru_cache(maxsize=None)
def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return dict(path=str(ROOT / path), sha256=sha(path))


def verify(bindings):
    for path, expected in bindings.items():
        assert sha(Path(path)) == expected, path


paths = dict(
    baseline=Path('artifacts/engine-functional/R17/P88-01-paged-proposal-admission-v2/run-2Y7T63/result.json'),
    journey=Path('artifacts/engine-functional/R17/P88-01-paged-proposal-admission-v2/run-c4d3me/result.json'),
    controls=Path('artifacts/engine-functional/R17/P88-01-paged-admission-controls/run-lZTPzM/result.json'),
    legacyDiff=Path('artifacts/engine-functional/R17/P88-01-changeset-diff/run-B0SGhQ/result.json'),
    legacyEncoding=Path('artifacts/engine-functional/R17/P88-01-diff-encoding-boundaries/run-lyIZmb/result.json'),
    originalTransactions=Path('artifacts/engine-functional/R17/P88-01-changeset-regressions/run-NNxtNh/result.json'),
    completeReview=Path('artifacts/engine-functional/R17/P88-01-mcp-complete-review-v2/run-fcmjcv/result.json'),
    comparison=Path('artifacts/engine-functional/R17/P88-01-review-envelope-v2/run-upMvAq/result.json'),
    methods=Path('artifacts/engine-functional/r17-paged-admission-verification/run-cpC8pp/result.json'),
    dependencyGuard=Path('artifacts/r10-architecture/P68-01/run-to9K3s/result.json'),
)
data = {key: read(path) for key, path in paths.items()}
baseline = data['baseline']
assert baseline['scope'] == 'BASELINE' and baseline['status'] == 'FAIL'
assert len(baseline['cases']) == 4 and all(c['status'] == 'FAIL' for c in baseline['cases'])
assert baseline['changedInputs'] == baseline['skips'] == []
for path, copy in baseline['sourceSnapshots'].items():
    assert sha(paths['baseline'].parent / copy) == baseline['hashes'][path], path
verify(baseline['artifactHashes'])
observed = read(Path(next(p for p in baseline['artifactHashes'] if p.endswith('observations.json'))))
assert len(observed['observations']) == 4
for case in observed['observations']:
    assert [o['entry'] for o in case['outcomes']] == ['direct', 'shared', 'mcp']
    assert all(o['code'] == 'CHANGESET_DIFF_BUDGET_EXCEEDED' for o in case['outcomes'])
counts = dict(journey=4, controls=6, legacyDiff=8, legacyEncoding=4, originalTransactions=3, completeReview=7, dependencyGuard=4)
for key, count in counts.items():
    result = data[key]
    assert result['status'] == 'PASS' and len(result['cases']) == count
    assert all(c['status'] == 'PASS' for c in result['cases'])
    assert result['changedInputs'] == result['skips'] == []
    verify(result['hashes'])
    verify(result.get('artifactHashes', {}))
assert [c['id'] for c in data['journey']['cases']] == [c['id'] for c in baseline['cases']]
for case in data['journey']['cases']:
    assert case['details']['restored'] and case['details']['appliedTransaction']
    assert all(o['status'] == 'ACCEPTED' for o in case['details']['outcomes'])
transactions = data['originalTransactions']['cases']
assert transactions[2]['details']['recoveryCases'] == 8
assert len(transactions[2]['details']['checks']) == 8
for item in transactions[2]['details']['checks']:
    assert item['passed']
method = data['methods']
assert method['status'] == 'PASS' and method['diagnostics'] == method['lintExitCode'] == 0
verify(method['hashes'])
verify(method['artifactHashes'])
comparison = data['comparison']
assert [c['status'] for c in comparison['cases']] == ['PASS', 'PASS', 'PASS', 'PASS', 'FAIL']
assert comparison['changedInputs'] == comparison['skips'] == []
verify(comparison['hashes'])
verify(comparison['artifactHashes'])
wire_count, max_wire = 0, 0
for path in data['journey']['artifactHashes']:
    if path.endswith('.jsonl'):
        for line in (ROOT / path).read_bytes().splitlines(keepends=True):
            json.loads(line)
            assert len(line) <= 262144
            wire_count += 1
            max_wire = max(max_wire, len(line))
assert wire_count == 246 and max_wire == 67108
verify(read(Path('artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json'))['protectedHashes'])
parent = ROOT / 'artifacts/engine-functional/r17-paged-admission-record'
parent.mkdir(parents=True, exist_ok=True)
output = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
record = dict(
    identity='r17-paged-proposal-admission-record/2', status='VERSIONED_AGGREGATE_TEXT_REVIEW_AND_ATOMIC_TRANSACTIONS_VERIFIED',
    contract=ref(Path('docs/design/R17-PAGED-PROPOSAL-ADMISSION-CONTRACT-v2.json')),
    receipts={key: ref(path) for key, path in paths.items()},
    baseline=dict(rejectedCases=4, rejectedPathsPerCase=3, immutableInputs=len(baseline['sourceSnapshots']), error='CHANGESET_DIFF_BUDGET_EXCEEDED'),
    wire=dict(actualResponseLines=wire_count, maximumCompleteUtf8Bytes=max_wire, limitBytes=262144),
    scenarios=[dict(id=c['id'], files=c['details']['atomicFiles'], roundTripPages=c['details']['pages'], transactionId=c['details']['appliedTransaction'], restored=c['details']['restored']) for c in data['journey']['cases']],
    productSources={p: sha(Path(p)) for p in [
        'studio/contracts/commands/changesets.ts', 'studio/workspace/changesets/proposal-admission.ts',
        'studio/workspace/changesets/index.ts', 'studio/server/engine-mcp-server.ts']},
    coverage='Current direct/shared opt-in and ordinary MCP default v2 preserve complete diffs and one atomic transaction for four original over-limit scenes. Full paged snapshots match exact direct/shared files; missing proof rejects; apply and addressed inverse restore original fingerprints. Version survives worker transfer/durable reopen, proposal and approval hashes bind it, protocol tampering rejects. Original16-operation/16-file/input budgets, source conflicts and failed-candidate isolation remain.',
    legacy='Unversioned service paths retain original aggregate256KiB semantics: original8 diff and4 encoding cases pass unchanged. Original authority/isolation/recovery runner passes including all8 original crash boundaries. Current old envelope comparison is4/5: only its stale/out-of-scope case still expects DTO.approval at the top level instead of the versioned manifest; its two rejection assertions pass. The unchanged failure is retained, and the current complete-review suite verifies no approval inside the reconstructed DTO.',
    limitations=[
        'Studio UI default remains unversioned until its full-review path is adopted and verified; direct/shared v2 and ordinary source MCP evidence does not establish UI or bundled parity.',
        'Structured binary full-review evidence remains NOT_IMPLEMENTED and the text-review path fails closed. No binary authoring capacity qualification is claimed.',
        'Large input/source/selected-byte budgets and review-store retention/TTL/session limits remain. A proposal at other maxima may still receive a structured complete-review capacity error; broader capacity profiles remain unqualified.',
        'No transaction splitting or new universal file/operation limit was introduced. Original addressed legacy recovery exceptions are preserved.',
        'Working-memory peaks, complete-envelope diagnostic capacity, sustained queue/cancel load, v2 latency and R16/R18 performance qualification remain NOT_RUN.'
    ],
    next='Complete structured binary/asset review and adopt the full review path in applicable Studio/bundled hosts. Measure capacity and allocation/latency profiles without treating the scoped source-MCP passes as full P88 or R17 acceptance; continue R16/R18 independently where executable.',
    qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33, total=48),
)
path = output / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes()
(output / 'status-before.json').write_bytes(before)
status = json.loads(before)
status['currentPagedProposalAdmission'] = ref(path)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(path), scenarios=4, controls=6, legacyDiffAndEncoding=12, originalCrashBoundaries=8, wireResponses=wire_count, maxWireBytes=max_wire, formalProgress='33/48')))
