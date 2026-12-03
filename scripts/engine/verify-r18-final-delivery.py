"""Independent P92-02-C4 checks over the prepared delivery artifacts."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
bindings = {}


def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))


def digest(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(p, expected=None):
    p = str((ROOT / p).resolve())
    if p not in bindings:
        bindings[p] = digest(p)
    if expected is not None:
        assert bindings[p] == expected, 'REFERENCE_CHANGED:' + p
    return p


def referenced(r):
    return read(bind(r['path'], r['sha256']))


def references(value):
    if isinstance(value, dict):
        if isinstance(value.get('path'), str) and isinstance(value.get('sha256'), str):
            yield value
        for child in value.values():
            yield from references(child)
    elif isinstance(value, list):
        for child in value:
            yield from references(child)


prepared_path = Path(sys.argv[1]).resolve()
prepared = read(bind(prepared_path))
assert prepared['status'] == 'PREPARED_NOT_ACCEPTED'
matrix, guide = referenced(prepared['matrix']), referenced(prepared['guide'])
snapshots = {key: referenced(value) for key, value in prepared['snapshots'].items()}
old_matrix = snapshots['docs/testing/R18-CURRENT-DELIVERY-MATRIX.json']
old_guide = snapshots['docs/testing/R18-DEVELOPER-DELIVERY-GUIDE.json']
status = snapshots['docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json']
queue = snapshots['docs/testing/ENGINE-DELIVERY-QUEUE-v1.json']
plan = read(bind('docs/design/ENGINE-FUNCTIONAL-PLAN.json'))
contract = referenced(old_matrix['contract'])
policy = read(bind('docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'))
mapping = next(c for c in policy['caseMapping'] if c['id'] == 'P92-02-C4')
original = next(c for c in contract['originalCases'] if c['id'] == 'P92-02-C4')
assert mapping['dimensions'] == ['delivery'] and mapping['originalExpected'] == original['expected']
assert status['currentOriginalCriteriaSummary']['executedOriginalCriteria'] == 16
assert next(c for c in status['originalCases'] if c['id'] == 'P92-02-C4')['currentExecution']['status'] == 'NOT_RUN'
prior_review = referenced(queue['currentDeliveryMatrix'])
assert referenced(prior_review['matrix']) == old_matrix
assembly = referenced(prior_review['assembly'])
expected_sources = []
for path, old_hash in assembly['bindings'].items():
    p = Path(path)
    try:
        local = p.relative_to(ROOT)
    except ValueError:
        continue
    if local.parts[0] in {'studio', 'crates', 'sdk', 'lib', 'mcp', 'schemas'}:
        current = digest(p) if p.is_file() else None
        if current:
            bindings[str(p)] = current
        expected_sources.append({'path': str(p), 'recordedSha256': old_hash, 'currentSha256': current,
                                 'status': 'UNCHANGED' if old_hash == current else 'CHANGED' if current else 'MISSING'})
audit = referenced(queue['currentR18EvidenceAcceptanceAudit'])
assert audit['case'] == 'P92-02-C3' and audit['status'] == 'PASS_ORIGINAL_EVIDENCE_AUDIT_CASE'
assert audit['summary']['preservedNonpasses'] == 71 and audit['summary']['changedInputEpochs'] == 132
layers = {'internal', 'compiler', 'guest', 'Studio', 'Player'}
expected_cases = [{'id': c['id'], 'formalStatus': c['status'], 'scopedStatus': c['currentExecution']['status'],
                   'remaining': c['currentExecution'].get('remaining')} for c in status['originalCases']]
expected_rounds = {r['code']: {'accepted': sum(t['status'] == 'PASSED' for t in r['tasks']),
    'total': len(r['tasks']), 'dependsOn': r['dependsOn']} for r in plan['rounds']}
bind('lib/roadmap.ts')
for feature in matrix['features']:
    for layer in layers:
        for value in references(feature[layer]):
            bind(value['path'], value['sha256'])
for name in ['evidence', 'rawComponentSources']:
    for value in references(matrix[name]):
        bind(value['path'], value['sha256'])
for value in references(guide):
    bind(value['path'], value['sha256'])
for value in references(matrix['deliveryCloseout']['subsequentScopedEvidence']):
    bind(value['path'], value['sha256'])


def validate(m, g):
    assert m['identity'] == 'r18-current-delivery-matrix/2'
    assert m['status'] == 'RECORDED_EXECUTED_SCOPES_CURRENT_APPLICABILITY_EXPLICIT'
    clean = copy.deepcopy(m)
    close = clean.pop('deliveryCloseout')
    clean['identity'], clean['status'] = old_matrix['identity'], old_matrix['status']
    for feature in clean['features']:
        assert set(feature['owners']) == layers
        for layer in layers:
            applicability = feature[layer].pop('currentApplicability')
            assert applicability['status'] == 'RECORDED_EXECUTION_SCOPE_NOT_READMITTED', 'FALSE_CURRENT_EXECUTION'
            p = Path(feature['owners'][layer]['path'])
            actual = bindings.get(str(p)) if p.is_file() else None
            if actual is None and p.is_file():
                actual = digest(p)
            assert applicability['ownerCurrentSha256'] == actual
            assert applicability['ownerMatchesRecordedLocation'] == (actual == feature['owners'][layer]['sha256'])
            assert applicability['reason']
    assert clean == old_matrix, 'ORIGINAL_SCOPE_BUDGET_OR_REFERENCE_CHANGED'
    assert len(m['features']) == len(contract['features']) == 10
    assert close['identity'] == 'r18-final-delivery/1' and close['case'] == 'P92-02-C4'
    assert close['dimensions'] == ['delivery'] and close['scopeCountBeforeThisCase'] == 16
    assert close['sourceComparison'] == expected_sources, 'SOURCE_DRIFT_HIDDEN'
    assert close['sourceComparisonBasis'] == prior_review['assembly']
    assert close['previousMatrix'] == prior_review['matrix']
    assert close['evidenceAudit'] == queue['currentR18EvidenceAcceptanceAudit'], 'EVIDENCE_FAILURES_HIDDEN'
    assert close['subsequentScopedEvidence'] == {k: queue[k] for k in ['currentStudioCollectorCost', 'currentRendererControllerOwnership', 'currentPoseDecoderOwnership']}
    assert close['originalCases'] == expected_cases and len(expected_cases) == 24, 'CASE_DISPOSITION_CHANGED'
    assert close['remainingAcceptance'] == queue['deliveryClosure']['remainingAcceptance']
    board = close['formalBoard']
    assert board['rounds'] == expected_rounds and board['accepted'] == 33 and board['total'] == 48, 'FORMAL_PROMOTION'
    for name in ['plan', 'roadmap']:
        assert board[name]['sha256'] == bindings[str(Path(board[name]['path']).resolve())]
    assert close['externalConditions'] == queue['externalConditions'], 'DEFERRAL_HIDDEN'
    assert close['ownerConfirmation']['status'] == 'NOT_CONFIRMED' and close['ownerConfirmation']['releaseAuthorized'] is False, 'FALSE_OWNER_CONFIRMATION'
    assert close['qualification'] == 'NOT_RUN' and close['formalAdmission'] is False
    assert g['identity'] == 'r18-developer-delivery-guide/2' and g['capabilityMatrix'] == prepared['matrix'], 'GUIDE_MATRIX_MISMATCH'
    g_old = copy.deepcopy(g)
    guide_close = g_old.pop('deliveryCloseout')
    g_old['identity'], g_old['capabilityMatrix'] = old_guide['identity'], old_guide['capabilityMatrix']
    assert g_old == old_guide, 'GUIDE_CONTRACT_CHANGED'
    assert guide_close['case'] == 'P92-02-C4' and guide_close['sourceApplicability']
    for name in ['ownerConfirmation', 'formalBoard', 'externalConditions']:
        assert guide_close[name] == close[name]


validate(matrix, guide)
controls = []
mutations = [
    ('missing-layer', lambda m, g: m['features'][0].pop('Studio')),
    ('missing-feature', lambda m, g: m['features'].pop()),
    ('fake-current-execution', lambda m, g: m['features'][0]['Studio']['currentApplicability'].update(status='PASS_CURRENT')),
    ('hidden-source-drift', lambda m, g: m['deliveryCloseout']['sourceComparison'].pop()),
    ('missing-original-case', lambda m, g: m['deliveryCloseout']['originalCases'].pop()),
    ('changed-budget', lambda m, g: m['budgets'].update(fabricatedBudget=1)),
    ('false-performance', lambda m, g: m['numericQualification'].update(status='PASS')),
    ('false-formal-promotion', lambda m, g: m['deliveryCloseout']['formalBoard'].update(accepted=34)),
    ('omitted-deferral', lambda m, g: m['deliveryCloseout']['externalConditions'].pop()),
    ('false-confirmation', lambda m, g: m['deliveryCloseout']['ownerConfirmation'].update(status='CONFIRMED')),
    ('hidden-audit', lambda m, g: m['deliveryCloseout'].update(evidenceAudit={})),
    ('guide-mismatch', lambda m, g: g['capabilityMatrix'].update(sha256='0' * 64)),
]
for name, mutate in mutations:
    m, g = copy.deepcopy(matrix), copy.deepcopy(guide)
    mutate(m, g)
    try:
        validate(m, g)
    except (AssertionError, KeyError):
        controls.append({'name': name, 'status': 'REJECTED'})
    else:
        raise AssertionError('NEGATIVE_CONTROL_ACCEPTED:' + name)
bind(__file__)
for value in references(prepared):
    bind(value['path'], value['sha256'])
out = Path(tempfile.mkdtemp(prefix='verified-', dir=prepared_path.parent.parent))
record = {'identity': 'r18-final-delivery-review/1', 'case': 'P92-02-C4', 'status': 'PASS_ORIGINAL_DELIVERY_REPORT_CASE',
    'dimensions': {'delivery': 'PASS'}, 'prepared': {'path': str(prepared_path), 'sha256': digest(prepared_path)},
    'matrix': prepared['matrix'], 'guide': prepared['guide'], 'controls': controls, 'bindings': bindings,
    'summary': {'features': 10, 'layersPerFeature': 5, 'originalCases': 24, 'comparedProductInputs': len(expected_sources),
                'changedProductInputs': sum(c['status'] != 'UNCHANGED' for c in expected_sources),
                'preservedAuditedNonpasses': 71, 'scopedCriteriaBefore': 16, 'scopedCriteriaAfterRegistration': 17,
                'formalProgress': '33/48', 'ownerConfirmation': 'NOT_CONFIRMED'},
    'failures': [], 'skips': [], 'qualification': 'NOT_RUN', 'formalAdmission': False,
    'scope': 'Delivery reporting only; preserve original recorded execution scopes, all current source differences and unqualified performance. Owner confirmation and installation/publication are not granted.'}
(out / 'record.json').write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'review': str(out / 'record.json'), 'status': record['status'], 'summary': record['summary'], 'controls': len(controls)}))
