"""Check durable-record semantics against retained real GUI transactions."""
import base64
import copy
import hashlib
import itertools
import json
import sys
import tempfile
from pathlib import Path
from r17_authoring_pair_source_oracle import NAV, SCENE, approval_hash, digest, verify_stored_transition

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def ref(p):
    p = Path(p).resolve()
    with p.open('rb') as stream:
        return {'path': str(p), 'sha256': hashlib.file_digest(stream, 'sha256').hexdigest()}


verified_path = Path(sys.argv[1]).resolve()
verified = read(verified_path)
assert verified['status'] == 'SCOPED_RENDERER_DELIVERY_BOUNDARY_VERIFIED'
assert ref(verified['matrix']['path']) == verified['matrix']
matrix = read(verified['matrix']['path'])
fixture_path = ROOT / 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json'
fixture = read(fixture_path)
cases, controls, inputs, examples = [], [], [], {}
for cell in matrix['cells']:
    folder = Path(cell['result']).parent
    seed = next(p for p in fixture['presets'] if p['preset'] == cell['preset'])
    texts = {p: (Path(seed['root']) / p).read_bytes().decode('utf8') for p in [SCENE, NAV]}
    assert all(digest(t) == seed['sourceHashes'][p] for p, t in texts.items())
    transaction_path = folder / 'transactions.jsonl'
    inputs.append(ref(transaction_path))
    with transaction_path.open(encoding='utf8') as stream:
        transactions = [json.loads(line) for line in itertools.islice(stream, 24)]
    assert len(transactions) == 24
    for t in transactions:
        stored_path = folder / 'project/.aigame/local/changes' / (t['proposal']['id'].replace(':', '_') + '.json')
        stored = read(stored_path)
        receipt_path = folder / 'project/.aigame/local/transaction-receipts' / (stored['transactionId'] + '.json')
        receipt = read(receipt_path)
        inputs.extend([ref(stored_path), ref(receipt_path)])
        if cell['preset'] == '2d' and t['cycle'] == 0:
            examples[t['slot']] = copy.deepcopy((t, texts, stored, receipt))
        texts = verify_stored_transition(t, cell['preset'], texts, stored, receipt)
        cases.append({'preset': cell['preset'], 'cycle': t['cycle'], 'slot': t['slot']})


def reject(name, slot, mutate):
    t, texts, stored, receipt = copy.deepcopy(examples[slot])
    mutate(t, texts, stored, receipt)
    try:
        verify_stored_transition(t, '2d', texts, stored, receipt)
    except AssertionError:
        controls.append(name)
        return
    raise AssertionError('Accepted corrupt durable evidence: ' + name)


def consistent_wrong_content(t, texts, stored, receipt, mutate):
    diff = stored['files'][0]
    value = json.loads(diff['afterText'])
    mutate(value)
    text = json.dumps(value, ensure_ascii=False, indent=2) + '\n'
    diff.update(afterText=text, afterHash=digest(text))
    t['proposal']['files'] = copy.deepcopy(stored['files'])
    t['after'][diff['path']] = digest(text)
    stored['approvedFiles'][0]['content'] = base64.b64encode(text.encode()).decode('ascii')
    receipt['files'][0]['afterHash'] = digest(text)
    stored['approval']['contentHash'] = approval_hash(stored)


reject('wrong-approval-hash', 1, lambda t, x, s, r: s['approval'].update(contentHash=s['proposalHash']))
reject('extra-source-change', 1, lambda t, x, s, r: t['after'].update({'unrelated.txt': '0' * 64}))
reject('wrong-before-state', 1, lambda t, x, s, r: x.update({SCENE: x[SCENE] + ' '}))
reject('foreign-transaction-owner', 1, lambda t, x, s, r: r['identity'].update(ownerId='changeset:other'))
reject('invalid-selection', 1, lambda t, x, s, r: s.update(selectedOperationIds=[]))
reject('unrelated-object-with-consistent-hashes', 1, lambda t, x, s, r: consistent_wrong_content(t, x, s, r, lambda v: v['objects'][1].update(name='Unexpected mutation')))
reject('dropped-scene-field-with-consistent-hashes', 1, lambda t, x, s, r: consistent_wrong_content(t, x, s, r, lambda v: v.pop('name')))
reject('wrong-prefab-roots-with-consistent-hashes', 0, lambda t, x, s, r: consistent_wrong_content(t, x, s, r, lambda v: v.update(rootObjectIds=[])))
assert len(cases) == 72 and len(controls) == 8
out = Path(tempfile.mkdtemp(prefix='pair-source-oracle-checked-', dir=verified_path.parent.parent))
report = {'status': 'SCOPED_DURABLE_SOURCE_ORACLE_VERIFIED', 'verification': ref(verified_path), 'fixture': ref(fixture_path), 'sources': [ref(__file__), ref(ROOT / 'scripts/engine/r17_authoring_pair_source_oracle.py')], 'inputs': inputs, 'cases': cases, 'rejectedControls': controls, 'scope': 'Complete ordinary persisted source bytes and transaction/approval identity for72retained real transitions. Full scene/nav/prefab meaning is checked independently, including consistent-hash wrong-content controls. No claim that persisted records were captured file-review replies. Pair runtime remains NOT_RUN.', 'qualification': 'NOT_RUN', 'formalAdmission': False}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'result': ref(out / 'result.json'), 'cases': len(cases), 'rejectedControls': controls}))
