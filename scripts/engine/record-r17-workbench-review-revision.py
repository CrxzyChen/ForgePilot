import argparse
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
COUNTS = dict(workload=8, host=10, ui=1, resources=1, text=1, glb=1, admission=6, transactions=3, architecture=4)
for key in [*COUNTS, 'methods']:
    parser.add_argument('--' + key, required=True)
args = vars(parser.parse_args())

def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))

def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()

def ref(path):
    return dict(path=str((ROOT / path).resolve()), sha256=sha(path))

reports = {key: read(path) for key, path in args.items()}
for key, report in reports.items():
    assert report['status'] == 'PASS', key
    for path, digest in {**report['hashes'], **report.get('artifactHashes', {})}.items():
        assert sha(path) == digest, (key, path)
    if key == 'methods':
        assert report['diagnostics'] == report['lintExitCode'] == 0
        assert len(report['sharedChecks']) == 2 and all(c['exitCode'] == 0 for c in report['sharedChecks'])
    else:
        assert report['failures'] == report['skips'] == report['changedInputs'] == []
        assert len(report['cases']) == COUNTS[key]
        assert all(c['status'] == 'PASS' for c in report['cases'])

for key, count, extra in [('ui', 18, 0), ('resources', 8, 4), ('text', 10, 0), ('glb', 1, 8)]:
    inner = reports[key]['cases'][0]['details']
    assert inner['errors'] == [] and len(inner['cases']) == count
    additional = inner.get('formatCases', []) if key == 'resources' else inner.get('interactionCases', []) if key == 'glb' else []
    assert len(additional) == extra
    assert all(c['status'] == 'PASS' for c in inner['cases'] + additional)
    assert inner['sourceRestored' if key == 'ui' else 'sourceUnchanged']

metrics = [c['details'] for c in reports['workload']['cases'][:3]]
for value in metrics:
    assert all(value[key] == 0 for key in ['reads', 'parses', 'clones', 'serializations'])
    assert len(value['validations']) == value['pages'] * 2
    assert all(v['bytes'] > 0 and v['chunks'] > 0 and v['maxChunkBytes'] == 65536 for v in value['validations'])

baseline_path = Path('artifacts/engine-functional/R17/P88-01-workbench-review-revision/run-8970oq/result.json')
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 3
assert baseline['skips'] == baseline['changedInputs'] == []
for path, snapshot in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / snapshot) == baseline['hashes'][path]
for path, digest in baseline['artifactHashes'].items():
    assert sha(path) == digest

failure_path = Path('artifacts/engine-functional/R17/P88-01-workbench-review-revision/run-tHFC6x/result.json')
failure = read(failure_path)
host_path = next(path for path in failure['hashes'] if path.replace('\\', '/').endswith('/workbench-change-review.ts'))
assert sha(failure_path.parent / 'failed-host.ts') == failure['hashes'][host_path]
assert sha(failure_path.parent / 'failed-checker.mjs') == failure['hashes']['scripts/engine/check-r17-workbench-review-revision.mjs']

