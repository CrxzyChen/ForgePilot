"""Register scoped transfer ownership evidence without promoting formal tasks."""
import hashlib
import json
from pathlib import Path
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def ref(path):
    path = Path(path).resolve()
    return {'path': str(path), 'sha256': sha(path)}


frozen_path = Path('artifacts/engine-functional/r18-render-transfer-ownership/baseline-38UGPB/frozen.json')
frozen = read(frozen_path)
assert sha(frozen_path) == '13ed2583428d414d1615d69a218de04424fb0bf177b73a25be61b27a737a8e91'
historical = {str(Path(s['source']).resolve()): s for s in frozen['sources']}
for s in historical.values():
    assert sha(s['snapshot']) == s['sha256']
assert sha(frozen['oracle']['path']) == frozen['oracle']['sha256']


def bindings(values, allow_historical=False):
    for path, digest in values.items():
        key = str(Path(path).resolve())
        if allow_historical and key in historical and digest == historical[key]['sha256']:
            assert sha(historical[key]['snapshot']) == digest
        else:
            assert sha(path) == digest, path


reviews = []
for folder, historical_source in [('prepared-zxQl7G', True), ('prepared-0f30Sv', False)]:
    root = Path('artifacts/engine-functional/r18-studio-phases') / folder
    prepared = read(root / 'prepared.json')
    bindings(prepared['bindings'], historical_source)
    review = read(root / 'renderer-review.json')
    bindings(review['bindings'])
    assert review['status'] == 'VERIFIED_DIAGNOSTIC_ONLY'
    assert review['recoveries'] == 5 and review['sourcePreserved'] and review['retiredOwners'] > 0
    reviews.append((ref(root / 'renderer-review.json'), review))
before, after = reviews[0][1], reviews[1][1]
assert after['runtime']['admissionAndOwnership']['p50Ms'] < before['runtime']['admissionAndOwnership']['p50Ms']
assert after['runtime']['admissionAndOwnership']['p95Ms'] < before['runtime']['admissionAndOwnership']['p95Ms']
gates = []
for path, count in [
    ('R18/render-transfer-ownership/run-76Qlqv/result.json', 5),
    ('R18/render-transfer-controller/run-PsJMcq/result.json', 2),
    ('R15/studio-immutable-transport/run-mKyEnK/result.json', 2),
    ('R15/studio-controller-wire-delivery/run-bh8AFr/result.json', 2),
    ('R16/runtime-port-owner/run-1N2tWG/result.json', 4),
]:
    path = Path('artifacts/engine-functional') / path
    gate = read(path)
    assert gate['status'] == 'PASS' and len(gate['cases']) == count
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    bindings(gate['hashes'])
    bindings(gate.get('artifactHashes', {}))
    gates.append(ref(path))
work = read(gates[0]['path'])['cases'][-1]['details']
assert work['originalDescriptorReads'] == 23554 and work['transferredDescriptorReads'] == 0
controller = read(gates[1]['path'])['cases']
assert controller[0]['details']['messages'] == 100
assert controller[0]['details']['kinds'] == {'replace': 3, 'delta': 96, 'reuse': 1}
assert controller[1]['details']['rejected'] == 11
refresh = [ref('artifacts/r10-publication-refresh-ownership-v2/run-HaWrHJ/result.json'),
           ref('artifacts/r10-publication-refresh-ownership-v1/run-BDXi5J/result.json')]
for item in refresh:
    assert read(item['path'])['status'] == 'PASS'
protected = {
    'lib/roadmap.ts': '328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e',
    'docs/design/ENGINE-FUNCTIONAL-PLAN.json': 'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd',
    'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json': '17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669',
    'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json': '36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65',
}
bindings(protected)
out = Path(tempfile.mkdtemp(prefix='verified-', dir='artifacts/engine-functional/r18-render-transfer-ownership')).resolve()
sources = []
for source, previous in historical.items():
    snapshot = out / Path(source).name
    snapshot.write_bytes(Path(source).read_bytes())
    sources.append({'path': source, 'sha256': sha(source), 'snapshot': str(snapshot), 'previousSha256': previous['sha256']})
