"""Keep current mixed-path attribution distinct from performance qualification."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r18-post-reuse-studio-phases'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


bindings = {}


def ref(path):
    path = (ROOT / path).resolve()
    bindings[str(path)] = sha(path)
    return {'path': str(path), 'sha256': bindings[str(path)]}


prepared_path = BASE / 'prepared-W2zvLJ/prepared.json'
observations_path = BASE / 'preflight-SiRIjj/observations.json'
gate_path = ROOT / 'artifacts/engine-functional/R18/P91-02-studio-phase-diagnostic/run-ZxnMo1/result.json'
review_path = prepared_path.parent / 'review.json'
renderer_path = prepared_path.parent / 'renderer-review.json'
prepared, observations, gate, review, renderer = map(read, [prepared_path, observations_path, gate_path, review_path, renderer_path])
assert gate['status'] == 'PASS' and len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
for group in [prepared['bindings'], gate['hashes'], gate['artifactHashes'], review['bindings'], renderer['bindings']]:
    for path, digest in group.items():
        assert sha(path) == digest, path
        bindings[str(Path(path).resolve())] = digest
assert review['status'] == renderer['status'] == 'VERIFIED_DIAGNOSTIC_ONLY'
assert len(observations['rows']) == 1
execution = observations['rows'][0]
assert execution['status'] == 'PASS' and execution['sourcePreserved']
assert execution['applicationExit'] == {'code': 0, 'signal': None}
assert execution['allObservedRetirement'] == {'checked': 38, 'alive': []}
assert len(execution['events']) == 5 and all(r['status'] == 'PASS' for r in execution['events'])
assert execution['canvas']['width'] == 623 and execution['canvas']['height'] == 260
assert len(prepared['reviewedChanges']) == 11
latest = {row['path']: row['after']['sha256'] for row in prepared['reviewedChanges']}
assert len(latest) == 8
for path, digest in latest.items():
    assert sha(path) == digest, path
next_action = (
    'Prioritize the host/UI delivery and publication path: running single-Tick native wait15.51ms, '
    'UI publication7.85ms and summary publication3.60ms medians remain. Renderer UI synchronous '
    'work is only0.20ms median, so do not optimize UI paint as if it explained the whole wait. '
    'Inspect the unconditional second legacy runtime broadcast and receiver demand first; '
    'freeze a work/failure baseline before changing transport. Preserve existing legacy subscribers, '
    'ordered UI acknowledgement, failure handling, backpressure and every authoritative Tick. '
    'Do not rerun the unchanged30second or18window/60minute matrices.')
out = Path(tempfile.mkdtemp(prefix='review-', dir=BASE))
record = {
    'identity': 'r18-post-reuse-studio-phases-review/1', 'status': 'VERIFIED_CURRENT_DIAGNOSTIC_ONLY',
    'originalCases': ['P91-02-C1', 'P91-02-C3'],
    'evidence': {name: ref(path) for name, path in [
        ('prepared', prepared_path), ('execution', observations_path), ('gate', gate_path),
        ('hostWorkerUiReview', review_path), ('rendererReview', renderer_path),
        ('profile', 'docs/testing/R18-POST-REUSE-STUDIO-PHASES-v1.json'),
        ('generator', 'scripts/engine/prepare-r18-post-reuse-studio-phases.mjs')]},
    'approvedSourceTransitions': prepared['reviewedChanges'],
    'summary': {'fixedWindowSeconds': 30, 'runningSingleTickSamples': review['runningSingleTickRecords'],
                'hostPhases': review['phases'], 'rendererUiSynchronous': renderer['ui']['synchronousTotal'],
                'matchedUiDelivery': renderer['ui']['matchedHostDelivery'],
                'phaseWindowTicks': [execution['phaseWindowStart']['tick'], execution['phaseWindowEnd']['tick']],
                'canvas': execution['canvas'], 'recoveries': 5, 'normalExits': 1, 'retiredOwners': 38,
                'formalProgress': '33/48', 'r17ScopedCriteria': 21, 'r18ScopedCriteria': 17},
    'nextAction': next_action,
    'sourceInspection': {
        'main': ref('studio/electron/main.ts'), 'preload': ref('studio/electron/preload.ts'),
        'finding': 'The installed main runtime callback unconditionally sends workspaceRuntimeState and also publishes to the private port. Production Workbench consumes the private port; legacy APIs remain required for explicit subscribers. This is a source-level redundant-send candidate, not a measured causal attribution or permission to drop legacy deliveries.'},
    'verification': {'independentVerifierTerminal': '035210', 'targetedLintTerminal': '7abec2',
                     'visualInspection': 'Current final screenshot shows ordinary mixed Workbench, populated3Dscene and UI overlay after recovery.'},
    'limits': [
        'One current mixed diagnostic; uncalibrated probes and CPU sampling. No causal before/after improvement percentage, complete frame,FPS,GPU,input or memory qualification.',
        'Host running-Tick statistics include recovery-related running intervals; renderer CPU sample covers the fixed30second window. Different scopes are not silently pooled.',
        'The623x260 game canvas sits in a1280x720 client. This does not qualify720p game rendering.',
        'Main, native session worker and renderer were rebuilt from current reviewed source epochs. The copied Release runtime and other historical helper scopes remain explicit. No whole Release Studio admission.',
        'The inherited prepared.scope text Private phase-only rebuild means private observer construction; its productSourceChanged:false means the generator did not edit product sources. It does not assert equivalence to the old app. Eleven reviewed transitions across eight source files establish actual current build applicability.',
        'An extra read-only historical binding comparison was explicitly cancelled as redundant with preparation verification; it produced no acceptance result. No running measurement was restarted.'],
    'qualification': 'NOT_RUN', 'formalAdmission': False, 'bindings': bindings}
ref(__file__)
record_path = out / 'record.json'
write(record_path, record)
entry = {'path': str(record_path), 'sha256': sha(record_path), 'status': record['status'],
         'nextAction': next_action, 'qualification': 'NOT_RUN', 'formalAdmission': False}
protected = {name: sha(ROOT / name) for name in ['lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
    'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']}
changes = []
for name in ['docs/testing/ENGINE-DELIVERY-QUEUE-v1.json', 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json']:
    path = ROOT / name
    before = out / path.name
    before.write_bytes(path.read_bytes())
    value = read(path)
    value['currentPostReuseStudioPhases'] = entry
    if name.endswith('ENGINE-DELIVERY-QUEUE-v1.json'):
        value['deliveryFocus']['currentPostReuseStudioPhases'] = entry
        value['deliveryFocus']['nextAction'] = next_action
        value['deliveryFocus']['newProductImplementationThisReview'] = False
    write(path, value)
    changes.append({'path': str(path), 'before': ref(before), 'afterSha256': sha(path)})
prior = read(changes[1]['before']['path'])
current = read(changes[1]['path'])
assert prior['originalCases'] == current['originalCases']
assert prior['currentOriginalCriteriaSummary'] == current['currentOriginalCriteriaSummary']
assert current['currentOriginalCriteriaSummary']['executedOriginalCriteria'] == 17
for name, digest in protected.items():
    assert sha(ROOT / name) == digest
write(out / 'registration.json', {'status': 'PASS', 'review': entry, 'changes': changes, 'protected': protected,
    'boundFiles': len(bindings), 'originalCasesUnchanged': 24, 'formalProgress': '33/48', 'qualification': 'NOT_RUN'})
print(json.dumps({'review': str(record_path), 'registration': str(out / 'registration.json'), 'boundFiles': len(bindings)}))
