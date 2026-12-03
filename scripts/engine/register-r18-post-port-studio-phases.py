"""Register current cost evidence without qualifying frames or changing budgets."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r18-post-port-studio-phases'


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


prepared_path = BASE / 'prepared-Wp8pyx/prepared.json'
observations_path = BASE / 'preflight-x0oK6G/observations.json'
gate_path = ROOT / 'artifacts/engine-functional/R18/P91-02-studio-phase-diagnostic/run-9LqHvM/result.json'
review_path, renderer_path = prepared_path.parent / 'review.json', prepared_path.parent / 'renderer-review.json'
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
assert len(execution['events']) == 5 and all(row['status'] == 'PASS' for row in execution['events'])
assert execution['canvas']['width'] == 623 and execution['canvas']['height'] == 260
assert len(prepared['reviewedChanges']) == 16
latest = {row['path']: row['after']['sha256'] for row in prepared['reviewedChanges']}
assert len(latest) == 12
for path, digest in latest.items():
    assert sha(path) == digest, path
assert review['runningSingleTickRecords'] == 1364 and review['workerSingleTickPhases']['poseRefresh']['samples'] == 1370
assert renderer['ui']['synchronousTotal']['samples'] == 1403
next_action = ('Independent active-memory calibration remains unresolved; do not turn existing positive active drift or idle noise into a tolerance, '
    'or repeat unchanged39cycle collection. Current post-port diagnostic still has28.61ms median host advances: native wait16.17ms, UI publication8.08ms, summary3.80ms. '
    'Prioritize the committed-pose read/transport/admission path (worker poseRefresh6.51ms median) and UI delivery queue, preserving complete numeric validation, '
    'identity pins, failed-session handling, ordered ticks and UI ACK. Freeze a focused work baseline before modifying that path. '
    'The private-port repair remains verified in work/semantic scope but has not established end-to-end improvement. '
    'Do not add the deferred private-label micro-optimization without evidence of its contribution; no unchanged30second/18window/60minute rerun. '
    'Full720p/physicalinput/GPU/observer and memory qualification remain open; deferred audio/GPU and unavailable192DPI stay separate.')
out = Path(tempfile.mkdtemp(prefix='review-', dir=BASE))
record = {'identity': 'r18-post-port-studio-phases-review/1', 'status': 'VERIFIED_CURRENT_DIAGNOSTIC_ONLY',
    'originalCases': ['P91-02-C1', 'P91-02-C3'],
    'evidence': {name: ref(path) for name, path in [
        ('prepared', prepared_path), ('execution', observations_path), ('gate', gate_path),
        ('hostWorkerUiReview', review_path), ('rendererReview', renderer_path),
        ('profile', 'docs/testing/R18-POST-PORT-STUDIO-PHASES-v1.json'),
        ('generator', 'scripts/engine/prepare-r18-post-port-studio-phases.mjs'),
        ('memoryMethod', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json'),
        ('memoryAdmissionLimits', 'artifacts/engine-functional/r16-bounded-trend-admission/work-xcrckn03/review.json')]},
    'approvedSourceTransitions': prepared['reviewedChanges'],
    'summary': {'fixedWindowSeconds': 30, 'runningSingleTickSamples': review['runningSingleTickRecords'],
        'hostPhases': review['phases'], 'workerSingleTickPhases': review['workerSingleTickPhases'],
        'rendererUiSynchronous': renderer['ui']['synchronousTotal'], 'matchedUiDelivery': renderer['ui']['matchedHostDelivery'],
        'rendererRuntimeAdmission': renderer['runtime']['admissionAndOwnership'],
        'phaseWindowTicks': [execution['phaseWindowStart']['tick'], execution['phaseWindowEnd']['tick']],
        'canvas': execution['canvas'], 'recoveries': 5, 'normalExits': 1, 'retiredOwners': 38,
        'formalProgress': '33/48', 'r17ScopedCriteria': 22, 'r18ScopedCriteria': 17},
    'sourceInspection': {'path': ref('studio/runtime-host/native-project-session.ts'),
        'decoder': ref('studio/runtime-host/adapters/native-animation-pose-transport.ts'),
        'finding': 'Each committed controller refresh issues a separately guarded observe_animation_poses request with the installed deflate-f64 delivery, then inflates and fully admits the complete pose. The6.51ms phase covers this entire path; it does not isolate serialization, native execution, pipe latency or validation costs.'},
    'verification': {'preparationTerminal': '864386', 'actorTerminal': 'a142c2', 'independentVerifierTerminal': 'ab8728',
        'targetedLintTerminal': '6ff2fa', 'visualInspection': 'Start screenshot inspected: ordinary populated mixed Workbench and UI overlay, same623x260canvas.'},
    'limits': ['One current mixed diagnostic; uncalibrated phase/CPU observers, no causal improvement or regression percentage, no whole-frame/FPS/GPU/physicalinput/memory qualification.',
        'Running-host, all-single-Tick-worker and renderer UI phase populations include different scopes; do not add their quantiles or silently pool them. CPU profiler covers the fixed30second window only.',
        'A623x260 game canvas inside a1280x720client does not qualify720p rendering.',
        'Main/native-session-worker/renderer rebuilt from current reviewed sources. Pinned Release runtime and copied native-helper scopes remain separate; no whole Release Studio admission.',
        'Inherited prepared.scope and productSourceChanged:false describe private observer construction. Sixteen approved transitions across twelve files establish current compiled path applicability, not equivalence to the old application.',
        'Memory rationale still lacks justified numerical calibration; this turn does not claim to have closed it.'],
    'nextAction': next_action, 'qualification': 'NOT_RUN', 'formalAdmission': False, 'bindings': bindings}
ref(__file__)
record_path = out / 'record.json'
write(record_path, record)
entry = {'path': str(record_path), 'sha256': sha(record_path), 'status': record['status'],
    'nextAction': next_action, 'qualification': 'NOT_RUN', 'formalAdmission': False}
protected = {name: sha(ROOT / name) for name in ['lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
    'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json', 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json',
    'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json']}
changes = []
for name in ['docs/testing/ENGINE-DELIVERY-QUEUE-v1.json', 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json']:
    path = ROOT / name
    before = out / path.name
    before.write_bytes(path.read_bytes())
    value = read(path)
    value['currentPostPortStudioPhases'] = entry
    if name.endswith('ENGINE-DELIVERY-QUEUE-v1.json'):
        value['deliveryFocus']['currentPostPortStudioPhases'] = entry
        value['deliveryFocus']['nextAction'] = next_action
        value['deliveryFocus']['newProductImplementationThisReview'] = False
        for row in value['queue']:
            if row['id'] == 'studio-frame-commit-association':
                row['firstAction'] = next_action
                row['currentPostPortDiagnostic'] = entry
    write(path, value)
    changes.append({'path': str(path), 'before': ref(before), 'afterSha256': sha(path)})
prior, current = read(changes[1]['before']['path']), read(changes[1]['path'])
assert prior['originalCases'] == current['originalCases'] and prior['currentOriginalCriteriaSummary'] == current['currentOriginalCriteriaSummary']
assert current['currentOriginalCriteriaSummary']['executedOriginalCriteria'] == 17
for path, digest in protected.items():
    assert sha(ROOT / path) == digest, path
for path, digest in bindings.items():
    assert sha(path) == digest, path
write(out / 'registration.json', {'status': 'PASS', 'review': entry, 'changes': changes, 'protected': protected,
    'boundFiles': len(bindings), 'originalR18CasesUnchanged': 24, 'formalProgress': '33/48', 'qualification': 'NOT_RUN'})
print(json.dumps({'review': str(record_path), 'registration': str(out / 'registration.json'), 'boundFiles': len(bindings)}))
