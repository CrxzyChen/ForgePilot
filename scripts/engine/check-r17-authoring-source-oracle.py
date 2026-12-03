"""Exercise independent content checks on retained real GUI review replies."""
import copy
import gzip
import hashlib
import itertools
import json
import sys
import tempfile
from pathlib import Path
from r17_authoring_source_oracle import NAV, SCENE, digest, verify_transition

ROOT = Path(__file__).resolve().parents[2]


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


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
inputs, cases, controls, examples = [], [], [], {}
for cell in matrix['cells']:
    folder = Path(cell['result']).parent
    seed = next(v for v in fixture['presets'] if v['preset'] == cell['preset'])
    texts = {p: (Path(seed['root']) / p).read_bytes().decode('utf8') for p in [SCENE, NAV]}
    assert all(digest(t) == seed['sourceHashes'][p] for p, t in texts.items())
    action_path, transaction_path = folder / 'actions.jsonl', folder / 'transactions.jsonl'
    inputs += [ref(action_path), ref(transaction_path)]
    with action_path.open(encoding='utf8') as stream:
        actions = [json.loads(line) for line in itertools.islice(stream, 168)]
    with transaction_path.open(encoding='utf8') as stream:
        transactions = [json.loads(line) for line in itertools.islice(stream, 24)]
    assert len(transactions) == 24
    for transaction in transactions:
        candidates = [a for a in actions if a['cycle'] == transaction['cycle'] and a['slot'] == transaction['slot'] and a['spec']['kind'] == 'file']
        assert len(candidates) == 1
        records = candidates[0]['ipc']
        start = next(v for v in records if v['kind'] == 'start' and v['channel'] == 'studio:changeset:review-action' and v['args'][0] == 'readFile')
        end = next(v for v in records if v['kind'] == 'end' and v['id'] == start['id'])
        raw = gzip.decompress(Path(end['blob']).read_bytes())
        assert len(raw) == end['bytes'] and hashlib.sha256(raw).hexdigest() == end['sha256']
        delivered = json.loads(raw)['value']
        if cell['preset'] == '2d' and transaction['cycle'] == 0:
            examples[transaction['slot']] = (copy.deepcopy(transaction), copy.deepcopy(texts), copy.deepcopy(delivered))
        texts = verify_transition(transaction, cell['preset'], texts, delivered)
        cases.append({'preset': cell['preset'], 'cycle': transaction['cycle'], 'slot': transaction['slot']})


def reject(name, slot, mutate):
    transaction, texts, delivered = copy.deepcopy(examples[slot])
    mutate(transaction, texts, delivered)
    try:
        verify_transition(transaction, '2d', texts, delivered)
    except AssertionError:
        controls.append(name)
        return
    raise AssertionError('Accepted corrupted evidence: ' + name)


def content_change(transaction, texts, delivered, mutate):
    value = json.loads(delivered['value']['after']['text'])
    mutate(value)
    text = json.dumps(value, ensure_ascii=False, indent=2) + '\n'
    after = delivered['value']['after']
    after.update(text=text, total=len(text.encode('utf-16-le')) // 2, fileHash=digest(text))
    transaction['after'][delivered['path']] = digest(text)
    transaction['proposal']['files'][0]['afterHash'] = digest(text)


reject('extra-source-path', 1, lambda t, x, d: t['after'].update({'unrelated.txt': '0' * 64}))
reject('wrong-operation', 1, lambda t, x, d: t['op']['input']['data']['position'].update(x=99))
reject('wrong-before-content', 1, lambda t, x, d: x.update({SCENE: x[SCENE] + ' '}))
reject('partial-review', 1, lambda t, x, d: d['value']['after'].update(nextOffset=1))
reject('wrong-review-identity', 1, lambda t, x, d: d['value']['after'].update(id='changeset:unrelated'))
reject('unrelated-object-edit-consistent-hash', 1, lambda t, x, d: content_change(t, x, d, lambda v: v['objects'][1].update(name='Unrelated modification')))
reject('dropped-scene-field-consistent-hash', 1, lambda t, x, d: content_change(t, x, d, lambda v: v.pop('name')))
reject('wrong-prefab-roots-consistent-hash', 0, lambda t, x, d: content_change(t, x, d, lambda v: v.update(rootObjectIds=[])))
assert len(cases) == 72 and len(controls) == 8
out = Path(tempfile.mkdtemp(prefix='source-oracle-checked-', dir=verified_path.parent.parent))
report = {'status': 'SCOPED_SOURCE_ORACLE_CHECKED', 'verification': ref(verified_path), 'fixture': ref(fixture_path), 'inputs': inputs, 'sources': [ref(__file__), ref(ROOT / 'scripts/engine/r17_authoring_source_oracle.py')], 'cases': cases, 'rejectedControls': controls, 'qualification': 'NOT_RUN', 'formalAdmission': False, 'scope': 'First retained 24 forward transactions per preset from the completed boundary matrix. Three cycles cover all eight original slots. This verifies the offline checker, not the ongoing full collection.'}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'result': ref(out / 'result.json'), 'cases': len(cases), 'rejectedControls': controls}))
