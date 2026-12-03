"""Prepare the original delivery-only case; never promote formal acceptance."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r18-final-delivery'
BASE.mkdir(exist_ok=True)


def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def ref(p):
    p = (ROOT / p).resolve()
    return {'path': str(p), 'sha256': sha(p)}


def write(p, data):
    Path(p).write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


out = Path(tempfile.mkdtemp(prefix='baseline-' if '--baseline' in sys.argv else 'prepared-', dir=BASE))
paths = ['docs/testing/R18-CURRENT-DELIVERY-MATRIX.json', 'docs/testing/R18-DEVELOPER-DELIVERY-GUIDE.json',
         'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json', 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json']
snapshots = {}
for name in paths:
    target = out / Path(name).name
    target.write_bytes((ROOT / name).read_bytes())
    snapshots[name] = ref(target)
matrix, guide, status, queue = [read(ROOT / p) for p in paths]
if '--baseline' in sys.argv:
    assert 'deliveryCloseout' not in matrix
    write(out / 'result.json', {'identity': 'r18-final-delivery-baseline/1', 'status': 'INCOMPLETE_DELIVERY_REPORT',
        'case': 'P92-02-C4', 'missing': ['Explicit final owner confirmation/release status',
        'Per-layer current source applicability', 'Current complete original-case disposition and formal board reconciliation'],
        'sources': snapshots, 'contract': ref('docs/testing/R18-FINAL-DELIVERY-v1.json'),
        'qualification': 'NOT_RUN', 'formalAdmission': False})
    print(json.dumps({'baseline': str(out / 'result.json')}))
    sys.exit(0)

review_ref = queue['currentDeliveryMatrix']
assert sha(review_ref['path']) == review_ref['sha256']
review = read(review_ref['path'])
assert sha(review['assembly']['path']) == review['assembly']['sha256']
assembly = read(review['assembly']['path'])
assert sha(review['matrix']['path']) == review['matrix']['sha256']
assert matrix == read(review['matrix']['path']), 'UNREVIEWED_MATRIX_EDIT'
comparison = []
for name, digest in assembly['bindings'].items():
    p = Path(name)
    try:
        relative = p.relative_to(ROOT)
    except ValueError:
        continue
    if relative.parts[0] not in {'studio', 'crates', 'sdk', 'lib', 'mcp', 'schemas'}:
        continue
    actual = sha(p) if p.is_file() else None
    comparison.append({'path': str(p), 'recordedSha256': digest, 'currentSha256': actual,
                       'status': 'UNCHANGED' if actual == digest else 'CHANGED' if actual else 'MISSING'})
assert comparison
plan_ref = ref('docs/design/ENGINE-FUNCTIONAL-PLAN.json')
plan = read(plan_ref['path'])
board = {r['code']: {'accepted': sum(t['status'] == 'PASSED' for t in r['tasks']),
                    'total': len(r['tasks']), 'dependsOn': r['dependsOn']} for r in plan['rounds']}
assert sum(r['accepted'] for r in board.values()) == 33
audit = queue['currentR18EvidenceAcceptanceAudit']
assert sha(audit['path']) == audit['sha256']
matrix['identity'] = 'r18-current-delivery-matrix/2'
matrix['status'] = 'RECORDED_EXECUTED_SCOPES_CURRENT_APPLICABILITY_EXPLICIT'
for feature in matrix['features']:
    for layer in ['internal', 'compiler', 'guest', 'Studio', 'Player']:
        owner = feature['owners'][layer]
        p = Path(owner['path'])
        actual = sha(p) if p.is_file() else None
        feature[layer]['currentApplicability'] = {
            'status': 'RECORDED_EXECUTION_SCOPE_NOT_READMITTED',
            'ownerCurrentSha256': actual,
            'ownerMatchesRecordedLocation': actual == owner['sha256'],
            'reason': 'Owner location identity alone does not readmit the execution graph. Preserve the original recorded build/source scope and all changes in deliveryCloseout.sourceComparison.'}
matrix['deliveryCloseout'] = {
    'identity': 'r18-final-delivery/1', 'case': 'P92-02-C4', 'dimensions': ['delivery'],
    'contract': ref('docs/testing/R18-FINAL-DELIVERY-v1.json'), 'previousMatrixReview': review_ref,
    'previousMatrix': review['matrix'], 'sourceComparisonBasis': review['assembly'],
    'sourceComparison': comparison, 'evidenceAudit': audit,
    'subsequentScopedEvidence': {key: queue[key] for key in ['currentStudioCollectorCost', 'currentRendererControllerOwnership', 'currentPoseDecoderOwnership']},
    'originalCases': [{'id': c['id'], 'formalStatus': c['status'], 'scopedStatus': c['currentExecution']['status'],
                       'remaining': c['currentExecution'].get('remaining')} for c in status['originalCases']],
    'scopeCountBeforeThisCase': status['currentOriginalCriteriaSummary']['executedOriginalCriteria'],
    'formalBoard': {'plan': plan_ref, 'roadmap': ref('lib/roadmap.ts'), 'rounds': board, 'accepted': 33, 'total': 48},
    'externalConditions': copy.deepcopy(queue['externalConditions']),
    'ownerConfirmation': {'status': 'NOT_CONFIRMED', 'releaseAuthorized': False,
                          'scope': 'This case verifies delivery reporting only. Full product acceptance and owner confirmation are separate.'},
    'remainingAcceptance': copy.deepcopy(queue['deliveryClosure']['remainingAcceptance']),
    'qualification': 'NOT_RUN', 'formalAdmission': False}
matrix_path = out / 'matrix.json'
write(matrix_path, matrix)
guide['identity'] = 'r18-developer-delivery-guide/2'
guide['capabilityMatrix'] = ref(matrix_path)
guide['deliveryCloseout'] = {'case': 'P92-02-C4', 'ownerConfirmation': matrix['deliveryCloseout']['ownerConfirmation'],
    'formalBoard': matrix['deliveryCloseout']['formalBoard'], 'externalConditions': matrix['deliveryCloseout']['externalConditions'],
    'sourceApplicability': 'All matrix execution statements retain their recorded source/build scope. Current source differences are explicit; no full source readmission or performance qualification follows.'}
guide_path = out / 'guide.json'
write(guide_path, guide)
write(out / 'prepared.json', {'identity': 'r18-final-delivery-prepared/1', 'status': 'PREPARED_NOT_ACCEPTED',
    'matrix': ref(matrix_path), 'guide': ref(guide_path), 'snapshots': snapshots, 'producer': ref(__file__),
    'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'prepared': str(out / 'prepared.json'), 'comparedProductInputs': len(comparison),
                  'changedProductInputs': sum(c['status'] != 'UNCHANGED' for c in comparison)}))
