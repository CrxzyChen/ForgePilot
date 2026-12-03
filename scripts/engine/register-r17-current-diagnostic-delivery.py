"""Record the current candidate checks and one delivery-first execution order."""
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return dict(path=str(Path(path).resolve()), sha256=sha(path))


diagnostic_path, registry_path = map(Path, sys.argv[1:3])
diagnostic, registry = read(diagnostic_path), read(registry_path)
assert diagnostic['status'] == 'VERIFIED_CURRENT_DIAGNOSTIC_REPLAY_BUILD_AND_TICK_ASSERTIONS'
assert diagnostic['summary']['gateCases'] == 51 and len(diagnostic['corruptionControls']) == 4
assert registry['status'] == 'VERIFIED_CURRENT_REGISTRY_ADMISSION_SCOPE' and registry['gateCases'] == 11
assert diagnostic['originalCasesNewlyCompleted'] == registry['originalCasesCompleted'] == []
for record in [diagnostic, registry]:
    for path, digest in record['bindings'].items():
        assert sha(path) == digest, path
protected = read(ROOT/'artifacts/engine-functional/r18-ik-candidate-windows/verified-a9_341nj/registration.json')['protected']
for path, digest in protected.items():
    assert sha(ROOT/path) == digest, path
entry = dict(**ref(diagnostic_path), status=diagnostic['status'], summary=diagnostic['summary'],
             registryAdmission=ref(registry_path), registryCases=11, qualification='NOT_RUN', formalAdmission=False)
next_action = (
    'Keep the current Release candidate fixed while closing P89-02-C1. Current original diagnostic/replay/log/budget/build/control-tick checks now pass51cases '
    '(39builds,144replay hash comparisons,216controlTicks), with exact original C2/C4 rechecks and4corruption controls. '
    'The registry delta is covered by11verified current cases; prior9current host/revision cases and the rollback/trace applicability reviews remain available. '
    'Finish one explicit applicability reconciliation of original authoring/approval/recovery/template/GUI assertions against the41changed source epochs; '
    'reuse unchanged controls and execute only any genuinely uncovered changed path. Do not repeat the completed diagnostic/build suites or long matrices without a relevant change. '
    'Then address independent bounded-memory calibration and complete-frame/input/observer qualification. Deferred GPU/audio and unavailable native192DPI remain separate. '
    'No new optional capability or micro-optimization before this functional closeout unless a failing delivery assertion requires a product fix.'
)
out = diagnostic_path.parent
modified = {}
for rel in ['docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json']:
    path = ROOT/rel; before = path.read_bytes(); value = read(path)
    formal = value.get('formalProgress')
    statuses = [(r['id'], r['formalStatus'], r['independentConstructionStatus']) for r in value.get('cases', [])]
    value['currentDiagnosticDeliveryCandidate'] = entry
    if 'deliveryFocus' in value:
        focus = value['deliveryFocus']; closure = value['deliveryClosure']
        assert focus['formalProgress']['accepted'] == 33
        assert focus['r17ExecutedOriginalCriteria'] == 22 and focus['r18ExecutedOriginalCriteria'] == 17
        focus['nextAction'] = closure['nextExecutable'] = next_action
        focus['currentDiagnosticDeliveryCandidate'] = entry
        focus['candidatePolicy'] = 'Hold the current functional candidate through whole-case closure; only a failing delivery assertion justifies changing it before that closeout.'
        focus['priorityOrder'][0]['current'] = entry
        item = next(r for r in value['queue'] if r['id'] == 'original-case-closure')
        item['firstAction'] = next_action; item['currentDiagnosticDeliveryCandidate'] = entry
        # The older closure priority array was stale and contradicted nextAction.
        closure['previousExecutionPriority'] = closure['executionPriority']
        closure['executionPriority'] = focus['priorityOrder']
        closure['latestCompleted'] = entry
        closure['whyUnchanged'].append('The current candidate now has51refreshed diagnostic/replay/build/tick checks and11verified registry checks. These replace affected supporting scopes; the whole R17 functional reconciliation and numerical qualification are not yet complete. They are not new formal tasks.')
    else:
        assert value['currentFunctionalCaseSummary']['totalExecutedOriginalCases'] == 22
        value['next'][0] = next_action
        case = next(c for c in value['cases'] if c['id'] == 'P89-02-C1')
        case['currentDiagnosticDeliverySupplement'] = entry
    assert value.get('formalProgress') == formal
    assert statuses == [(r['id'], r['formalStatus'], r['independentConstructionStatus']) for r in value.get('cases', [])]
    (out/('before-'+path.name)).write_bytes(before)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    modified[rel] = sha(path)
for path, digest in protected.items():
    assert sha(ROOT/path) == digest, path
registration = dict(status='REGISTERED_CURRENT_DELIVERY_ASSERTIONS_AND_PRIORITY', entry=entry, modified=modified,
                    protected=protected, formalProgress='33/48', r17ScopedCriteria=22, r18ScopedCriteria=17,
                    originalCasesPromoted=[], qualification='NOT_RUN', formalAdmission=False,
                    checkerCorrection='Initial post-audit attempted to hash the superseded first MCP output ZIP. Corrected to the original actor archiveEvidence snapshot, retaining all24per-invocation archives and their exact recorded hashes; no product/actor/assertion changed or workload rerun.')
with (out/'registration.json').open('x', encoding='utf8') as stream:
    json.dump(registration, stream, ensure_ascii=False, indent=2)
print(json.dumps(dict(registration=ref(out/'registration.json'), formalProgress='33/48', currentChecks=51, registryChecks=11)))
