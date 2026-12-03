"""Prepare P89-02-C4 reporting with historical execution scopes explicit."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-final-delivery'
BASE.mkdir(exist_ok=True)


def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def ref(p):
    p = (ROOT / p).resolve()
    return {'path': str(p), 'sha256': sha(p)}


def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


out = Path(tempfile.mkdtemp(prefix='baseline-' if '--baseline' in sys.argv else 'prepared-', dir=BASE))
snapshots = {}
for name in ['docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json', 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json']:
    path = out / Path(name).name
    path.write_bytes((ROOT / name).read_bytes())
    snapshots[name] = ref(path)
status, queue = [read(r['path']) for r in snapshots.values()]
contract = read(ROOT / status['contract']['receipt'])
policy = read(ROOT / 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json')
original = next(c for c in contract['caseParameters'] if c['id'] == 'P89-02-C4')
mapping = next(c for c in policy['caseMapping'] if c['id'] == original['id'])
assert mapping['dimensions'] == ['delivery'] and mapping['originalExpected'] == original['expected']
assert status['currentFunctionalCaseSummary']['totalExecutedOriginalCases'] == 21
assert next(c for c in status['cases'] if c['id'] == original['id'])['independentConstructionStatus'] == 'NOT_RUN'
if '--baseline' in sys.argv:
    assert not (ROOT / 'docs/testing/R17-CURRENT-DELIVERY-MATRIX.json').exists()
    write(out / 'result.json', {'identity': 'r17-final-delivery-baseline/1', 'status': 'INCOMPLETE_DELIVERY_REPORT',
        'case': original['id'], 'missing': ['Six-feature/five-layer executed-scope matrix', 'Current product-source applicability and developer guide',
            'Complete original-case/board reconciliation and separate owner confirmation'],
        'snapshots': snapshots, 'contract': ref('docs/testing/R17-FINAL-DELIVERY-v1.json'), 'qualification': 'NOT_RUN', 'formalAdmission': False})
    print(json.dumps({'baseline': str(out / 'result.json')}))
    sys.exit(0)

evidence = {}
for name, key in [('authoring', 'currentAuthoringFunctionalAssembly'), ('diagnostics', 'currentDiagnosticFunctionalAssembly'),
                  ('integration', 'currentIntegrationFunctionalAssembly'), ('hosts', 'currentFourHostIntegration'), ('audit', 'currentEvidenceAcceptanceAudit')]:
    row = status[key]
    path, expected = (row['path'], row['sha256']) if 'path' in row else (row['receipt'], row['receiptSha256'])
    assert sha(ROOT / path) == expected
    evidence[name] = ref(path)
comparison = {}
for name in ['authoring', 'diagnostics', 'integration', 'hosts']:
    report = read(evidence[name]['path'])
    for p, digest in report['bindings'].items():
        path = Path(p).resolve()
        try:
            relative = path.relative_to(ROOT)
        except ValueError:
            continue
        if relative.parts[0] not in {'studio', 'crates', 'sdk', 'lib', 'mcp', 'schemas'}:
            continue
        key = (str(path), digest)
        if key not in comparison:
            actual = sha(path) if path.is_file() else None
            comparison[key] = {'path': str(path), 'recordedSha256': digest, 'currentSha256': actual,
                'status': 'UNCHANGED' if actual == digest else 'CHANGED' if actual else 'MISSING', 'evidence': []}
        comparison[key]['evidence'].append(name)

features = []
for feature in contract['features']:
    row = copy.deepcopy(feature)
    row['recordedContractAdmission'] = row.pop('implementationAdmission')
    row['recordedDeliveryContract'] = row.pop('delivery')
    primary = 'diagnostics' if row['id'] == 'diagnostics-replay-independent-build' else 'authoring'
    task = 'P88-02' if primary == 'diagnostics' else 'P88-01'
    row['layers'] = {}
    for layer, owner in row['recordedDeliveryContract'].items():
        unavailable = layer == 'guest' or (layer == 'Player' and row['id'] == 'permission-transaction-audit-recovery')
        refs = [] if unavailable else [{'receipt': primary, 'case': task + '-C1'}, {'receipt': 'integration', 'case': 'P89-01-C1'}]
        if row['id'] == 'permission-transaction-audit-recovery' and not unavailable:
            refs = [{'receipt': 'authoring', 'case': 'P88-01-C2'}, {'receipt': 'authoring', 'case': 'P88-01-C3'}, {'receipt': 'integration', 'case': 'P89-01-C2'}]
        row['layers'][layer] = {
            'state': 'SOURCE_AUTHORING_UNAVAILABLE_BY_DESIGN' if unavailable else 'RECORDED_EXECUTION_SCOPE_NOT_READMITTED',
            'ownerLocationOnly': ref(owner['owner']), 'execution': refs,
            'scope': ('No guest source writes or authoring transactions.' if layer == 'guest' else
                'Player has no source authoring or approval authority. Compiled selected component consumption only; no solver/device/pixel equivalence inferred.' if layer == 'Player' else
                'Selected source authoring, validation and component admission in the linked original cases. No full current-source or numerical qualification.'),
            'access': owner.get('access'), 'qualification': 'NOT_RUN'}
        if layer == 'Player' and not unavailable:
            row['layers'][layer]['execution'] = [{'receipt': 'integration', 'case': 'P89-01-C1'}, {'receipt': 'diagnostics', 'case': 'P88-02-C1'}]
            row['layers'][layer]['componentEvidence'] = evidence['hosts']
    features.append(row)
plan = read(ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json')
board = {r['code']: {'accepted': sum(t['status'] == 'PASSED' for t in r['tasks']), 'total': len(r['tasks']), 'dependsOn': r['dependsOn']} for r in plan['rounds']}
assert sum(r['accepted'] for r in board.values()) == 33
remaining = [
    {'case': 'P89-02-C1', 'work': 'Re-admit affected functional/negative/lifecycle scopes to the final source closure and assemble the whole round; preserve all mandatory failures and skips.'},
    {'case': 'P89-02-C2', 'work': 'Finish applicable source/packaged, human/MCP, cold/hot per-class end-to-end latency and work/capacity qualification under v2; independently calibrate active-memory trend before fresh qualification.'},
    {'dependency': 'R16', 'work': 'Audio second-output case, current native192DPI integration and memory/GPU/performance qualification remain incomplete; formal R17 acceptance cannot precede R16.'}]
matrix = {'identity': 'r17-current-delivery-matrix/1', 'case': original['id'], 'status': 'RECORDED_EXECUTED_SCOPES_CURRENT_APPLICABILITY_EXPLICIT',
    'contract': ref(status['contract']['receipt']), 'deliveryContract': ref('docs/testing/R17-FINAL-DELIVERY-v1.json'),
    'policy': ref('docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'), 'selectedSdk': contract['selectedSdk'],
    'features': features, 'evidence': evidence, 'sourceComparison': list(comparison.values()),
    'originalBudget': contract['budget'], 'budgetInterpretation': 'Use the bound v2 policy; original values are retained, not asserted to be current enforcement or qualified measurements.',
    'originalCases': [{'id': c['id'], 'formalStatus': c['formalStatus'], 'scopedStatus': c['independentConstructionStatus'],
                       'support': c['support']} for c in status['cases']],
    'priorTaskScopeReadiness': status['independentTaskReadiness'], 'priorScopedSummary': status['currentFunctionalCaseSummary'],
    'remainingAcceptance': remaining, 'externalConditions': queue['externalConditions'],
    'formalBoard': {'plan': ref('docs/design/ENGINE-FUNCTIONAL-PLAN.json'), 'roadmap': ref('lib/roadmap.ts'), 'rounds': board, 'accepted': 33, 'total': 48},
    'ownerConfirmation': {'status': 'NOT_CONFIRMED', 'releaseAuthorized': False},
    'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'matrix.json', matrix)
guide = {'identity': 'r17-developer-delivery-guide/1', 'capabilityMatrix': ref(out / 'matrix.json'),
    'selectedSdk': contract['selectedSdk'],
    'workflow': ['Select the installed Game SDK/backend/content version. Game IR source is authoritative.',
        'Human and AI changes use the shared semantic commands; read the complete addressed review before host-authorized approval. Preserve conflict, cancellation and audit checks.',
        'Rollback restores transaction-owned source files. It does not establish solver or external-I/O rollback; failed runtime owners remain failed until a new session.',
        'Build/replay and diagnostics retain source/tool/artifact identity. Player consumes compiled DTOs, never live World storage or source-authoring authority.'],
    'limits': ['3D physics is required for navigation; 2D navigation is unavailable.',
        'Clock authoring is not proof of skeletal pixels, material pixels or real device playback.',
        'Large assets, paged review and bounded returns have separate versioned implementation evidence in the bound R17 status snapshot. Original whole-project32MiB assumptions are not a universal game capacity promise; 16-file/operation transactions remain a supported bounded profile.',
        'Functional source evidence and actual scoped host executions do not establish current Release timing, memory or physical device qualification.'],
    'implementationEvidenceIndex': snapshots['docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'],
    'remainingAcceptance': remaining, 'externalConditions': queue['externalConditions'],
    'ownerConfirmation': matrix['ownerConfirmation'], 'formalBoard': matrix['formalBoard'], 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'guide.json', guide)
write(out / 'prepared.json', {'identity': 'r17-final-delivery-prepared/1', 'status': 'PREPARED_NOT_ACCEPTED',
    'matrix': ref(out / 'matrix.json'), 'guide': ref(out / 'guide.json'), 'snapshots': snapshots, 'producer': ref(__file__),
    'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'prepared': str(out / 'prepared.json'), 'productEpochs': len(comparison), 'changedEpochs': sum(c['status'] != 'UNCHANGED' for c in comparison.values())}))
