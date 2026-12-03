"""Bind exact Workbench text review evidence without promoting round acceptance."""
import argparse
import hashlib
import json
import tempfile
from pathlib import Path
from functools import lru_cache

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('--ui', required=True)
parser.add_argument('--methods', required=True)
args = parser.parse_args()

def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))

@lru_cache(maxsize=None)
def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def ref(path):
    return dict(path=str((ROOT / path).resolve()), sha256=sha(Path(path)))

def verify(bindings):
    for path, expected in bindings.items():
        assert sha(Path(path)) == expected, path

paths = dict(
    workbench=args.ui,
    methods=args.methods,
    controls='artifacts/engine-functional/R17/P88-01-workbench-review-controls/run-JA4pZW/result.json',
    transactions='artifacts/engine-functional/R17/P88-01-changeset-regressions/run-Znkj65/result.json',
    architecture='artifacts/r10-architecture/P68-01/run-Ybugvx/result.json',
)
reports = {key: read(path) for key, path in paths.items()}
for key, expected in [('workbench', 1), ('controls', 9), ('transactions', 3), ('architecture', 4)]:
    report = reports[key]
    assert report['status'] == 'PASS' and len(report['cases']) == expected
    assert all(case['status'] == 'PASS' for case in report['cases'])
    assert report['failures'] == report['skips'] == report['changedInputs'] == []
    verify(report['hashes'])
    verify(report.get('artifactHashes', {}))
methods = reports['methods']
assert methods['status'] == 'PASS' and methods['diagnostics'] == methods['lintExitCode'] == 0
verify(methods['hashes']); verify(methods['artifactHashes'])
ui = reports['workbench']['cases'][0]['details']
assert len(ui['cases']) == 10 and ui['errors'] == [] and ui['sourceUnchanged']
assert all(case['status'] == 'PASS' for case in ui['cases'])
baseline_path = Path('artifacts/engine-functional/R17/P88-01-workbench-file-review/run-tP4mnj/result.json')
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and baseline['scope'] == 'BASELINE'
for original, snapshot in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / snapshot) == baseline['hashes'][original]
baseline_ui = read(next(path for path in baseline['artifactHashes'] if path.endswith('ui-result.json')))
assert len(baseline_ui['cases']) == 2 and baseline_ui['errors'] == []
assert all(case['status'] == 'FAIL' for case in baseline_ui['cases'])
clipping_path = Path('artifacts/engine-functional/R17/P88-01-workbench-file-review/run-5zEYoo/result.json')
clipping = read(clipping_path)
assert clipping['scope'] == 'BASELINE' and clipping['status'] == 'FAIL'
for original, snapshot in clipping['sourceSnapshots'].items():
    assert sha(clipping_path.parent / snapshot) == clipping['hashes'][original]
clipping_ui = read(next(path for path in clipping['artifactHashes'] if path.endswith('ui-result.json')))
assert len(clipping_ui['cases']) == 9 and clipping_ui['errors'] == []
assert [case['id'] for case in clipping_ui['cases'] if case['status'] == 'FAIL'] == ['inline-deleted-text-survives-origin-offset-clipping']

