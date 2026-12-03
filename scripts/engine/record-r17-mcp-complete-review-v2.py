"""Record real MCP complete-text review, retaining unmet capacity and binary scope."""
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


paths = dict(
    mcp=Path('artifacts/engine-functional/R17/P88-01-mcp-complete-review-v2/run-lttztK/result.json'),
    ledger=Path('artifacts/engine-functional/R17/P88-01-review-delivery-v2/run-kFHtOT/result.json'),
    pages=Path('artifacts/engine-functional/R17/P88-01-review-page-controls/run-Z3ZS7I/result.json'),
    methods=Path('artifacts/engine-functional/r17-mcp-complete-review-verification/run-PxBssO/result.json'),
    dependencyGuard=Path('artifacts/r10-architecture/P68-01/run-686aqj/result.json'),
    originalFileReview=Path('artifacts/change-file-review-VufQfj/result.json'),
    comparison=Path('artifacts/engine-functional/R17/P88-01-review-envelope-v2/run-WhoUsu/result.json'),
    preservedInitialRun=Path('artifacts/engine-functional/R17/P88-01-mcp-complete-review-v2/run-BtPjFn/result.json'),
)
data = {key: read(path) for key, path in paths.items()}
for key, count in dict(mcp=7, ledger=9, pages=6, dependencyGuard=4).items():
    result = data[key]
    assert result['status'] == 'PASS' and len(result['cases']) == count
    assert all(c['status'] == 'PASS' for c in result['cases'])
    assert result['changedInputs'] == result['skips'] == []
    verify(result['hashes'])
    verify(result.get('artifactHashes', {}))
method = data['methods']
assert method['status'] == 'PASS' and method['diagnostics'] == method['lintExitCode'] == 0
verify(method['hashes'])
verify(method['artifactHashes'])
assert data['originalFileReview']['passed'] and data['originalFileReview']['sourceUnchanged']
comparison = data['comparison']
assert [c['status'] for c in comparison['cases']] == ['FAIL', 'PASS', 'PASS', 'PASS', 'FAIL']
assert comparison['changedInputs'] == comparison['skips'] == []
verify(comparison['hashes'])
verify(comparison['artifactHashes'])
initial = data['preservedInitialRun']
assert initial['status'] == 'FAIL' and len(initial['failures']) == 1
assert initial['failures'][0]['id'] == 'actual-complete-review-apply-and-addressed-inverse'
snap_path = paths['preservedInitialRun'].with_name('failure-snapshot-binding.json')
snapshot = read(snap_path)
assert snapshot['hashes'] == initial['hashes']
for path, copied in snapshot['sourceSnapshots'].items():
    assert sha(Path(copied)) == snapshot['hashes'][path], path
verify(initial['artifactHashes'])
wire_count, max_wire = 0, 0
for path in data['mcp']['artifactHashes']:
    if path.endswith('.jsonl'):
        for line in (ROOT / path).read_bytes().splitlines(keepends=True):
            assert len(line) <= 262144
            json.loads(line)
            wire_count += 1
            max_wire = max(max_wire, len(line))
assert wire_count == 175 and max_wire == 241900
verify(read(Path('artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json'))['protectedHashes'])
parent = ROOT / 'artifacts/engine-functional/r17-mcp-complete-review-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
record = dict(
    identity='r17-mcp-complete-review-record/2', status='ACTUAL_MCP_COMPLETE_TEXT_REVIEW_VERIFIED_AGGREGATE_ADMISSION_PENDING',
    contract=ref(Path('docs/design/R17-MCP-COMPLETE-REVIEW-CONTRACT-v2.json')),
    receipts={key: ref(path) for key, path in paths.items()}, preservedFailureSources=ref(snap_path),
    correction='Initial observer assumed the smaller inverse must also auto-page. Its241900-byte inline DTO correctly fits the frozen256KiB limit. Use advertised explicit review_open for that inverse while retaining automatic manifest assertion for the large forward read. Original failure and775 pre-fix inputs remain; exact apply/inverse restoration expectations are unchanged.',
    measurement=dict(actualWireResponses=wire_count, maximumCompleteUtf8Bytes=max_wire, fullDtoPages=15, omittedTextPages=45),
    productSources={p: sha(Path(p)) for p in [
        'studio/server/engine-mcp-server.ts', 'studio/server/mcp-change-review.ts',
        'studio/server/review-delivery-store.ts', 'studio/workspace/changesets/index.ts']},
    coverage='Real MCP source entry: complete DTO/all file text, full snapshot/file hashes, sent-page ledger, missing proof/page/wrong-hash refusal, same-process receipts, cancel/cross-process conflict rejection, original audit/native authority, apply and addressed inverse. Failed write/canceled output cannot commit delivery; nine oversized manifest outputs retire sessions. Seven new cases, nine ledger controls, six file-page controls and original domain review regression pass.',
    legacyComparisons=[
        dict(id='aggregate-preview-over-one-page', status='FAIL', meaning='Real capacity remains unimplemented: two140000-byte files still exceed ordinary aggregate diff admission.'),
        dict(id='full-read-complete-envelope', status='PASS', meaning='Now returns bounded versioned manifest. New complete-text journey verifies reconstruction and authorized mutation, beyond the legacy size-only assertion.'),
        dict(id='stale-and-out-of-scope-read-rejected', status='FAIL', meaning='Both rejection assertions passed; final legacy direct DTO.approval===null assertion now sees a versioned manifest. Original assertion/result retained. New snapshot reconstruction verifies change.approval===null and missing review proof prevents source writes.')
    ],
    limitations=[
        'Ordinary aggregate-diff admission is unchanged; versioned >256KiB multi-file proposal support remains pending.',
        'Binary/invalid-UTF8 full review explicitly rejects; structured binary asset evidence integration remains NOT_IMPLEMENTED. Do not call this complete binary authoring support.',
        'Eight page responses may be in flight by implementation guard; sustained queue/backpressure and cancellation-load qualification are NOT_RUN.',
        'Session expiry/ownership controls are internal tests; live wall-clock expiry, native Studio bridge integration and bundled-source parity still need applicable evidence.',
        'Actual transient serialization memory/RSS, working-set peaks and v2 performance qualification remain NOT_RUN. Byte and retention counters are not RSS.',
        'Earlier source-bound cache, asset and authoring receipts remain historical after these shared source changes until scope-specific refresh.'
    ],
    next='Freeze and implement versioned aggregate preview admission using the original two-file failure baseline, keep old rejection assertions and original source/operation/file budgets, and run complete paged apply/atomic inverse. Then add structured binary evidence and bridge/bundled lifecycle coverage before performance qualification.',
    qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33, total=48),
)
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes()
(out / 'status-before.json').write_bytes(before)
status = json.loads(before)
status['currentMcpCompleteReview'] = ref(path)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(path), mcpCases=7, ledgerControls=9, filePageControls=6, actualWireResponses=wire_count, maxWireBytes=max_wire, formalProgress='33/48')))
