"""Exercise the frozen verifier's actual incremental-retention assertions on real pilot replies.

Run against an independently audited, normally closed pilot. Mutations exist only in memory;
the original evidence and verifier remain unchanged. These are scoped oracle
controls, not another GUI collection or a replacement for full verification.
"""
import ast
import copy
import gzip
import hashlib
import json
import sys
import tempfile
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def ref(p):
    p = Path(p).resolve()
    with p.open('rb') as stream:
        return {'path': str(p), 'sha256': hashlib.file_digest(stream, 'sha256').hexdigest()}


verified_path, pilot_audit_path = [Path(p).resolve() for p in sys.argv[1:3]]
pilot_audit = read(pilot_audit_path)
assert pilot_audit['status'] == 'SCOPED_CAPTURE_PAIR_PILOT_VERIFIED_FULL_PAIR_NOT_RUN'
assert pilot_audit['verification'] == ref(verified_path)
driver_exit_path = Path(pilot_audit['driverExit']['path'])
assert ref(driver_exit_path) == pilot_audit['driverExit']
driver = read(driver_exit_path)
assert driver['exitCode'] == 0 and driver['signal'] is None
assert driver['command'][2] == 'pilot'
assert Path(driver['command'][1]).resolve() == ROOT / 'scripts/engine/measure-r17-workbench-capture-cost-pair-v3.mjs'
verified = read(verified_path)
assert verified['status'] == 'SCOPED_CAPTURE_PAIR_PILOT_VERIFIED'
assert ref(verified['matrix']['path']) == verified['matrix']
assert pilot_audit['profile'] == verified['profile']
assert pilot_audit['coverage'] == verified['coverage']
driver_stdout_path = driver_exit_path.with_name(driver_exit_path.name.replace('-exit.json', '-stdout.txt'))
driver_record_path = driver_exit_path.with_name(driver_exit_path.name.replace('-exit.json', '-driver.json'))
driver_record = read(driver_record_path)
assert all(driver[k] == value for k, value in driver_record.items())
driver_output = [json.loads(line) for line in driver_stdout_path.read_text(encoding='utf8').splitlines()]
assert Path(driver_output[-1]['matrix']).resolve() == Path(verified['matrix']['path']).resolve()
assert driver_output[-1]['status'] == 'COLLECTED_CAPTURE_PAIR_PILOT_REQUIRES_REVIEW'
verifier_path = ROOT / 'scripts/engine/verify-r17-workbench-capture-cost-pair-v3.py'
assert verified['verifier'] == ref(verifier_path)
source = verifier_path.read_text(encoding='utf8')
tree = ast.parse(source, filename=str(verifier_path))
blocks = [node for node in ast.walk(tree) if isinstance(node, ast.If)
          and isinstance(node.test, ast.Name) and node.test.id == 'is_full'
          and node.body and isinstance(node.body[0], ast.Assign)
          and isinstance(node.body[0].targets[0], ast.Name)
          and node.body[0].targets[0].id == 'first_proposal']
assert len(blocks) == 1
block = blocks[0]
gate = compile(ast.Module(body=block.body, type_ignores=[]), str(verifier_path), 'exec')
reports = []
inputs = [ref(verified_path), ref(verifier_path), ref(driver_exit_path), ref(pilot_audit_path),
          ref(driver_stdout_path), ref(driver_record_path), verified['matrix'], ref(__file__)]


def load_cell(cell):
    assert ref(cell['result']['path']) == cell['result']
    folder = Path(cell['result']['path']).parent
    journal = [json.loads(line) for line in (folder / 'ipc.jsonl').read_text(encoding='utf8').splitlines()]
    starts = {v['id']: v for v in journal if v['kind'] == 'start'}
    ends = {v['id']: v for v in journal if v['kind'] == 'end'}
    payloads = {}
    for i, end in ends.items():
        raw = gzip.decompress(Path(end['blob']).read_bytes())
        assert len(raw) == end['bytes'] and hashlib.sha256(raw).hexdigest() == end['sha256']
        payloads[i] = json.loads(raw)
        inputs.append(ref(end['blob']))
    stored_paths = list((folder / 'project/.aigame/local/changes').glob('*.json'))
    stored = [read(p) for p in stored_paths]
    inputs.extend(ref(p) for p in stored_paths)
    assert len(stored) == 24
    inputs.extend([cell['result'], ref(folder / 'ipc.jsonl')])
    return {'Path': Path, 'folder': folder, 'starts': starts, 'ends': ends, 'stored': stored,
            'expected_forward': 24, 'payloads': payloads}


