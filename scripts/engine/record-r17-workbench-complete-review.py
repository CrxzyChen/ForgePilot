"""Bind desktop functional evidence without promoting it to round qualification."""
import argparse
import hashlib
import json
import tempfile
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
COUNTS = dict(ui=1, resources=1, host=10, admission=6, transactions=3, architecture=4, text=1, glb=1)
for key in [*COUNTS, 'methods']:
    parser.add_argument('--' + key, required=True)
args = vars(parser.parse_args())

def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))

@lru_cache(maxsize=None)
def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def sha(path):
    return digest(str((ROOT / path).resolve()))

def ref(path):
    return dict(path=str((ROOT / path).resolve()), sha256=sha(path))

reports = {key: read(path) for key, path in args.items()}
main = ROOT / 'studio/electron/main.ts'
old = """    if (change.reviewProtocol !== 'changeset-review/2') return service.approveAsync(id, selection);
    const owner = requireWorkspace(), flow = requireWorkbenchReview();
    return requestId === undefined ? flow.request(change, selection) : modelImportPreviews.prepareChange(owner, requestId, () => workspace === owner, signal => flow.request(change, selection, signal));"""
new = """    const owner = requireWorkspace(), flow = change.reviewProtocol === 'changeset-review/2' ? requireWorkbenchReview() : null;
    const approve = (signal?: AbortSignal) => flow ? flow.request(change, selection, signal) : service.approveAsync(id, selection, { signal });
    return requestId === undefined ? approve() : modelImportPreviews.prepareChange(owner, requestId, () => workspace === owner, approve);"""
reused = []
recovered = {}

def verify(key, bindings):
    for path, expected in bindings.items():
        if sha(path) == expected:
            continue
        assert key in ['text', 'glb'] and (ROOT / path).resolve() == main, (key, path)
        report = reports[key]
        maps = [p for p in {**report['hashes'], **report['artifactHashes']} if p.endswith('main.js.map')]
        assert len(maps) == 1
        mapping = read(maps[0])
        index = next(i for i, source in enumerate(mapping['sources']) if source.endswith('/electron/main.ts'))
        before = mapping['sourcesContent'][index]
        assert hashlib.sha256(before.encode()).hexdigest() == expected
        normalized = before.replace('\r\n', '\n')
        assert normalized.count(old) == 1 and normalized.replace(old, new) == main.read_text(encoding='utf8')
        recovered[key] = before
        reused.append(dict(receipt=key, changedPath=str(main), beforeSha256=expected, afterSha256=sha(main),
                           rationale='Exact source delta only preserves legacy request-id admission in the new requestApproval handler. The original text/GLB read IPC handlers, renderer, native paths and every other bound input are byte-identical. Final desktop UI evidence separately exercises that changed legacy handler. No old result covers the new handler by inference.'))

for key, report in reports.items():
    assert report['status'] == 'PASS', key
    verify(key, report['hashes']); verify(key, report.get('artifactHashes', {}))
    if key == 'methods':
        assert report['diagnostics'] == report['lintExitCode'] == 0
        assert len(report['sharedChecks']) == 2 and all(c['exitCode'] == 0 for c in report['sharedChecks'])
    else:
        assert report['failures'] == report['skips'] == report['changedInputs'] == []
        assert len(report['cases']) == COUNTS[key] and all(c['status'] == 'PASS' for c in report['cases'])
ui = reports['ui']['cases'][0]['details']
assert ui['errors'] == [] and ui['sourceRestored'] and len(ui['cases']) == 18
assert all(c['status'] == 'PASS' for c in ui['cases'])
resource = reports['resources']['cases'][0]['details']
assert resource['errors'] == [] and resource['sourceUnchanged']
assert len(resource['cases']) == 8 and len(resource['formatCases']) == 4
assert all(c['status'] == 'PASS' for c in resource['cases'] + resource['formatCases'])
text = reports['text']['cases'][0]['details']
assert text['errors'] == [] and text['sourceUnchanged'] and len(text['cases']) == 10 and all(c['status'] == 'PASS' for c in text['cases'])
glb = reports['glb']['cases'][0]['details']
assert glb['errors'] == [] and glb['sourceUnchanged'] and len(glb['cases']) == 1 and len(glb['interactionCases']) == 8
assert all(c['status'] == 'PASS' for c in glb['cases'] + glb['interactionCases'])
baseline_path = Path('artifacts/engine-functional/R17/P88-01-workbench-complete-review/run-oqc0SR/result.json')
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 2 and baseline['skips'] == baseline['changedInputs'] == []
for original, snapshot in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / snapshot) == baseline['hashes'][original], original
for path, expected in baseline['artifactHashes'].items():
    assert sha(path) == expected, path
parent = ROOT / 'artifacts/engine-functional/r17-workbench-complete-review-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
for key, source in recovered.items():
    (out / (key + '-bound-main.ts')).write_bytes(source.encode('utf8'))
