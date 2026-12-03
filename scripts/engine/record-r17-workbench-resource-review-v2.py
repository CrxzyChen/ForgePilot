"""Bind scoped Workbench resource evidence; never promote whole-round acceptance."""
import argparse
import hashlib
import json
import tempfile
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
COUNTS = dict(ui=1, controls=9, lifetime=3, binary=3, binary_controls=7,
              text=1, text_controls=9, transactions=3, architecture=4)
for name in [*COUNTS, 'methods']:
    parser.add_argument('--' + name.replace('_', '-'), required=True)
args = vars(parser.parse_args())

def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))

@lru_cache(maxsize=None)
def sha(path):
    with (ROOT / path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def ref(path):
    path = (ROOT / path).resolve()
    return dict(path=str(path), sha256=sha(path))

def verify(bindings):
    for path, expected in bindings.items():
        assert sha(Path(path)) == expected, path

reports = {name: read(path) for name, path in args.items()}
for name, expected in COUNTS.items():
    report = reports[name]
    assert report['status'] == 'PASS' and len(report['cases']) == expected, name
    assert all(case['status'] == 'PASS' for case in report['cases']), name
    assert report['failures'] == report['skips'] == report['changedInputs'] == [], name
    verify(report['hashes'])
    verify(report.get('artifactHashes', {}))
methods = reports['methods']
assert methods['status'] == 'PASS' and methods['diagnostics'] == methods['lintExitCode'] == 0
assert len(methods['sharedChecks']) == 2 and all(check['exitCode'] == 0 for check in methods['sharedChecks'])
verify(methods['hashes']); verify(methods['artifactHashes'])
for name, count in [('ui', 8), ('text', 10)]:
    ui = reports[name]['cases'][0]['details']
    assert len(ui['cases']) == count and ui['errors'] == [] and ui['sourceUnchanged']
    assert all(case['status'] == 'PASS' for case in ui['cases'])
resource_ui = reports['ui']['cases'][0]['details']
assert resource_ui['qualification'] == resource_ui['physicalAudibility'] == 'NOT_RUN'
assert resource_ui['modelShapePresentation'] == 'NOT_IMPLEMENTED'

baseline_path = Path('artifacts/engine-functional/R17/P88-01-workbench-resource-review/run-pp8Xb4/result.json')
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and baseline['scope'] == 'BASELINE'
for original, snapshot in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / snapshot) == baseline['hashes'][original]
baseline_ui = read(next(path for path in baseline['artifactHashes'] if path.endswith('ui-result.json')))
assert len(baseline_ui['cases']) == 4 and baseline_ui['errors'] == []
assert all(case['status'] == 'FAIL' for case in baseline_ui['cases'])

parent = ROOT / 'artifacts/engine-functional/r17-workbench-resource-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
policy_failures = ROOT / 'artifacts/engine-functional/r17-workbench-resource-review'
record = dict(
    identity='r17-workbench-resource-review-record/2',
    status='EXACT_PNG_DISPLAY_WAV_PLAYBACK_AND_RESOURCE_LIFETIME_VERIFIED_GLB_SHAPE_PENDING',
    contract=ref(Path('docs/design/R17-WORKBENCH-RESOURCE-REVIEW-CONTRACT-v2.json')),
    localMediaPolicy=ref(Path('docs/design/STUDIO-LOCAL-MEDIA-POLICY-v2.json')),
    recorder=ref(Path(__file__)), receipts={name: ref(Path(path)) for name, path in args.items()},
    frozenFailure=ref(baseline_path),
    failure='Four ordinary Workbench binary resource tabs rejected content through the text-only path; PNG, WAV, GLB and deletion-before evidence could not be reviewed.',
    implementation=[
        'Trusted id/proposalHash/path/requestId port reads exact before/after bytes in the existing isolated preview worker; the host directly owns native inspection after that worker closes. Inspector implementation is shared with MCP in workspace control.',
        'Renderer independently validates proposal identity, absence, complete size and SHA256. PNG/JPEG display and explicit local WAV/MP3/Vorbis OGG media controls use disposable object URLs; GLB exposes native metadata and an explicit unfinished shape-preview state.',
        'Close/switch releases retained bytes, revokes object URLs and stops audio. Reload restores exact proposal evidence. Host request abort/owner disposal waits for native process close; changed proposals are rejected after decoding.',
        'Versioned CSP permits self/data/blob only for image and media. Network, object and frame access remain blocked. Original v1 assertion is retained; v2 exact-source assertions and real remote-media violations are exercised.',
    ],
    scopedCases=dict(realResourceWorkbench=8,resourceControls=9,registryLifetime=3,
                     actualMcpBinary=3,originalDecoderControls=7,originalTextWorkbench=10,
                     originalTextControls=9,originalTransactionGroups=3,architecture=4),
    actualResourceCases=resource_ui['cases'], versions=resource_ui['versions'],
    originalRegressionPreservation='All original text, native decoder and transaction assertions are preserved. Shared native-inspection imports now point to the workspace owner. The Copilot rotation/degrees assertion is unchanged; only its stale capability-registry source location is corrected to authoritative component-definitions.',
    checkerAdaptationEvidence=[ref(path) for folder in ['local-media-policy-before', 'copilot-field-source-before']
                               for path in sorted((policy_failures / folder).iterdir()) if path.is_file()],
    methodFailures=[
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-resource-review/run-43h6pv/result.json')), reason='Native GLB inspection passed but three image/audio cases failed because existing CSP blocked blob URLs. Policy v2 enables only local media object URLs and preserves network restrictions.'),
        dict(receipt=ref(Path('artifacts/engine-functional/r17-workbench-resource-verification/run-E1fvQN/result.json')), reason='First method run found two unused imports, synchronous effect state update and misplaced media caption lint directive. Lifecycle now initializes state separately and owns media DOM URLs in the effect.'),
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-resource-controls/run-cfbn2Z/result.json')), reason='Control mistakenly tampered with cache for an applied image whose durable approved bytes correctly take precedence. Corrected control tampers with pending WAV snapshot; no product bypass.'),
        dict(reason='Standalone lint of two scripts outside root tsconfig include inferred missing Node ambient types. Final method run uses an owned config extending the repository config with explicit files; no diagnostic suppression.'),
    ],
    limitations=[
        'Real Workbench image/playback proof covers generated PNG and PCM WAV; JPEG/MP3/Vorbis OGG routes exist but their Workbench decode/playback cases remain NOT_RUN.',
        'Static GLB native inspection and exact bytes are verified; geometry/material visualization remains NOT_IMPLEMENTED. Metadata is not visual model review.',
        'Automated muted media playback and screenshots do not establish physical audibility, physical input latency or human approval. Second physical audio output remains deferred.',
        'Three registry timing controls use an explicit synthetic Rust fault process, not evidence of native decoding. Real native decode is covered separately by the actual MCP and resource controls.',
        '32MiB side/25MiB audio limits and two owned slots are retained. Capacity, load, peak/trend and full performance qualification remain NOT_RUN.',
        'Private ordinary Electron build only. No installation, publication or active client replacement. Global Workbench v2 admission and the formal R16 dependency remain unchanged.',
    ],
    next='Exercise remaining supported image/audio formats, implement exact GLB geometry/material review and global versioned Workbench admission, then run the applicable workload/capacity and performance qualification.',
    qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33,total=48),
)
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes(); (out / 'status-before.json').write_bytes(before)
status = json.loads(before)
status['currentWorkbenchResourceReview'] = ref(path)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(record=str(path),scopedCases=record['scopedCases'],formalProgress='33/48')))
