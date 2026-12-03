"""Remove accidental numerical gating from evidence/delivery-only case scopes."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


policy_path = ROOT / 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'
contract_path = ROOT / 'docs/design/R18-COMBINED-CONTRACT-v1.json'
plan_path = ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json'
roadmap_path = ROOT / 'lib/roadmap.ts'
protected = {str(p): sha(p) for p in [policy_path, contract_path, plan_path, roadmap_path]}
policy, contract = read(policy_path), read(contract_path)
remaining = {
    'P92-02-C3': ('evidence', 'Audit the original case/assertion identities, raw evidence, failures/skips, exclusions and source/binary/tool/project applicability. Reuse verified unchanged records; refresh only affected assertions. Evidence audit can execute before positive numerical qualification. It must preserve failed/unmeasured qualification explicitly; formal round admission remains separate.'),
    'P92-02-C4': ('delivery', 'Reconcile internal/compiler/guest/Studio/Player delivery scopes, current evidence applicability, limitations and owner-confirmation status. Keep roadmap unchanged until its full formal requirements pass. Delivery reporting can execute before positive numerical qualification; it does not authorize installation/publication or establish owner confirmation.'),
}
for identity, (dimension, _) in remaining.items():
    mapping = next(c for c in policy['caseMapping'] if c['id'] == identity)
    original = next(c for c in contract['originalCases'] if c['id'] == identity)
    assert mapping['dimensions'] == [dimension] and mapping['originalExpected'] == original['expected']

base = ROOT / 'artifacts/engine-functional/r18-closeout-prerequisites'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='review-', dir=base))
status_path = ROOT / 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json'
queue_path = ROOT / 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json'
changes = []
for path in [status_path, queue_path]:
    original_bytes = path.read_bytes()
    (out / path.name).write_bytes(original_bytes)
    data = read(path)
    if path == status_path:
        for case in data['originalCases']:
            if case['id'] in remaining:
                assert case['status'] == case['currentExecution']['status'] == 'NOT_RUN'
                assert case['currentExecution']['evidence'] == []
                case['currentExecution']['remaining'] = remaining[case['id']][1]
                case['currentExecution']['caseDimensions'] = [remaining[case['id']][0]]
    else:
        data['closeoutCaseScopeCorrection'] = {
            'identity': 'r18-closeout-prerequisites/1',
            'policy': {'path': str(policy_path), 'sha256': sha(policy_path)},
            'cases': {identity: {'dimension': dimension, 'nextAction': action, 'status': 'NOT_RUN'}
                      for identity, (dimension, action) in remaining.items()},
            'reason': 'The prior blanket remaining text incorrectly made evidence/delivery case execution wait for numerical qualification. Original dimensions allow these audits now; whole-round admission and owner confirmation remain separate.',
            'formalAdmission': False,
        }
    assert data['qualification'] == 'NOT_RUN' and data['formalAdmission'] is False
    write(path, data)
    changes.append({'path': str(path), 'beforeSha256': sha(out / path.name), 'afterSha256': sha(path)})

updated = read(status_path)
before = read(out / status_path.name)
assert updated['formalProgress'] == before['formalProgress']
assert [(c['id'], c['status'], c['currentExecution']['status']) for c in updated['originalCases']] == [
    (c['id'], c['status'], c['currentExecution']['status']) for c in before['originalCases']]
for path, digest in protected.items():
    assert sha(path) == digest, path
record = {'identity': 'r18-closeout-prerequisites-review/1', 'status': 'CORRECTED_SCOPE_NOT_CASE_ACCEPTANCE',
          'protected': protected, 'changes': changes, 'cases': list(remaining),
          'source': {'path': str(Path(__file__).resolve()), 'sha256': sha(__file__)},
          'formalProgress': '33/48', 'caseStatusesUnchanged': True, 'qualification': 'NOT_RUN', 'formalAdmission': False}
write(out / 'record.json', record)
print(json.dumps({'review': str(out / 'record.json'), 'status': record['status']}))
