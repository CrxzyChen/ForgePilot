"""Exercise actual verifier transaction code on retained real GUI records.

The common branch is a controlled checker fixture with the IPC view removed,
not an execution of an uninstrumented app or a new runtime pair pilot.
"""
import ast
import copy
import gzip
import hashlib
import itertools
import json
import sys
import tempfile
from pathlib import Path
from r17_authoring_source_oracle import NAV, SCENE, digest, verify_transition
from r17_authoring_pair_source_oracle import verify_stored_transition

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def ref(p):
    p = Path(p).resolve()
    with p.open('rb') as stream:
        return {'path': str(p), 'sha256': hashlib.file_digest(stream, 'sha256').hexdigest()}


verifier = ROOT / 'scripts/engine/verify-r17-workbench-capture-cost-pair-v2.py'
tree = ast.parse(verifier.read_text(encoding='utf8'))
cell_loop = next(n for n in tree.body if isinstance(n, ast.For) and ast.unparse(n.target) == 'cell')
transaction_loop = next(n for n in cell_loop.body if isinstance(n, ast.For) and ast.unparse(n.target) == '(phase, batch, cycle_count)')
call_helper = next(n for n in cell_loop.body if isinstance(n, ast.FunctionDef) and n.name == 'call')
code = compile(ast.Module(body=[call_helper, transaction_loop], type_ignores=[]), str(verifier), 'exec')
verified_path = Path(sys.argv[1]).resolve()
verified = read(verified_path)
assert verified['status'] == 'SCOPED_RENDERER_DELIVERY_BOUNDARY_VERIFIED'
assert ref(verified['matrix']['path']) == verified['matrix']
matrix = read(verified['matrix']['path'])
fixture_path = ROOT / 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json'
fixture = read(fixture_path)
inputs, cases, controls = [], [], []
for cell in matrix['cells']:
    folder = Path(cell['result']).parent
    records = {}
    for key, count in [('transactions', 24), ('undos', 24), ('actions', 168)]:
        p = folder / (key + '.jsonl')
        inputs.append(ref(p))
        with p.open(encoding='utf8') as stream:
            rows = [json.loads(line) for line in itertools.islice(stream, count)]
        assert len(rows) == count and all(r['batch'] == 0 for r in rows)
        # Old boundary evidence predates phase/ordinal labels. These labels are
        # explicit checker inputs; retained records remain byte-for-byte intact.
        for row in rows:
            row.update(phase='checker-fixture', ordinal=row['cycle'])
        records[key] = rows
    for t in records['transactions']:
        stored_path = folder / 'project/.aigame/local/changes' / (t['proposal']['id'].replace(':', '_') + '.json')
        stored = read(stored_path)
        receipt_path = folder / 'project/.aigame/local/transaction-receipts' / (stored['transactionId'] + '.json')
        t.update(storedProposal=ref(stored_path), transactionReceipt=ref(receipt_path))
        inputs.extend([ref(stored_path), ref(receipt_path)])
    ends = {v['id']: v for a in records['actions'] for v in a['ipc'] if v['kind'] == 'end'}
    replies = {}
    for i, end in ends.items():
        raw = gzip.decompress(Path(end['blob']).read_bytes())
        assert len(raw) == end['bytes'] and hashlib.sha256(raw).hexdigest() == end['sha256']
        replies[i] = json.loads(raw)
        inputs.append(ref(end['blob']))
    seed = next(p for p in fixture['presets'] if p['preset'] == cell['preset'])
    texts = {p: (Path(seed['root']) / p).read_bytes().decode('utf8') for p in [SCENE, NAV]}
    assert all(digest(t) == seed['sourceHashes'][p] for p, t in texts.items())

    def execute(full, mutate=None):
        r = copy.deepcopy(records)
        r.update(initial=seed['sourceHashes'], preset=cell['preset'])
        if not full:
            for action in r['actions']:
                action['ipc'] = []
        if mutate:
            mutate(r)
        ns = {'Path': Path, 'json': json, 'hashlib': hashlib, 'read': read, 'ref': ref, 'verify_transition': verify_transition, 'verify_stored_transition': verify_stored_transition,
              'r': r, 'actions': r['actions'], 'folder': folder, 'seed_texts': texts, 'inputs': next(p for p in fixture['inputs'] if p['preset'] == cell['preset'])['cycles'],
              'batches': [('checker-fixture', 0, 3)], 'is_full': full, 'payload': lambda i: copy.deepcopy(replies[i])}
        exec(code, ns)

    for full in [False, True]:
        execute(full)
        cases.append({'preset': cell['preset'], 'branch': 'full' if full else 'common', 'transitions': 24, 'undos': 24})
        mutations = [
            ('wrong-operation', lambda r: r['transactions'][1]['op']['input'].update(objectId='fixture:other')),
            ('wrong-undo-state', lambda r: r['undos'][0]['restored'].update({'unexpected.txt': '0' * 64})),
            ('missing-human-apply-event', lambda r: r['transactions'][0].update(events=[e for e in r['transactions'][0]['events'] if e['action'] != 'changeset.apply'])),
            ('wrong-durable-reference', lambda r: r['transactions'][0]['storedProposal'].update(sha256='0' * 64)),
        ]
        if full:
            mutations.append(('missing-review-ipc', lambda r: r['actions'][3].update(ipc=[])))
        for name, mutate in mutations:
            try:
                execute(full, mutate)
            except AssertionError:
                controls.append({'preset': cell['preset'], 'branch': 'full' if full else 'common', 'control': name})
            else:
                raise AssertionError('Corrupt record accepted: ' + name)
assert len(cases) == 6 and len(controls) == 27
out = Path(tempfile.mkdtemp(prefix='pair-verifier-checked-', dir=verified_path.parent.parent))
report = {'status': 'SCOPED_PAIR_VERIFIER_TRANSACTION_BRANCHES_CHECKED', 'verifier': ref(verifier), 'checker': ref(__file__), 'oracles': [ref(ROOT / 'scripts/engine' / p) for p in ['r17_authoring_source_oracle.py', 'r17_authoring_pair_source_oracle.py']], 'evidence': ref(verified_path), 'fixture': ref(fixture_path), 'inputs': inputs, 'cases': cases, 'rejectedControls': controls, 'scope': 'Exact parsed verifier transaction-loop code on72retained real transitions in both branches. Checker-only phase labels and ordinary stored references added; common branch removes IPC from the in-memory checker fixture. No new app execution, timing distribution, common-mode runtime coverage or full-verifier PASS.', 'runtimePairPilot': 'NOT_RUN', 'qualification': 'NOT_RUN', 'formalAdmission': False}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'result': ref(out / 'result.json'), 'cases': len(cases), 'rejectedControls': len(controls)}))
