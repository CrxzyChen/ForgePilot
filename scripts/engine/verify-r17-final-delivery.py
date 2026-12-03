"""Independently verify the original R17 delivery-report scope."""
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


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(p, expected=None):
    path = str((ROOT / p).resolve())
    actual = bindings.setdefault(path, sha(path))
    assert expected is None or expected == actual, 'REFERENCE_CHANGED:' + path
    return path


def referenced(r):
    return read(bind(r['path'], r['sha256']))


prepared_path = Path(sys.argv[1]).resolve()
prepared = read(bind(prepared_path))
assert prepared['identity'] == 'r17-final-delivery-prepared/1' and prepared['status'] == 'PREPARED_NOT_ACCEPTED'
bind(prepared['producer']['path'], prepared['producer']['sha256'])
matrix, guide = referenced(prepared['matrix']), referenced(prepared['guide'])
snapshots = {k: referenced(v) for k, v in prepared['snapshots'].items()}
status = snapshots['docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json']
queue = snapshots['docs/testing/ENGINE-DELIVERY-QUEUE-v1.json']
contract = referenced(matrix['contract'])
assert matrix['contract']['path'] == str((ROOT / status['contract']['receipt']).resolve())
delivery_contract, policy = referenced(matrix['deliveryContract']), referenced(matrix['policy'])
assert delivery_contract['originalCase'] == 'P89-02-C4' and delivery_contract['dimension'] == 'delivery'
original = next(c for c in contract['caseParameters'] if c['id'] == 'P89-02-C4')
mapping = next(c for c in policy['caseMapping'] if c['id'] == original['id'])
assert mapping['dimensions'] == ['delivery'] and mapping['originalExpected'] == original['expected']
reports = {name: referenced(ref) for name, ref in matrix['evidence'].items()}
assert set(reports) == {'authoring', 'diagnostics', 'integration', 'hosts', 'audit'}
for name, key in [('authoring', 'currentAuthoringFunctionalAssembly'), ('diagnostics', 'currentDiagnosticFunctionalAssembly'),
                  ('integration', 'currentIntegrationFunctionalAssembly'), ('hosts', 'currentFourHostIntegration'), ('audit', 'currentEvidenceAcceptanceAudit')]:
    old = status[key]
    path, digest = (old['path'], old['sha256']) if 'path' in old else (old['receipt'], old['receiptSha256'])
    assert matrix['evidence'][name] == {'path': str((ROOT / path).resolve()), 'sha256': digest}
for name, task in [('authoring', 'P88-01'), ('diagnostics', 'P88-02'), ('integration', 'P89-01')]:
    report = reports[name]
    assert report['status'] == 'PASS' and report['failures'] == report['skips'] == report['changedInputs'] == []
    assert [(c['id'], c['status']) for c in report['cases']] == [(f'{task}-C{i}', 'PASS') for i in range(1, 5)]
    assert report['qualification'] == 'NOT_RUN' and report['formalAdmission'] is False
assert reports['authoring']['cases'][0]['details']['semanticChanges'] == 72
assert reports['authoring']['cases'][2]['details']['solverRollback'] == 'NOT_ESTABLISHED'
assert reports['authoring']['cases'][2]['details']['externalIoRollback'] == 'NOT_SUPPORTED'
host = reports['hosts']
assert host['status'] == 'PASS_CURRENT_FOUR_HOST_COMPONENT_PARITY' and host['committedTicks'] == 288
assert host['selectedComponents'] == [13, 17, 19] and host['sourceUnavailablePortableRuns'] == 3
audit = reports['audit']
assert audit['case'] == 'P89-02-C3' and audit['status'] == 'PASS_ORIGINAL_EVIDENCE_AUDIT_CASE'
assert audit['summary']['historicalFailReports'] == 191 and audit['summary']['reportsWithSkips'] == 0
assert audit['failures'] == audit['skips'] == []
assert status['currentFunctionalCaseSummary']['totalExecutedOriginalCases'] == 21
expected_sources = {}
for name in ['authoring', 'diagnostics', 'integration', 'hosts']:
    for path, digest in reports[name]['bindings'].items():
        path = Path(path).resolve()
        try:
            local = path.relative_to(ROOT)
        except ValueError:
            continue
        if local.parts[0] not in {'studio', 'crates', 'sdk', 'lib', 'mcp', 'schemas'}:
            continue
        key = (str(path), digest)
        if key not in expected_sources:
            actual = sha(path) if path.is_file() else None
            if actual:
                bindings[str(path)] = actual
            expected_sources[key] = {'path': str(path), 'recordedSha256': digest, 'currentSha256': actual,
                'status': 'UNCHANGED' if actual == digest else 'CHANGED' if actual else 'MISSING', 'evidence': []}
        expected_sources[key]['evidence'].append(name)
