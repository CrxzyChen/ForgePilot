"""Record actual additional format coverage and an unaccepted GLB failure baseline."""
import hashlib
import json
import subprocess
import sys
import tempfile
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ui_path, baseline_path = map(Path, sys.argv[1:3])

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

report = read(ui_path)
assert report['status'] == 'PASS' and report['failures'] == report['skips'] == report['changedInputs'] == []
verify(report['hashes']); verify(report['artifactHashes'])
assert len(report['cases']) == 1 and report['cases'][0]['status'] == 'PASS'
ui = report['cases'][0]['details']
assert ui['sourceUnchanged'] and ui['errors'] == []
assert len(ui['cases']) == 8 and all(case['status'] == 'PASS' for case in ui['cases'])
assert [case['id'] for case in ui['formatCases']] == ['review.jpg', 'review.jpeg', 'review.mp3', 'review.ogg']
assert all(case['status'] == 'PASS' for case in ui['formatCases'])
assert ui['physicalAudibility'] == ui['qualification'] == 'NOT_RUN'
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and baseline['scope'] == 'BASELINE'
assert baseline['changedInputs'] == baseline['skips'] == []
for original, snapshot in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / snapshot) == baseline['hashes'][original]
verify(baseline['artifactHashes'])
baseline_ui = read(next(path for path in baseline['artifactHashes'] if path.endswith('ui-result.json')))
assert baseline_ui['errors'] == [] and len(baseline_ui['cases']) == 1
assert baseline_ui['cases'][0]['status'] == 'FAIL'
assert 'no shape-review action exists' in baseline_ui['cases'][0]['error']
parent = ROOT / 'artifacts/engine-functional/r17-workbench-media-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
scripts = [
    'scripts/engine/check-r17-workbench-resource-review.mjs',
    'scripts/engine/r17-workbench-resource-probe.mjs',
    'scripts/engine/prepare-r17-resource-media-formats.mjs',
    'scripts/engine/r17-workbench-media-format-probe.mjs',
    'scripts/engine/check-r17-workbench-glb-review.mjs',
    'scripts/engine/r17-workbench-glb-review-probe.mjs',
]
lint = subprocess.run(['node', 'node_modules/oxlint/bin/oxlint', *scripts], cwd=ROOT, capture_output=True, text=True, encoding='utf8')
lint_path = out / 'lint.json'
lint_path.write_text(json.dumps(dict(command=lint.args, exitCode=lint.returncode, stdout=lint.stdout, stderr=lint.stderr), indent=2)+'\n', encoding='utf8')
assert lint.returncode == 0, lint.stderr + lint.stdout
previous = Path('artifacts/engine-functional/r17-workbench-resource-record/record-7f2_pwr1/record.json')
previous_record = read(previous)
# Product code did not change: preserve the prior scoped native/text/transaction
# evidence without treating changed UI test-driver source as still current.
reused = {}
for key in ['controls', 'lifetime', 'binary', 'binary_controls', 'text', 'text_controls', 'transactions', 'architecture']:
    receipt = previous_record['receipts'][key]
    assert sha(Path(receipt['path'])) == receipt['sha256']
    old = read(receipt['path'])
    verify(old['hashes']); verify(old.get('artifactHashes', {}))
    reused[key] = receipt
record = dict(
    identity='r17-workbench-media-format-record/1',
    status='PNG_JPEG_WAV_MP3_VORBIS_OGG_REAL_WORKBENCH_VERIFIED_GLB_SHAPE_PENDING',
    extends=ref(previous), replacesPriorUntestedFormatLimitation=True,
    uiReceipt=ref(ui_path), formatCases=ui['formatCases'], originalResourceCases=8,
    reusedScopedRegressions=reused,
    reuseScope='All bound inputs and artifacts of the named prior regressions still match. The earlier aggregate method report is historical because its UI test driver changed; product code is unchanged and the six current test scripts pass targeted lint.',
    methodCheck=ref(lint_path), scriptHashes={path: sha(Path(path)) for path in scripts},
    recorder=ref(Path(__file__)),
    fixtureManifest=ref(Path('artifacts/engine-functional/r17-resource-media-formats/prepared-GzLwYO/manifest.json')),
    toolingArchiveChecksum=ref(Path('artifacts/engine-functional/r17-media-tools/ffmpeg.zip.sha256')),
    correctedTestFailure=dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-resource-review/run-GkZZgL/result.json')), probe=ref(Path('artifacts/engine-functional/r17-workbench-resource-review/run-fLYplw/failed-format-probe.mjs')), reason='WebAudio decodeAudioData detaches its input ArrayBuffer. The probe now captures the byte length before decode; exact hash assertion was already passing. Product behavior and assertions were not relaxed.'),
    paintObservation=dict(receipt=ref(Path('artifacts/engine-functional/R17/P88-01-workbench-resource-review/run-2Z7uLG/result.json')), probe=ref(Path('artifacts/engine-functional/r17-workbench-resource-review/run-4pQjfy/pre-settled-paint-format-probe.mjs')), reason='Media paused before React committed its button label. Final probe also waits for the actual paused label and two animation frames before screenshots.'),
    glbContract=ref(Path('docs/design/R17-WORKBENCH-GLB-REVIEW-CONTRACT-v1.json')),
    frozenGlbFailure=ref(baseline_path), glbFailure=baseline_ui['cases'][0],
    observations=[
        'Both JPEG extensions render the expected 128x96 interior colors within the declared three-level codec tolerance.',
        'MP3 and Vorbis OGG decode the generated tone with measured nonzero RMS and approximately 440Hz content; explicit play/pause and close-time media release pass.',
        'MP3 native decoded duration includes codec padding (1.08s); browser gapless playback is 1.00s. OGG browser offline decode is 0.984s while media duration is 1.00s. These values are retained, not asserted equal.',
        'The frozen GLB failure proves the missing visual entry point only. Existing exact bytes/native counts are not model-shape acceptance.',
    ],
    limitations=['Automated muted playback is not physical audibility or human approval.', 'GLB geometry/material/texture review, global UI v2 admission, full capacity/performance qualification and formal R16 dependency remain incomplete.'],
    next='Implement the frozen exact GLB geometry/material preview and its lifecycle cases; preserve the original metadata-only case before the explicit load action.',
    qualification='NOT_RUN', formalAdmission=False, formalProgress=dict(accepted=33,total=48),
)
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes(); (out / 'status-before.json').write_bytes(before)
status = json.loads(before)
status['currentWorkbenchResourceReview'] = ref(path)
status['currentWorkbenchGlbFailureBaseline'] = ref(baseline_path)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(record=str(path), originalCases=8, addedFormatCases=4, glbShape='NOT_IMPLEMENTED', formalProgress='33/48')))
