import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
bindings = {}
def bind(path, expected=None):
    path = (ROOT/Path(path)).resolve()
    value = hashlib.sha256(path.read_bytes()).hexdigest()
    assert expected is None or value == expected, str(path)
    assert str(path) not in bindings or bindings[str(path)] == value
    bindings[str(path)] = value
    return value

run = ROOT/'artifacts/engine-functional/r17-diagnostic-refresh/run-58emhrc4'
processes = read(run/'result.json')
assert processes['status']=='PASS' and len(processes['rows'])==3
bind(run/'result.json'); bind(run/'preactor.json'); bind(run/'processes.json')
for p,h in processes['bindings'].items():
    bind(p,h)
for row in processes['rows']:
    assert row['exitCode']==0
    bind(row['stdout']); bind(row['stderr'])

specs = [
    ('return','P88-02-diagnostic-return','run-qtKbDr','run-1zMxv6'),
    ('parser','P88-02-diagnostic-parser-parity','run-pi1iVJ','run-Q2ggsr'),
    ('mcp','P88-02-diagnostic-mcp-errors','run-wV1lBq','run-sH3zbX'),
    ('replay','P88-02-native-source-replay','run-DmwCQh',None),
]
gates = {}
def gate_valid(g):
    assert g['status']=='PASS' and g['failures']==[] and g['skips']==[] and g['changedInputs']==[]
    assert all(c['status']=='PASS' for c in g['cases'])

for key, task, current, prior in specs:
    path = ROOT/'artifacts/engine-functional/R17'/task/current/'result.json'
    g = read(path); gate_valid(g); bind(path)
    for p,h in {**g['hashes'], **g['artifactHashes']}.items():
        bind(p,h)
    if prior:
        old_path = path.parent.parent/prior/'result.json'
        old = read(old_path); bind(old_path)
        assert [c['id'] for c in g['cases']]==[c['id'] for c in old['cases']]
        actor = processes['rows'][len(gates)]['actor']
        recorded = {str((ROOT/p).resolve()):h for p,h in old['hashes'].items()}
        bind(actor, recorded[str((ROOT/actor).resolve())])
    gates[key] = dict(path=str(path), gate=g)

def validate_return(g):
    gate_valid(g)
    assert len(g['cases'])==2
    for i,c in enumerate(g['cases']):
        assert c['details']['sourceWrites']==0
        outcomes=c['details']['outcomes']
        assert [r['entry'] for r in outcomes]==['language-service','studio-command']
        for row in outcomes:
            assert row['status']=='REJECTED' and row['code']=='WORKSPACE_DIAGNOSTIC_BUDGET_EXCEEDED'
            assert row['details']==dict(path=f'scripts/diagnostic-budget-{2 if i==0 else 0}.ts',maxReturnedDiagnosticBytes=1048576)

def validate_mcp(g):
    gate_valid(g)
    assert len(g['cases'])==2
    first,second=[c['details'] for c in g['cases']]
    assert first==dict(actualMcpProcess=True,structuredOverBudgetErrors=2,exactErrorPath='scripts/diagnostic-large.ts',maxReturnedDiagnosticBytes=1048576,freshIdenticalRows=2000,sourceWrites=0)
    assert second==dict(actualMcpProcess=True,invalidRequestsRejected=2,freshSelectedRows=2000,sourceWrites=0)

validate_return(gates['return']['gate']); validate_mcp(gates['mcp']['gate'])
parser = gates['parser']['gate']
assert parser['cases'][0]['details']==dict(actualFrozenBeforeParser=True,selectionsCompared=12,rowsCompared=16,languageAndStudioCommandEqual=True,callerMutationIsolated=True,sourceWrites=0)
parser_rows=read(next(p for p in parser['artifactHashes'] if p.endswith('frozen-parser-stdout.txt')))
assert len(parser_rows)==12 and sum(len(p['rows']) for p in parser_rows)==16
for selection in parser_rows:
    for row in selection['rows']:
        assert row['path'] and row['code'] and row['message'] and row['source']
        assert row['line']>=1 and row['column']>=1

replay = gates['replay']['gate']
raw=read(next(p for p in replay['artifactHashes'] if p.endswith('observations.json')))
negative=[r for r in raw if 'failed' in r]
assert {r['preset'] for r in negative}=={'2d','3d','mixed'}
def validate_failure(row):
    report=row['failed']
    assert report['status']=='failed' and report['passed'] is False and report['tick']==5
    assert len(report['diagnostics'])==1
    diag=report['diagnostics'][0]
    assert diag['systemId']=='system:neutral' and diag['file']=='scripts/neutral.ts'
    assert 'NEUTRAL_REPLAY_SCRIPT_FAILURE' in diag['message']
for row in negative:
    validate_failure(row)
    mismatch=row['mismatch']
    assert mismatch['passed'] is False and mismatch['status']=='failed'
    assert len([d for d in mismatch['diagnostics'] if d['code']=='NATIVE_REPLAY_HASH_MISMATCH'])==24
for row in [r for r in raw if 'first' in r]:
    assert row['first']['passed'] is False and row['first']['comparison']=='NOT_RUN'

controls=[]
for name,source,validate,mutate in [
    ('lost-path',gates['return']['gate'],validate_return,lambda x:x['cases'][0]['details']['outcomes'][0]['details'].update(path='')),
    ('silent-truncation',gates['return']['gate'],validate_return,lambda x:x['cases'][0]['details']['outcomes'][0].update(status='ACCEPTED')),
    ('hidden-skip',gates['mcp']['gate'],validate_mcp,lambda x:x['skips'].append('unmeasured')),
    ('poisoned-next-query',gates['mcp']['gate'],validate_mcp,lambda x:x['cases'][0]['details'].update(freshIdenticalRows=0)),
    ('wrong-system',negative[0],validate_failure,lambda x:x['failed']['diagnostics'][0].update(systemId='other')),
    ('wrong-tick',negative[0],validate_failure,lambda x:x['failed'].update(tick=6)),
]:
    changed=copy.deepcopy(source); mutate(changed)
    try:
        validate(changed)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError('Accepted invalid evidence: '+name)

bind(__file__)
out=Path(tempfile.mkdtemp(prefix='record-',dir=run.parent))
record=dict(identity='r17-addressed-diagnostic-refresh-record/1',status='SCOPED_ADDRESSED_DIAGNOSTICS_VERIFIED',
    processRecord=str(run/'result.json'),currentGates={k:v['path'] for k,v in gates.items()},refreshedCases=5,reusedCases=3,
    parserSelections=12,comparedParserRows=16,addressedScriptFailures=3,corruptionControls=controls,bindings=bindings,
    scope='Unchanged original diagnostic actors: language/registry budget errors, exact frozen parser parity and source MCP errors/recovery. Existing three-preset native replay evidence has every recorded source/artifact binding current and is reused without rerun.',
    limitations=['Parser and budget probes use original 2d fixture, not full three-preset diagnostic journeys.',
                'No new packaged MCP diagnostic, resource-field or build-failure qualification. Original MCP actor asserts actual process replies but does not retain full wire transcripts.',
                'No timing, observer, memory or formal original-case qualification.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
path=out/'record.json'; path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls))))
