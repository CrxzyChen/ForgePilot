import copy
import hashlib
import json
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads((ROOT / p).read_text(encoding='utf-8-sig'))
bindings = {}


def bind(p, expected=None):
    p = (ROOT / p).resolve()
    with p.open('rb') as stream:
        value = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or value == expected, str(p)
    bindings[str(p)] = value
    return value


gate_path = sys.argv[1]
gate = read(gate_path)
bind(gate_path)
assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
assert len(gate['cases']) == 9 and all(c['status'] == 'PASS' for c in gate['cases'])
with ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(lambda item: bind(*item), {**gate['hashes'], **gate['artifactHashes']}.items()))
raw_path = next(p for p in gate['artifactHashes'] if p.endswith('observations.json'))
rows = read(raw_path)
profile_path = 'docs/testing/R17-DIAGNOSTIC-BUDGET-ENTRIES-v1.json'
profile = read(profile_path)
assert {(r['preset'], r['entry']) for r in rows} == {(p, e) for p in profile['presets'] for e in profile['entries']}


def validate(row):
    assert row['status'] == 'PASS' and row['sourceUnchanged'] is True
    requests = row['requests']
    assert len(requests) == (4 if row['entry'] == 'human-service' else 6)
    assert requests[0]['args'] == {} and requests[1]['args'] == {'path': profile['largePath']}
    for request in requests[:2]:
        error = request['error']
        assert error['code'] == 'WORKSPACE_DIAGNOSTIC_BUDGET_EXCEEDED'
        assert error['details'] == dict(path=profile['largePath'], maxReturnedDiagnosticBytes=1048576)
    fresh = requests[2]['value']
    assert len(fresh) == 2000 and requests[-1]['value'] == fresh
    for diagnostic in fresh:
        assert diagnostic['path'] == profile['smallPath']
        assert diagnostic['line'] >= 1 and diagnostic['column'] >= 1
    if row['entry'] != 'human-service':
        for request in requests[3:5]:
            assert request['error']['code'] == 'ENGINE_MCP_ARGUMENT_INVALID'
        assert [request['args']['path'] for request in requests[3:5]] == [123, '']


wire_count = 0
for row in rows:
    validate(row)
    for p, expected in row['expectedHashes'].items():
        bind(Path(row['root']) / p, expected)
    if row['entry'] == 'human-service':
        continue
    wire_path = Path(row['root']) / 'wire.jsonl'
    replies = [json.loads(line) for line in wire_path.read_text(encoding='utf-8').splitlines()]
    assert len(replies) == len(row['requests']) == 6
    for index, (reply, request) in enumerate(zip(replies, row['requests']), 1):
        assert reply['id'] == index and 'error' not in reply
        value = reply['result']
        assert bool(value.get('isError', False)) == ('error' in request)
        assert value['structuredContent'] == request.get('value', request.get('error'))
    launch = read(str(wire_path) + '-launch.json')
    assert launch['mode'] == row['entry']
    if row['entry'] == 'packaged-mcp':
        assert Path(launch['launch']['command']).name == 'aigame-mcp.exe'
        assert Path(launch['launch']['env']['AIGAME_STUDIO_NODE_RUNTIME']).name == 'electron.exe'
    wire_count += len(replies)
assert wire_count == 36
controls = []
for name, mutate in [
    ('lost-overflow-path', lambda x: x['requests'][0]['error']['details'].update(path='')),
    ('invented-budget', lambda x: x['requests'][1]['error']['details'].update(maxReturnedDiagnosticBytes=2097152)),
    ('poisoned-recovery', lambda x: x['requests'][-1].update(value=[])),
    ('hidden-source-write', lambda x: x.update(sourceUnchanged=False)),
]:
    corrupted = copy.deepcopy(rows[0])
    mutate(corrupted)
    try:
        validate(corrupted)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
bind(__file__)
out = Path(tempfile.mkdtemp(prefix='record-', dir=ROOT / 'artifacts/engine-functional/r17-diagnostic-budget-entries'))
result = dict(identity='r17-diagnostic-budget-entries-record/1', status='SCOPED_BUDGET_ENTRY_COVERAGE_VERIFIED',
    profile=profile_path, gate=gate_path, raw=raw_path, cases=9, structuredBudgetRejects=18,
    invalidMcpArguments=12, completeMcpReplies=36, successfulQueries=18, rowsPerQuery=2000,
    productModified=False, bindings=bindings, corruptionControls=controls,
    scope=profile['scope'], qualification='NOT_RUN', formalAdmission=False,
    limitations=['Selected diagnostic return budget only; no full parser matrix, GUI interaction, per-system/resource cost attribution or performance/memory qualification.',
                 'Requests use explicit bounded observer deadlines. Full retained wire and unchanged source prove this scope, not all process-allocation retirement.'])
path = out / 'record.json'
path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(path=str(path), sha256=hashlib.sha256(path.read_bytes()).hexdigest(), bindings=len(bindings), controls=len(controls), cases=9, completeMcpReplies=36)))