parent = ROOT / 'artifacts/engine-functional/r17-workbench-review-revision-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
record = dict(
    identity='r17-workbench-review-revision-record/2', status='SCOPED_RECURRING_DTO_WORKLOAD_AND_DESKTOP_REGRESSIONS_VERIFIED',
    contract=ref(Path('docs/design/R17-WORKBENCH-REVIEW-REVISION-CONTRACT-v2.json')),
    extends=ref(Path('artifacts/engine-functional/r17-workbench-complete-review-record/record-lzcahje3/record.json')),
    frozenFailure=ref(baseline_path), recorder=ref(Path(__file__)),
    receipts={key: ref(Path(path)) for key, path in args.items()}, measurements=metrics,
    changes=[
        'One-time snapshot binds the decoded full DTO to its exact durable bytes. The coordinator retains only revision identity, file paths and operation ids in addition to its existing bounded serialized snapshot.',
        'Page, acknowledgement, file confirmation and completion validate the durable content with bounded asynchronous reads and SHA-256, with no recurring whole-DTO read/parse/clone/serialization. Content hashing remains O(record bytes), with 64KiB main-thread hash chunks; this is not zero I/O or fully off-main computation.',
        'Same-size edits with restored mtime, status/selection edits, atomic replacement and deletion invalidate. Descriptor/path identity and revision metadata supplement, never replace, the content digest. Byte-identical replacement completed before validation remains valid.',
        'At most two validations run concurrently with explicit busy rejection and no queue. Retirement aborts outstanding validation, whose descriptors close before approval atomically replaces the durable record. Rereads synchronously reserve their slot and invalidate old confirmations before awaiting validation.',
        'The domain checks the expected durable revision before approval, after actual asynchronous animation preparation and before save. Receipt replay/concurrent approval remains one-shot. Original transaction authority, source conflict, apply/inverse, and crash recovery checks pass.',
    ],
    preservedFailures=[
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-review-revision/run-5QyoWB/result.json')), checker=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-review-revision/run-5QyoWB/failed-checker.mjs')), reason='Expiry retires the session and aborts concurrent validation; either explicit unknown-session or AbortError is valid. Corrected the new overly narrow error expectation while retaining no-delivery/no-session assertions.'),
        dict(receipt=ref(failure_path), host=ref(failure_path.parent / 'failed-host.ts'), checker=ref(failure_path.parent / 'failed-checker.mjs'), diagnostic=ref(Path('artifacts/engine-functional/r17-workbench-review-revision/run-UEOKNF/concurrent-approval.json')), reason='Actual Windows EPERM: a second validation descriptor prevented atomic approval rename. Fixed by retiring same-proposal sessions and draining validation descriptors before domain approval; did not weaken the exactly-one-success assertion.'),
        dict(receipt=ref(Path('artifacts/engine-functional/r17-workbench-resource-verification/run-7iZzk4/result.json')), checker=ref(Path('artifacts/engine-functional/r17-workbench-resource-verification/run-7iZzk4/failed-checker.mjs')), reason='New checker lint found await of synchronous open and captured unbound methods. Bound captured methods explicitly and removed the unnecessary await.'),
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-complete-review-ui/run-DPMRfZ/result.json')), checker=ref(Path('artifacts/engine-functional/r17-workbench-complete-review/run-Q6ZvRn/failed-checker.mjs')), reason='Resource fixture invocation omitted the four extended media formats, producing only 14/18 UI cases. Final evidence includes all four; the complete-flow checker now rejects missing fixture coverage before launch.'),
    ],
    counts={**COUNTS, 'desktopUi': 18, 'resourceUi': 12, 'textUi': 10, 'modelUi': 9},
    limitations=[
        'Scoped workload and functional regression evidence only. Full R17 workload/capacity, memory, input latency and reference-machine performance qualification remain NOT_RUN.',
        'Exact external content checks still read and hash the full durable record at each action; aggregate bytes/chunks are reported. One-time open and final domain materialization/approval still perform full processing. No claim of constant-time validation or complete main-thread isolation.',
        'Automated owned-fixture review is not human semantic review, media quality evaluation or physical audio audibility. Specialized editors share the common flow; not every editor journey was independently rerun.',
        'Existing two historical original glTF assertion failures remain in the prior audit. R16 formal dependency and deferred second physical audio output remain unchanged. No installation, publication or active-client replacement.',
    ],
    next='Continue R17 full workload/capacity and real input/memory/performance qualification, including measured one-time admission/approval costs and recurring durable-byte validation; then remaining executable R16/R18 work.',
    qualification='SCOPED_WORKLOAD_ONLY_FULL_QUALIFICATION_NOT_RUN', formalAdmission=False,
    formalProgress=dict(accepted=33, total=48),
)
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes(); (out / 'status-before.json').write_bytes(before)
status = json.loads(before)
for key in ['currentWorkbenchCompleteReview', 'currentWorkbenchCompleteReviewHost', 'currentWorkbenchFileReview', 'currentWorkbenchResourceReview', 'currentWorkbenchGlbReview', 'currentWorkbenchReviewRevision']:
    status[key] = ref(path)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(path), workloadCases=8, desktopUiCases=18, formalProgress='33/48')))