record = dict(
    identity='r17-workbench-complete-review-record/2', status='DESKTOP_V2_FULL_REVIEW_FUNCTIONAL_PATH_VERIFIED',
    contract=ref(Path('docs/design/R17-WORKBENCH-COMPLETE-REVIEW-CONTRACT-v2.json')),
    extends=ref(Path('artifacts/engine-functional/r17-workbench-review-host-record/record-dvzxfo91/record.json')),
    frozenFailure=ref(baseline_path), recorder=ref(Path(__file__)),
    receipts={key: ref(Path(path)) for key, path in args.items()}, reuse=reused,
    desktopUiCases=ui['cases'], versions=ui['versions'],
    implementation=[
        'Ordinary desktop proposals select changeset-review/2. Legacy approve cannot approve v2 without the complete review flow. Native Codex/MCP authority and direct/shared unversioned contracts remain independent and unchanged.',
        'Common modal reconstructs and hashes every metadata page, renders the complete DTO and reads each exact file through owned worker/native ports. Explicit file confirmations follow actual text/image/audio/model readiness; audio requires a playback start and GLB requires a drawn shape. Only the full set enables explicit approval.',
        'Specialized authoring callers use requestApproval; the source-control card also exposes review-and-apply. Host receipts bind the full operation set and owner lifetime. Cancellation, request cancellation, reload and owner retirement discard unfinished reviews. Existing domain approval/apply/audit/conflict/addressed inverse remains authoritative.',
        'Two140000-byte files, combined133120-byte before/after,140000 tabs and16x20480-byte files traverse ordinary real Electron approval, atomic apply and addressed inverse. PNG/JPEG/JPEG-extension/WAV/MP3/OGG/static GLB and an independently authored textured before/after pair traverse the same flow. Final project source is restored exactly.',
        'Legacy request ids retain their original admission/cancellation wrapper. A direct pure MIME import fixes a real bundle namespace regression caused by merging a dynamically imported contract into the non-exporting main entry. Exact owned bundles, actual IPC failures and inspector traces are preserved.',
    ],
    scopedCases=dict(desktopUi=18, originalResourceUi=8, additionalFormats=4, hostControls=10, versionedAdmission=6,
                     originalTransactionGroups=3, architecture=4, originalTextUi=10, originalModelUi=9),
    preservedFailures=[
        dict(receipt=ref(Path('artifacts/engine-functional/r17-workbench-resource-verification/run-4IYxUv/result.json')), source=ref(Path('artifacts/engine-functional/r17-workbench-resource-verification/run-4IYxUv/failed-component.tsx')), reason='Synchronous effect-driven state reset failed React compiler lint. Resets now occur in the explicit selection/retry event.'),
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-resource-review/run-N4VLMH/result.json')), diagnostic=ref(Path('artifacts/engine-functional/r17-workbench-resource-review/run-XpJ8HL/diagnostic-result.json')), diagnosticProbe=ref(Path('artifacts/engine-functional/r17-workbench-resource-review/run-XpJ8HL/diagnose.mjs')), source=ref(Path('artifacts/engine-functional/r17-workbench-resource-review/run-XpJ8HL/failed-command-registry.ts')), reason='Real bundled resource reads called a missing MIME namespace export; native Inspector caught the actual TypeError stack. Fixed pure-contract import binding, with no stub or decoder fallback.'),
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-complete-review-ui/run-gdPtBp/result.json')), probe=ref(Path('artifacts/engine-functional/r17-workbench-complete-review/run-OJkYto/failed-probe.mjs')), reason='Initial media fixture selection included an inverse command and reused an unchanged PNG, so it did not prove PNG review. Final cases use new output names, assert a changed resource file exists, and separately exercise inverse review after real apply.'),
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-complete-review-ui/run-UMl3wB/result.json')), probe=ref(Path('artifacts/engine-functional/r17-workbench-complete-review/run-gv36qj/failed-probe.mjs')), reason='Historical unversioned audio fixture had an intentionally stale base. Final legacy case creates a fresh unversioned proposal through the original shared service and checks request-id rejection before approval. Source conflict behavior was not weakened.'),
    ],
    limitations=[
        'Functional desktop adoption only. Complete workload/capacity, memory, queue/input latency and performance qualification are NOT_RUN for this new flow. In particular, the host still rereads/serializes the complete DTO at revision-check boundaries; recurring main-thread work must be addressed and measured.',
        'Real UI test buttons are automated confirmations in owned fixtures, not claims of human semantic review, audio quality or physical audibility. Specialized call sites use the common flow; this does not assert that every specialized editor journey was independently rerun.',
        'Existing static GLB and media admission limits remain. Unsupported binary or rendering/decoding failures cannot be approved from metadata-only presentation. Existing two historical legacy glTF assertion failures remain recorded in the prior GLB audit; no universal legacy green claim.',
        'Formal R16 dependency and deferred second physical audio output are unchanged. No installation, publication, packaging or active-client replacement.',
    ],
    next='Remove and measure recurring full-proposal metadata/revision work in the desktop review path, then continue outstanding R17 workload/capacity/performance and executable R16/R18 work.',
    desktopAdoption='SCOPED_FUNCTIONAL_VERIFIED', qualification='NOT_RUN', formalAdmission=False,
    formalProgress=dict(accepted=33, total=48),
)
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes(); (out / 'status-before.json').write_bytes(before)
status = json.loads(before)
for key in ['currentWorkbenchCompleteReview', 'currentWorkbenchCompleteReviewHost', 'currentWorkbenchFileReview', 'currentWorkbenchResourceReview', 'currentWorkbenchGlbReview']:
    status[key] = ref(path)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(path), desktopUiCases=18, desktopAdoption='SCOPED_FUNCTIONAL_VERIFIED', formalProgress='33/48')))