assert expected_sources
plan = referenced(matrix['formalBoard']['plan'])
bind(matrix['formalBoard']['roadmap']['path'], matrix['formalBoard']['roadmap']['sha256'])
expected_board = {r['code']: {'accepted': sum(t['status'] == 'PASSED' for t in r['tasks']), 'total': len(r['tasks']), 'dependsOn': r['dependsOn']} for r in plan['rounds']}
r17 = next(r for r in plan['rounds'] if r['code'] == 'R17')
expected_ids = [c['id'] for t in r17['tasks'] for c in t['cases']]
assert len(expected_ids) == 24 and len(set(expected_ids)) == 24
assert expected_board['R17']['accepted'] == 0 and expected_board['R17']['dependsOn'] == ['R16']
for feature in matrix['features']:
    for layer in feature['layers'].values():
        bind(layer['ownerLocationOnly']['path'], layer['ownerLocationOnly']['sha256'])


def validate(m, g):
    assert m['identity'] == 'r17-current-delivery-matrix/1' and m['case'] == 'P89-02-C4'
    assert m['status'] == 'RECORDED_EXECUTED_SCOPES_CURRENT_APPLICABILITY_EXPLICIT'
    assert m['qualification'] == g['qualification'] == 'NOT_RUN' and m['formalAdmission'] is g['formalAdmission'] is False
    assert m['selectedSdk'] == g['selectedSdk'] == contract['selectedSdk']
    assert m['originalBudget'] == contract['budget'] and m['policy'] == matrix['policy']
    assert m['evidence'] == matrix['evidence']
    assert len(m['features']) == len(contract['features']) == 6
    for feature, old in zip(m['features'], contract['features'], strict=True):
        restored = copy.deepcopy(feature)
        layers = restored.pop('layers')
        restored['delivery'] = restored.pop('recordedDeliveryContract')
        restored['implementationAdmission'] = restored.pop('recordedContractAdmission')
        assert restored == old, 'ORIGINAL_FEATURE_CHANGED'
        assert set(layers) == {'internal', 'compiler', 'guest', 'Studio', 'Player'}
        for layer, entry in layers.items():
            unavailable = layer == 'guest' or (layer == 'Player' and feature['id'] == 'permission-transaction-audit-recovery')
            assert entry['state'] == ('SOURCE_AUTHORING_UNAVAILABLE_BY_DESIGN' if unavailable else 'RECORDED_EXECUTION_SCOPE_NOT_READMITTED')
            owner = entry['ownerLocationOnly']
            assert owner['path'] == str((ROOT / old['delivery'][layer]['owner']).resolve())
            assert owner['sha256'] == bindings[owner['path']] and entry['qualification'] == 'NOT_RUN'
            assert entry['scope'] and entry['access'] == old['delivery'][layer].get('access')
            if unavailable:
                assert entry['execution'] == []
            else:
                assert entry['execution']
                for reference in entry['execution']:
                    report = reports[reference['receipt']]
                    assert next(c for c in report['cases'] if c['id'] == reference['case'])['status'] == 'PASS'
                if layer == 'Player':
                    assert entry['componentEvidence'] == m['evidence']['hosts']
                if feature['id'] == 'permission-transaction-audit-recovery':
                    assert {r['case'] for r in entry['execution']} == {'P88-01-C2', 'P88-01-C3', 'P89-01-C2'}
    assert m['sourceComparison'] == list(expected_sources.values()), 'SOURCE_DRIFT_HIDDEN'
    expected_cases = [{'id': c['id'], 'formalStatus': c['formalStatus'], 'scopedStatus': c['independentConstructionStatus'], 'support': c['support']} for c in status['cases']]
    assert m['originalCases'] == expected_cases and [c['id'] for c in m['originalCases']] == expected_ids
    assert m['priorTaskScopeReadiness'] == status['independentTaskReadiness']
    assert m['priorScopedSummary'] == status['currentFunctionalCaseSummary']
    assert {r.get('case', r.get('dependency')) for r in m['remainingAcceptance']} == {'P89-02-C1', 'P89-02-C2', 'R16'}
    assert all(r['work'] for r in m['remainingAcceptance'])
    assert m['externalConditions'] == queue['externalConditions'], 'DEFERRAL_HIDDEN'
    board = m['formalBoard']
    assert board['rounds'] == expected_board and board['accepted'] == 33 and board['total'] == 48
    assert m['ownerConfirmation'] == {'status': 'NOT_CONFIRMED', 'releaseAuthorized': False}
    assert g['identity'] == 'r17-developer-delivery-guide/1' and g['capabilityMatrix'] == prepared['matrix']
    assert g['implementationEvidenceIndex'] == prepared['snapshots']['docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json']
    assert len(g['workflow']) == 4 and len(g['limits']) == 4 and all(g['workflow'] + g['limits'])
    for field in ['remainingAcceptance', 'externalConditions', 'ownerConfirmation', 'formalBoard']:
        assert g[field] == m[field]