record = {
    'identity': 'r18-render-transfer-ownership-registration/1',
    'status': 'VERIFIED_FUNCTIONAL_WORK_AND_SCOPED_LATENCY_REDUCTION',
    'qualification': 'NOT_RUN', 'formalAdmission': False, 'formalProgress': '33/48',
    'originalCases': frozen['originalCases'], 'originalCasesCompletedByRecord': [],
    'baseline': ref(frozen_path), 'sources': sources, 'gates': gates, 'refreshRegression': refresh,
    'before': reviews[0][0], 'after': reviews[1][0],
    'observedRendererAdmissionAndOwnershipMs': {
        'before': before['runtime']['admissionAndOwnership'],
        'after': after['runtime']['admissionAndOwnership'],
    },
    'work': work, 'currentControllerMessages': 100, 'currentControllerNegativeControls': 11,
    'actualWindowRecoveries': 5, 'retiredOwners': after['retiredOwners'],
    'visualReview': ref('artifacts/engine-functional/r18-studio-phases/preflight-58v3eb/mixed/end.png'),
    'visualObservation': 'Actual1280x720 Studio paused mixed viewport with mesh grid, actors and Combined17 UI; no shell style changes. Game viewport smaller than client; not720p game qualification.',
    'scope': 'Private MessagePort structured-clone ownership only. Generic caller copying, message order/ACK,256-message capacity, validation, refresh and retirement retained. Current main/native worker/renderer preview path rebuilt; other workers/preload remain bound originals. Release runtime/Player only; not full Release Studio.',
    'limits': ['Fixed30second CPU/profile observer is uncalibrated; phase reduction is not complete frame/input/memory qualification.',
               'Historical128-message stream is replace/reuse only; current100-message32actor96Tick stream additionally proves delta/controller/material change scope.',
               'Prior source evidence remains on its recorded revisions. Shared-source delta has scoped regression, not whole delivery matrix requalification.'],
    'protectedSources': protected,
}
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
entry = {**ref(path), 'status': record['status'], 'qualification': 'NOT_RUN', 'formalAdmission': False,
         'runtimeOwnershipMedianBeforeMs': before['runtime']['admissionAndOwnership']['p50Ms'],
         'runtimeOwnershipMedianAfterMs': after['runtime']['admissionAndOwnership']['p50Ms'],
         'scope': record['scope']}
next_action = ('MessagePort transfer ownership repair verified; stop repeating the UI attribution. '
               'Use existing worker phases and native pose build-pair evidence to inspect repeated committed-state reads/copies during32-actor pose refresh (~6.7ms median). '
               'Freeze a concrete original-value/error/work oracle before any native edit; preserve current SDK, committed Tick ordering and failed-session semantics. '
               'Renderer CPU preparation also remains measured work; no unchanged duration/RSS reruns or deferred device capture.')
queue_path = Path('docs/testing/ENGINE-DELIVERY-QUEUE-v1.json')
queue = read(queue_path)
queue['currentRendererTransferOwnershipFix'] = entry
queue['currentUiPublicationAttribution']['nextAction'] = 'Renderer phases and transfer-ownership repair completed; follow currentRendererTransferOwnershipFix and queue firstAction. Previous attribution remains diagnostic at its recorded revision.'
for row in queue['queue'][:2]:
    row['firstAction'] = next_action
queue['deliveryClosure']['executionPriority'][0]['current'] = 'Mixed static3Dmesh reuse and private MessagePort transfer ownership repaired. Renderer admission/ownership median2.40->1.30ms, P953.70->1.90ms in scoped paired diagnostics; next inspect ordinary native pose refresh.'
queue_path.write_text(json.dumps(queue, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
status_path = Path('docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json')
status = read(status_path)
status['currentRendererTransferOwnershipFix'] = entry
status['currentSourceApplicabilityDelta']['additionalDelta'] = {
    'evidence': ref(path), 'sources': sources,
    'wholeCurrentDeliveryMatrixReassembled': False, 'newFormalAcceptance': False,
}
status['currentOriginalCriteriaSummary']['sourceApplicability'] = '14 executed criteria retain their recorded revisions. Mixed mesh projection and private MessagePort ownership changes have scoped functional/work/latency evidence; no blanket current-build or performance requalification.'
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'record': ref(path), 'formalProgress': '33/48', 'retiredOwners': after['retiredOwners']}, ensure_ascii=False))