parent = ROOT / 'artifacts/engine-functional/r17-workbench-review-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
record = dict(
    identity='r17-workbench-file-review-record/2',
    status='COMPLETE_TEXT_INITIAL_RESTORE_ERROR_RETRY_AND_CANCELLATION_VERIFIED',
    contract=ref(Path('docs/design/R17-WORKBENCH-FILE-REVIEW-CONTRACT-v2.json')),
    recorder=ref(Path(__file__)), receipts={key: ref(Path(path)) for key, path in paths.items()},
    frozenFailure=ref(baseline_path),
    frozenClippingFailure=ref(clipping_path),
    clippingContract=ref(Path('docs/design/R17-WORKBENCH-INLINE-CLIPPING-CONTRACT-v1.json')),
    failure='Real ordinary Electron initial/restored Monaco models contained zero characters for both sides of an omitted large Unicode diff.',
    implementation=[
        'Exact proposal id/hash/path and complete before/after evidence pass through a trusted local IPC port and the ordinary bundled preview child process. Renderer independently checks complete lengths, absence and UTF8 hashes before creating models.',
        'Initial and restored tabs share the same loader. Close/switch cancels owned work; closed models and Workbench text state are released. Failure remains explicit with retry; binary text review never fabricates empty content.',
        'No approval, native authority, transaction, public MCP byte budget or global UI v2 admission rule changes.',
        'A real screenshot exposed Monaco inline deleted-code zones being clipped after its large-coordinate origin shift. A narrowly scoped CSS rule removes inner overflow and paint clipping, preserving size/layout/style containment and outer scrolling viewport clipping; large inline scrolling, side-by-side and small-file visibility are exercised.',
    ],
    scopedCases=dict(realWorkbench=10,workerRendererAndOriginalReview=9,originalTransactions=3,architecture=4),
    realWorkbenchCases=ui['cases'], versions=ui['versions'],
    originalRegressionNote='The unchanged legacy preview script initially rejected its historical SDK fixture. A saved copy replaces only the fixture location and relative import URLs; all original assertions execute against a current Game SDK fixture. Original files and historical artifacts remain unchanged.',
    methodFailures=[
        dict(receipt=ref(Path('artifacts/engine-functional/r17-workbench-file-review-verification/run-tv0Ck5/result.json')),reason='414 diagnostics: standalone checker omitted renderer ambient declarations; no product acceptance claim.'),
        dict(receipt=ref(Path('artifacts/engine-functional/r17-workbench-file-review-verification/run-fW7Aza/result.json')),reason='411 diagnostics: vite-env alone does not declare Window.aiGameStudio; adding actual electron/global.d.ts resolves the checker closure.'),
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-review-controls/run-VKKdrZ/result.json')),checker=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-review-controls/run-VKKdrZ/failed-checker.mjs')),reason='7/9: wrapper misread original passed result, and unchanged preview test rejected its historical SDK fixture.'),
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-file-review/run-Sz8K25/result.json')),probe=ref(Path('artifacts/engine-functional/r17-workbench-file-review/run-Y3RFRF/failed-probe.mjs')),reason='Test observer mistakenly read success.data instead of success.value; timed out. Corrected observer and actual tab-button selector before rerun.'),
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-file-review/run-oCczz2/result.json')),probe=ref(Path('artifacts/engine-functional/r17-workbench-file-review/run-6Zk6k6/failed-probe.mjs')),reason='Text is visually restored and clipping assertions pass. Synthetic Chromium WheelEvent has legacy wheelDeltaY=0, which installed Monaco reads before deltaY. Final test supplies equivalent modern/legacy deltas to the actual DOM wheel handler; no scrolling behavior is mocked.'),
    ],
    preservedFirstClippingFix=dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-file-review/run-YZLCs7/result.json')),styles=ref(Path('artifacts/engine-functional/r17-workbench-file-review/run-ARKGHH/failed-styles.css')),probe=ref(Path('artifacts/engine-functional/r17-workbench-file-review/run-ARKGHH/failed-probe.mjs')),reason='The first scoped stylesheet selector did not override Monaco inline overflow:hidden. Actual clipping and scroll visibility assertions still failed. The final rule explicitly overrides that inline property; outer viewport clipping remains verified.'),
    preservedIntermediateVisualFailure=dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-file-review/run-7I8Swf/result.json')),styles=ref(Path('artifacts/engine-functional/r17-workbench-file-review/run-ATytDq/failed-styles.css')),probe=ref(Path('artifacts/engine-functional/r17-workbench-file-review/run-ATytDq/failed-probe.mjs')),reason='Overflow-only geometry passed while the actual screenshot remained blank because Monaco also sets contain:strict. Final visibility checks include paint containment. Native wheel injection did not scroll this inactive window; the final probe dispatches a wheel event to the ordinary Monaco DOM handler and verifies actual visible text before/after scrolling.'),
    limitations=[
        'Text-file review only. Binary resources explicitly remain unavailable in this text view; native MCP binary evidence does not establish Workbench binary presentation or human visual/audio review.',
        'Existing 32MiB selected-side limit and two owned preview slots remain. Closed-model and scratch checks do not establish memory peak/trend, maximum capacity, queue-load or latency qualification.',
        'Private ordinary Electron build only; no package, installation, publication or active client replacement. Initial/restored model hashes and real interaction checks do not grant approval.',
        'UI controls are driven through their actual DOM handlers in a real isolated Electron window. Synthetic wheel input and screenshots establish functional scrolling/display, not physical input latency or device qualification.',
        'Global Workbench v2 proposal admission and full binary UI review remain incomplete. Formal R16 dependency, deferred second physical audio output and R16/R18 qualification remain unchanged.',
    ],
    next='Continue complete Workbench resource review and versioned UI admission before full workload/capacity and performance qualification.',
    qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33,total=48),
)
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes(); (out / 'status-before.json').write_bytes(before)
status = json.loads(before); status['currentWorkbenchFileReview'] = ref(path)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(record=str(path),scopedCases=record['scopedCases'],formalProgress='33/48')))