validate(matrix, guide)
controls = []
for name, mutate in [
    ('missing-layer', lambda m, g: m['features'][0]['layers'].pop('Studio')),
    ('missing-feature', lambda m, g: m['features'].pop()),
    ('false-current-execution', lambda m, g: m['features'][0]['layers']['Studio'].update(state='PASS_CURRENT')),
    ('fake-guest-authoring', lambda m, g: m['features'][0]['layers']['guest'].update(state='AVAILABLE')),
    ('missing-case-evidence', lambda m, g: m['features'][0]['layers']['compiler'].update(execution=[])),
    ('hidden-source-drift', lambda m, g: m['sourceComparison'].pop()),
    ('missing-original-case', lambda m, g: m['originalCases'].pop()),
    ('changed-budget', lambda m, g: m['originalBudget'].update(warmSemanticOperationP95Ms=2000)),
    ('false-performance', lambda m, g: m.update(qualification='PASS')),
    ('false-formal-promotion', lambda m, g: m['formalBoard'].update(accepted=34)),
    ('omitted-deferral', lambda m, g: m['externalConditions'].pop()),
    ('false-confirmation', lambda m, g: m['ownerConfirmation'].update(status='CONFIRMED')),
    ('hidden-audit', lambda m, g: m['evidence'].pop('audit')),
    ('guide-mismatch', lambda m, g: g['capabilityMatrix'].update(sha256='0' * 64)),
]:
    m, g = copy.deepcopy(matrix), copy.deepcopy(guide)
    mutate(m, g)
    try:
        validate(m, g)
    except (AssertionError, KeyError, StopIteration):
        controls.append({'id': name, 'status': 'REJECTED'})
    else:
        raise AssertionError('NEGATIVE_CONTROL_ACCEPTED:' + name)
bind(__file__)
out = Path(tempfile.mkdtemp(prefix='verified-', dir=prepared_path.parent.parent))
record = {'identity': 'r17-final-delivery-review/1', 'case': 'P89-02-C4', 'status': 'PASS_ORIGINAL_DELIVERY_REPORT_CASE',
    'dimensions': {'delivery': 'PASS'}, 'prepared': {'path': str(prepared_path), 'sha256': sha(prepared_path)},
    'matrix': prepared['matrix'], 'guide': prepared['guide'], 'controls': controls, 'bindings': bindings,
    'summary': {'features': 6, 'layersPerFeature': 5, 'originalCases': 24, 'comparedProductEpochs': len(expected_sources),
        'changedProductEpochs': sum(c['status'] != 'UNCHANGED' for c in expected_sources.values()),
        'preservedAuditedFailedReports': audit['summary']['historicalFailReports'], 'scopedCriteriaBefore': 21,
        'scopedCriteriaAfterRegistration': 22, 'formalProgress': '33/48', 'ownerConfirmation': 'NOT_CONFIRMED'},
    'limits': ['Delivery reporting only; historical functional execution remains at its recorded source/build epoch.',
        'P89-02-C1/C2, R16 dependency and owner confirmation remain incomplete. No performance or release authorization.'],
    'failures': [], 'skips': [], 'qualification': 'NOT_RUN', 'formalAdmission': False}
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'review': str(path), 'sha256': sha(path), 'bindings': len(bindings), 'negativeControls': len(controls)}))
