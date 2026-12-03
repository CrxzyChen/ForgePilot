"""Record exact model review evidence without claiming round qualification."""
import argparse
import hashlib
import json
import tempfile
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
COUNTS = dict(shape=1, controls=7, model_lifetime=3, resource_lifetime=3,
              resources=1, resource_controls=9, text=1, text_controls=9,
              binary=3, binary_controls=7, transactions=3, architecture=4)
for name in [*COUNTS, 'methods', 'originals']:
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

reports = {key: read(path) for key, path in args.items()}
for name, count in COUNTS.items():
    report = reports[name]
    assert report['status'] == 'PASS' and len(report['cases']) == count, name
    assert all(case['status'] == 'PASS' for case in report['cases']), name
    assert report['failures'] == report['skips'] == report['changedInputs'] == [], name
    verify(report['hashes']); verify(report.get('artifactHashes', {}))
methods = reports['methods']
assert methods['status'] == 'PASS' and methods['diagnostics'] == methods['lintExitCode'] == 0
assert len(methods['sharedChecks']) == 2 and all(check['exitCode'] == 0 for check in methods['sharedChecks'])
verify(methods['hashes']); verify(methods['artifactHashes'])
originals = reports['originals']
assert originals['currentPasses'] == 4 and originals['currentFailures'] == 2 and originals['skips'] == []
assert all(item['comparison'] == 'SAME_FAILURE_ON_FROZEN_PRE_CHANGE_SOURCE' for item in originals['results'] if item['status'] == 'FAIL')
verify(originals['hashes']); verify(originals['baselineFiles']); verify(originals['artifactHashes'])
shape = reports['shape']['cases'][0]['details']
assert shape['errors'] == [] and shape['sourceUnchanged'] and len(shape['cases']) == 1 and len(shape['interactionCases']) == 8
assert all(case['status'] == 'PASS' for case in shape['cases'] + shape['interactionCases'])
resources = reports['resources']['cases'][0]['details']
assert resources['errors'] == [] and resources['sourceUnchanged'] and len(resources['cases']) == 8 and len(resources['formatCases']) == 4
assert all(case['status'] == 'PASS' for case in resources['cases'] + resources['formatCases'])
assert resources['modelShapePresentation'] == 'NOT_EXERCISED_BY_METADATA_CASES'
text = reports['text']['cases'][0]['details']
assert text['errors'] == [] and text['sourceUnchanged'] and len(text['cases']) == 10
assert all(case['status'] == 'PASS' for case in text['cases'])
baseline_path = Path('artifacts/engine-functional/R17/P88-01-workbench-glb-review/run-IIcxYm/result.json')
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and baseline['scope'] == 'BASELINE'
for original, snapshot in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / snapshot) == baseline['hashes'][original]
verify(baseline['artifactHashes'])
parent = ROOT / 'artifacts/engine-functional/r17-workbench-glb-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
record = dict(
    identity='r17-workbench-glb-review-record/1',
    status='SCOPED_EXACT_GEOMETRY_MATERIAL_TEXTURE_AND_LIFETIME_REVIEW_VERIFIED',
    extends=ref(Path('artifacts/engine-functional/r17-workbench-media-record/record-ti3jpntu/record.json')),
    supersedesPriorShapeUnavailableLimitation=True,
    contract=ref(Path('docs/design/R17-WORKBENCH-GLB-REVIEW-CONTRACT-v1.json')),
    frozenFailure=ref(baseline_path), recorder=ref(Path(__file__)),
    receipts={key: ref(Path(path)) for key, path in args.items()},
    implementation=[
        'An explicit Workbench shape action reads exact before/after GLB proposal snapshots through a host-owned request. Pure workers extract embedded image sources and later prepare geometry; native GLB/image inspectors run directly under the abortable owner and close before return.',
        'Shared static glTF parsing preserves its default native inspection. The new pure worker path consumes only hash/MIME-bound host-native image evidence; source hashes and proposal identity are rechecked at asynchronous boundaries. No current-project substitution, external dependency fetch, material simplification, source write or approval.',
        'The existing model renderer displays imported transforms, PBR factors, base-color, normal, metallic/roughness, occlusion and emissive maps. Independent before/after fixtures each have two mesh instances, four triangles and five embedded images. Normal mapping retains the native requirement for prepared tangents and UV0.',
        'Real controls orbit, zoom and reset. Restored tabs keep exact proposal identity and explicitly load shape again. Context loss remains an error; retry builds a fresh preview. Close, owner disposal and failure abort work, release late bitmaps and dispose GPU buffers/textures/contexts without an idle render loop.',
    ],
    scopedCases=dict(realModelUi=9,modelControls=7,modelNativeLifetime=3,originalResourceUi=8,
                     additionalMediaFormats=4,resourceControls=9,resourceLifetime=3,
                     originalTextUi=10,textControls=9,actualMcpBinary=3,originalNativeControls=7,
                     originalTransactionGroups=3,architecture=4),
    modelUiCases=shape['cases'] + shape['interactionCases'], versions=shape['versions'],
    originalRegressionAudit=dict(passed=4,failed=2,failuresProvenBeforeThisChange=True,allOriginalAssertionsPreserved=True,
        failures=[item for item in originals['results'] if item['status'] == 'FAIL'],
        interpretation='The old GLB export assertion matches an obsolete opaque-material error string; the old conversion assertion still expects BLEND rejection. Both fail identically with the frozen pre-change Studio source and separately hash-verified pre-change schemas. They remain FAIL and are not counted as passing original gates.'),
    preservedFailures=[
        dict(receipt=ref(Path('artifacts/engine-functional/r17-workbench-resource-verification/run-0S9M3q/result.json')),reason='Unbound click-method lint failure; event handler now calls the method through its owner.'),
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-glb-controls/run-tKiWPX/result.json')),fixture=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-glb-controls/run-tKiWPX/failed-fixtures.mjs')),diagnostic=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-glb-controls/run-tKiWPX/native-stderr.txt')),reason='Independent fixture omitted prepared tangents required by the actual native normal-map contract. The corrected fixture supplies authored tangents; no runtime fallback was added.'),
        dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-glb-review/run-iz8qKE/result.json')),probe=ref(Path('artifacts/engine-functional/r17-workbench-glb-review/run-IxNXRL/failed-probe.mjs')),reason='The test pause hook retained only one of two simultaneous real bitmap completions. Final hook releases every completion; product results are not stubbed. Screenshot rectangles now convert CSS coordinates to Electron capture coordinates at 150-percent zoom.'),
        dict(checker=ref(Path('artifacts/engine-functional/r17-glb-original-regressions/run-3pXAgG/failed-checker.mjs')),reason='First historical-source reconstruction omitted schemas. Final audit copies schemas only after verifying their hashes against pre-change evidence; original test scripts/assertions are byte-identical.'),
    ],
    limitations=[
        'Scoped functional review only. Global UI changeset-review/2 admission, complete workload/capacity and performance qualification remain unfinished.',
        'Existing static glTF admission limits apply; this is not unrestricted glTF support. Unmarked unsupported PBR/features and external dependencies remain rejected explicitly.',
        'GPU/context/bitmap observations come from a real isolated Electron window with test-only lifecycle observers and controlled completion timing. Synthetic native fault processes establish cancellation semantics, not real decoding; separate native cases prove decoding.',
        'Original regression audit contains two unchanged historical failures, explicitly retained. No claim that every legacy gate passes.',
        'No install, publication, packaging or active client replacement. Formal R16 dependency and deferred second physical audio output remain unchanged.',
    ],
    next='Implement global versioned Workbench review admission, then apply the remaining R17 workload/capacity/performance gates while continuing executable R16/R18 work.',
    qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33,total=48),
)
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes(); (out / 'status-before.json').write_bytes(before)
status = json.loads(before)
status['currentWorkbenchResourceReview'] = ref(path)
status['currentWorkbenchGlbReview'] = ref(path)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(record=str(path),modelUiCases=9,modelControls=7,modelNativeLifetime=3,originalRegressionFailures=2,formalProgress='33/48')))