def run_case(name, original, mutation=None):
    scope = copy.deepcopy({k: v for k, v in original.items() if k != 'Path'})
    scope['Path'] = Path
    if mutation:
        mutation(scope)
    scope['payload'] = lambda i: scope['payloads'][i]
    rejected = False
    location = None
    try:
        exec(gate, scope)
    except AssertionError as error:
        rejected = True
        frames = [f for f in traceback.extract_tb(error.__traceback__) if Path(f.filename) == verifier_path]
        assert frames
        location = {'line': frames[-1].lineno, 'assertion': frames[-1].line}
    assert rejected == bool(mutation), (name, 'Unexpected verifier outcome')
    reports.append({'case': name, 'expected': 'REJECT' if mutation else 'ACCEPT',
                    'actual': 'REJECT' if rejected else 'ACCEPT', 'assertion': location, 'passed': True})


full = [cell for cell in verified['cells'] if cell['captureMode'] == 'full']
assert [cell['preset'] for cell in full] == ['2d', '3d', 'mixed']
cells = [load_cell(cell) for cell in full]
for cell, data in zip(full, cells, strict=True):
    run_case('actual-' + cell['preset'] + '-retained24', data)
original = cells[-1]


def selected(scope):
    return [v for v in scope['starts'].values() if v['channel'] == 'studio:changeset:read-selected']


def wrong_root(scope):
    call = selected(scope)[0]
    call['args'][0]['projectRoot'] += '/different-project'


def duplicate_reply(scope):
    call = selected(scope)[0]
    values = scope['payloads'][call['id']]['value']
    values.append(copy.deepcopy(values[0]))


def missing_history(scope):
    missing = scope['stored'][-1]['id']
    for call in list(selected(scope)):
        request = call['args'][0]
        request['ids'] = [id for id in request['ids'] if id != missing]
        scope['payloads'][call['id']]['value'] = [v for v in scope['payloads'][call['id']]['value'] if v['id'] != missing]
        if not request['ids']:
            del scope['starts'][call['id']]
            del scope['ends'][call['id']]


def change_every_reply_for_one_id(scope, change):
    target = scope['stored'][-1]['id']
    count = 0
    for call in selected(scope):
        for value in scope['payloads'][call['id']]['value']:
            if value['id'] == target:
                change(value)
                count += 1
    assert count > 0


def incomplete_status(scope):
    change_every_reply_for_one_id(scope, lambda value: value['change'].update(status='approved'))


def mismatched_hash(scope):
    change_every_reply_for_one_id(scope, lambda value: value['change'].update(proposalHash='0' * 64))


def mismatched_files(scope):
    change_every_reply_for_one_id(scope, lambda value: value['change']['files'][0].update(path='different.json'))


def missing_record(scope):
    change_every_reply_for_one_id(scope, lambda value: value.update(change=None))


def late_full_read(scope):
    first = min(v['startedMs'] for v in scope['starts'].values() if v['channel'] == 'studio:changeset:propose')
    call = next(v for v in scope['starts'].values() if v['channel'] == 'studio:changeset:list')
    scope['ends'][call['id']]['endedMs'] = first + 1


for name, mutation in [('wrong-project-root', wrong_root), ('duplicate-selected-reply', duplicate_reply),
                       ('missing-retained-proposal', missing_history), ('final-state-not-applied', incomplete_status),
                       ('proposal-hash-mismatch', mismatched_hash), ('retained-file-mismatch', mismatched_files),
                       ('null-selected-record', missing_record), ('full-read-after-first-proposal', late_full_read)]:
    run_case(name, original, mutation)
assert all(ref(r['path']) == r for r in inputs)
base = ROOT / 'artifacts/engine-functional/r17-workbench-capture-cost-pair-v3'
out = Path(tempfile.mkdtemp(prefix='refresh-oracle-controls-', dir=base))
result = {'identity': 'r17-capture-pair-refresh-oracle-controls/2', 'status': 'SCOPED_REFRESH_ORACLE_CONTROLS_VERIFIED',
          'pilotAudit': ref(pilot_audit_path), 'pilotVerification': ref(verified_path),
          'fullCollectionRequiredForTheseControls': False,
          'verifier': ref(verifier_path), 'gateLines': [block.lineno, block.end_lineno], 'inputs': inputs,
          'positiveCases': 3, 'negativeCases': 8, 'checks': reports, 'originalEvidenceUnchanged': True,
          'limits': 'Executes the exact frozen incremental-retention assertion block on actual pilot payloads plus in-memory corruptions. Does not rerun the entire verifier, GUI, timing or source oracle for each mutation. Full collection requires its own complete independent verification.',
          'qualification': 'NOT_RUN', 'formalAdmission': False}
(out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps({'result': ref(out / 'result.json'), 'positiveCases': 3, 'negativeCases': 8}))
