"""Record host construction separately from still-failing desktop adoption."""
import argparse
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
for key in ['host', 'methods', 'architecture']:
    parser.add_argument('--' + key, required=True)
args = vars(parser.parse_args())

def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))

def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def ref(path):
    return dict(path=str((ROOT / path).resolve()), sha256=sha(path))

reports = {key: read(path) for key, path in args.items()}
for key, report in reports.items():
    assert report['status'] == 'PASS', key
    for path, expected in {**report['hashes'], **report.get('artifactHashes', {})}.items():
        assert sha(path) == expected, path
    if key == 'methods':
        assert report['diagnostics'] == report['lintExitCode'] == 0
    else:
        assert report['failures'] == report['skips'] == report['changedInputs'] == []
        assert len(report['cases']) == (10 if key == 'host' else 4)
        assert all(case['status'] == 'PASS' for case in report['cases'])
baseline_path = Path('artifacts/engine-functional/R17/P88-01-workbench-complete-review/run-oqc0SR/result.json')
baseline = read(baseline_path)
assert baseline['scope'] == 'BASELINE' and baseline['status'] == 'FAIL'
assert len(baseline['failures']) == 2 and baseline['skips'] == baseline['changedInputs'] == []
assert baseline['cases'][2]['status'] == 'PASS'
for original, snapshot in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / snapshot) == baseline['hashes'][original], original
for path, expected in baseline['artifactHashes'].items():
    assert sha(path) == expected, path
parent = ROOT / 'artifacts/engine-functional/r17-workbench-review-host-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
record = dict(
    identity='r17-workbench-complete-review-host-record/2',
    status='HOST_PRECONDITIONS_VERIFIED_DESKTOP_ADOPTION_INCOMPLETE',
    contract=ref(Path('docs/design/R17-WORKBENCH-COMPLETE-REVIEW-CONTRACT-v2.json')),
    baseline=ref(baseline_path), recorder=ref(Path(__file__)),
    receipts={key: ref(Path(path)) for key, path in args.items()},
    priorPresentation=ref(Path('artifacts/engine-functional/r17-workbench-glb-record/record-5hqvk_o2/record.json')),
    source=ref(Path('studio/electron/workbench-change-review.ts')),
    hostCases=reports['host']['cases'],
    preservedFailures=[
        dict(receipt=ref(Path('artifacts/engine-functional/r17-workbench-review-host-methods/run-GAknZ3/result.json')), source=ref(Path('artifacts/engine-functional/r17-workbench-review-host-methods/run-GAknZ3/failed-source.ts')), reason='TypeScript control-flow narrowing required explicit return from the never-returning failure helper; no runtime assertion weakened.'),
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-review-host/run-7JXe4y/result.json')), checker=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-review-host/run-7JXe4y/failed-checker.mjs')), reason='Revision fault test used a nonexistent changeset directory; correcting it to the actual .aigame/local/changes record also removed the downstream live-session residue. Original production assertions retained.'),
    ],
    implementation=[
        'Host-created owner binds immutable complete proposal DTO, bounded acknowledged metadata pages, every exact file delivery nonce and explicit file confirmations. Completion alone does not approve.',
        'Text/resource reads use existing owned worker/native ports. GLB returns native byte evidence plus prepared geometry, not metadata-only success. Coordinator retains no duplicate file/media/geometry payloads.',
        'Eight sessions, eight pending pages and two active file reads reject excess without a queue. Cancellation/expiry/owner disposal retire pending state and block late evidence. Controlled reader timing and monotonic clock tests are fault controls, not native decoding or real-time qualification.',
        'One-shot complete receipt admits the unchanged domain approval path for the full operation set. Real two-file apply and addressed inverse restore the source; conflicts still reject.',
    ],
    remaining=[
        'Production Electron IPC/preload and common renderer review flow are not wired to this host yet. Ordinary desktop default remains legacy; both real Electron baseline failures remain unresolved until integration is complete.',
        'Bind actual metadata reconstruction, file presentation readiness and explicit reviewer actions to the coordinator. Migrate specialized approval entry points to that common usable flow, then enable desktop v2 and run ordinary Electron apply/inverse scenarios.',
        'Coordinator revision checks currently read and serialize the full domain DTO at validation boundaries. This is scoped correctness evidence, not a claim of constant per-page work, off-main metadata processing or performance qualification. Measure and resolve this recurring-work cost before qualifying the complete path.',
        'Whole workload/capacity, full R17 performance and formal R16/R18 dependencies remain. Second physical audio output remains deferred. No installation, publication or active-client replacement.',
    ],
    desktopAdoption=False, qualification='NOT_RUN', formalAdmission=False,
    formalProgress=dict(accepted=33, total=48),
    goalTurnClassification='PROGRESS: frozen actual desktop failures and implemented/tested host-owned review preconditions',
)
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes()
(out / 'status-before.json').write_bytes(before)
status = json.loads(before)
status['currentWorkbenchCompleteReviewHost'] = ref(path)
status['currentWorkbenchCompleteReviewFailureBaseline'] = ref(baseline_path)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(path), hostCases=10, desktopAdoption=False, formalProgress='33/48')))
