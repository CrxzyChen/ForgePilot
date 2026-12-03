"""Verify immutable failure baseline and real persisted rejection audit records."""
import hashlib
import json
from pathlib import Path
import tempfile

def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))

def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()

baseline_path = Path('artifacts/engine-functional/R16/authoring-apply-audit-baseline/run-vaYkvO/result.json')
current_path = Path('artifacts/engine-functional/R16/authoring-apply-audit/run-XDOnEP/result.json')
before, current = read(baseline_path), read(current_path)
assert before['status'] == 'FAIL' and current['status'] == 'PASS'
assert not before['changedInputs'] and not current['changedInputs'] and not before['skips'] and not current['skips']
assert [c['id'] for c in before['cases']] == [c['id'] for c in current['cases']]
assert [c['status'] for c in before['cases']] == ['PASS'] + ['FAIL'] * 4
assert all(c['status'] == 'PASS' for c in current['cases'])
assert all('Exactly one persisted validation rejection required' in c['error'] for c in before['cases'][1:])
for path, expected in before['hashes'].items():
    assert sha(baseline_path.parent / before['sourceSnapshots'][path]) == expected, path
for path, expected in (current['hashes'] | current['artifactHashes']).items():
    assert sha(path) == expected, path
observation_path = next(p for p in current['artifactHashes'] if p.endswith('observations.json'))
observations = read(observation_path)
negative = [r for r in observations if 'expectedCode' in r]
assert len(negative) == 4
checked = []
for row in negative:
    root = Path(row['root'])
    stored = read(root/'.aigame/local/changes'/ (row['changeId'].replace(':', '_') + '.json'))
    events = [json.loads(line) for line in (root/'.aigame/audit.jsonl').read_text(encoding='utf8').splitlines()]
    matches = [e for e in events if e['action'] == 'changeset.apply-validation' and e['changeId'] == row['changeId']]
    assert matches == row['events'] and len(matches) == 1
    event = matches[0]
    assert event['status'] == 'rejected' and event['errorCode'] == row['expectedCode']
    assert event['proposalHash'] == stored['proposalHash']
    assert set(event) == {'timestamp', 'action', 'status', 'errorCode', 'changeId', 'proposalHash', 'approvalHash', 'approvalAuthority', 'selectedOperationIds'}
    assert not [e for e in events if e['action'] == 'changeset.apply' and e['status'] == 'ok']
    if row['expectedCode'] == 'CHANGESET_POLICY_EXPIRED':
        assert stored['status'] == 'approved' and stored['approval']['authority']['kind'] == 'project-policy'
    else:
        assert stored['status'] == 'awaitingApproval' and stored['approval'] is None
    checked.append({'changeId':row['changeId'], 'code':event['errorCode'], 'status':stored['status'], 'events':1})
first = current['cases'][0]['details']
seed_root = Path(observation_path).parent/'seed'
# Locate the generated fixture by its manifest rather than assuming a directory name.
seed = next(seed_root.rglob('project.aigame.json')).parent
scene = read(seed/'project.aigame.json')['entry']['scene']
assert (Path(first['mcpRoot'])/scene).read_bytes() == (seed/scene).read_bytes()
assert (Path(first['humanRoot'])/scene).read_bytes() != (seed/scene).read_bytes()
base = Path('artifacts/engine-functional/r16-authoring-apply-audit-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity':'r16-authoring-apply-audit-evidence/1', 'status':'PASS', 'qualification':'NOT_RUN',
          'cases':[{'id':name,'status':'PASS'} for name in ['immutable-before-current-bindings-and-same-five-identities', 'four-real-persisted-rejections-without-success-or-approval-mutation', 'reviewed-inverse-restores-original-scene-bytes']],
          'rejections':checked, 'hashes':{str(p):sha(p) for p in [Path(__file__),baseline_path,current_path]},
          'scope':'Service preflight and real stdio MCP cases only. No native Codex permission UI,renderer,device or full formal acceptance.'}
(out/'result.json').write_text(json.dumps(report, indent=2),encoding='utf8')
print(json.dumps({'result':str(out/'result.json'),'status':'PASS','cases':3}))
