import collections
import copy
import hashlib
import json
from pathlib import Path
import re
import tempfile

ROOT=Path(__file__).resolve().parents[2]
PROFILE=ROOT/'docs/testing/R17-FAILURE-LEDGER-v1.json'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
profile=read(PROFILE)
base=ROOT/'artifacts/engine-functional/r17-failure-ledger'
out=Path(tempfile.mkdtemp(prefix='record-',dir=base))
def write(p,v):
    p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

excluded={'hashes','bindings','sources','copied','sourceHashes','artifactHashes','sourceSnapshots','files','cases','observations','rows','beforeSource','afterSource'}
names={'result.json','record.json','budget-report.json','baseline.json','calibration-decision.json'}
def candidate(value):
    if not isinstance(value,str) or not value.lower().endswith('.json'):return None
    p=(ROOT/value).resolve()
    if not p.is_relative_to(ROOT/'artifacts') or p.name not in names:return None
    return p

def links(value,pointer=''):
    if isinstance(value,dict):
        for key,item in value.items():
            if key in excluded:continue
            at=pointer+'/'+key.replace('~','~0').replace('/','~1')
            p=candidate(item)
            if p:
                expected=value.get('receiptSha256') if key=='receipt' else value.get('sha256') if key=='path' else None
                if not isinstance(expected,str) or not re.fullmatch('[0-9a-f]{64}',expected):expected=None
                yield at,p,expected
            if isinstance(item,(dict,list)):yield from links(item,at)
    elif isinstance(value,list):
        for i,item in enumerate(value):yield from links(item,pointer+'/'+str(i))

nodes={};edges=[];missing=[];queue=collections.deque()
seeds={}
for seed in profile['seeds']:
    p=Path(seed['snapshot']);assert sha(p)==seed['sha256'];seeds[Path(seed['original']).name]=read(p)
    queue.append(p)

while queue:
    path=queue.popleft();key=str(path)
    if key in nodes:continue
    data=read(path);digest=sha(path)
    assert isinstance(data,dict),key
    raw_cases=data.get('cases',[])
    cases=[]
    if isinstance(raw_cases,list):
        for index,c in enumerate(raw_cases):
            if isinstance(c,dict):
                cases.append(dict(pointer='/cases/'+str(index),id=c.get('id'),status=c.get('status','UNSPECIFIED'),error=c.get('error'),reason=c.get('reason'),originalCase=(re.match(r'^(P\d+-\d+-C\d+)(?:/|$)',str(c.get('id',''))).group(1) if re.match(r'^(P\d+-\d+-C\d+)(?:/|$)',str(c.get('id',''))) else None)))
    nodes[key]=dict(path=key,sha256=digest,identity=data.get('identity',data.get('version')),status=data.get('status','UNSPECIFIED'),scope=data.get('scope'),qualification=data.get('qualification','UNSPECIFIED'),cases=cases,failures=data.get('failures'),skips=data.get('skips'),changedInputs=data.get('changedInputs'),sourceInputCount=len(data['hashes']) if isinstance(data.get('hashes'),dict) else None,sourceSnapshotCount=len(data['sourceSnapshots']) if isinstance(data.get('sourceSnapshots'),dict) else None,sourceCurrency='NOT_REVALIDATED_BY_LEDGER')
    for pointer,target,expected in links(data):
        edge=dict(fromPath=key,pointer=pointer,toPath=str(target),expectedSha256=expected)
        edges.append(edge)
        if not target.is_file():
            edge['integrity']='MISSING';missing.append(edge);continue
        actual=nodes[str(target)]['sha256'] if str(target) in nodes else sha(target)
        edge['actualSha256']=actual
        edge['integrity']='MATCHED' if expected else 'CAPTURED_WITHOUT_DECLARED_HASH'
        assert expected is None or expected==actual,edge
        if str(target) not in nodes:queue.append(target)
    if len(nodes)%50==0:print(json.dumps(dict(documents=len(nodes),pending=len(queue),missing=len(missing))),flush=True)

status=seeds['R17-INDEPENDENT-CONSTRUCTION-STATUS.json'];assembly=seeds['R17-ORIGINAL-CASE-ASSEMBLY-v2.json'];contract=seeds['R17-AUTHORING-CONTRACT-v1.json']
original=contract['caseParameters']
if isinstance(original,dict):original=original.get('cases',list(original.values()))
assert isinstance(original,list) and len(original)==24
assert [c['id'] for c in status['cases']]==[c['id'] for c in assembly['cases']]==[c['id'] for c in original]
adj=collections.defaultdict(set)
for edge in edges:
    if edge['integrity']!='MISSING':adj[edge['fromPath']].add(edge['toPath'])
def reachable(start):
    visited=set();todo=list(start)
    while todo:
        p=todo.pop()
        if p in visited:continue
        visited.add(p);todo.extend(adj[p]-visited)
    return sorted(visited)
case_map=[]
for c,a,o in zip(status['cases'],assembly['cases'],original):
    assert c['scenario']==a['scenario']==o['scenario'] and c['expected']==a['expected']==o['expected']
    assert c['formalStatus']==a['formalStatus']=='NOT_RUN' and c['formalAdmission'] is False
    refs=[]
    for support in c['support']:
        item=status['support'][support];p=candidate(item.get('receipt'))
        refs.append(dict(key=support,receipt=item.get('receipt'),reachableDocuments=reachable([str(p)]) if p else [],declaredWholeClosure=item.get('currentWholeRecordedClosure'),applicability=item.get('diagnosticRepairApplicability',item.get('applicability'))))
    case_map.append(dict(id=c['id'],scenario=c['scenario'],expected=c['expected'],support=refs,remaining=a['remaining'],formalStatus='NOT_RUN',mappingStatus='STATIC_MAPPING_NOT_RUN',formalAdmission=False))

# Inspect original execution rows: three cycles already exist; no rerun or reinterpretation as GUI qualification.
auth_path=ROOT/'artifacts/engine-functional/R17/P89-01-authorization-integration/run-urwpT0/result.json'
auth=read(auth_path);assert auth['status']=='PASS' and auth['skips']==[] and auth['failures']==[]
fixture_path=ROOT/'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';fixture=read(fixture_path)
journey_bindings={str(auth_path):sha(auth_path),str(fixture_path):sha(fixture_path)}
journeys=[]
for inputs in fixture['inputs']:
    preset=inputs['preset'];path=Path(next(p for p in auth['artifactHashes'] if p.endswith(preset+'-journey.json')))
    assert sha(path)==auth['artifactHashes'][str(path)];journey_bindings[str(path)]=sha(path)
    rows=read(path);assert len(rows)==24
    expected=[(cycle['cycle'],i+1,operation) for cycle in inputs['cycles'] for i,operation in enumerate(cycle['operations'])]
    assert len(inputs['cycles'])==3 and all(len(c['operations'])==8 for c in inputs['cycles'])
    assert [(r['cycle'],r['slot'],r['operation']) for r in rows]==expected
    for i,row in enumerate(rows):
        assert row['preset']==preset and row['before']!=row['after']
        if i:assert row['before']==rows[i-1]['after']
        assert row['human']['proposal']['status']=='awaitingApproval' and row['mcp']['applied']['status']=='applied'
        for kind,key in [('human','human'),('codex','mcp')]:
            applied=[e for e in row[key]['events'] if e['action']=='changeset.apply' and e['status']=='ok']
            assert len(applied)==1 and applied[0]['approvalAuthority']['kind']==kind
    journeys.append(dict(preset=preset,cycles=3,operationsPerCycle=8,executedChangesPerPath=24,paths=3,sourceManifestChainVerified=True,reviewedSuccessAudits=48,receipt=str(path),qualification='HISTORICAL_SCOPED_EXECUTION_NOT_GUI_OR_CURRENT_CLOSURE'))

def validate_inventory(ns,es,cs):
    assert len(cs)==24 and len({c['id'] for c in cs})==24
    assert all(c['formalStatus']=='NOT_RUN' and not c['formalAdmission'] for c in cs)
    for edge in es:
        if edge['integrity']=='MISSING':continue
        assert edge['toPath'] in ns
        assert edge['actualSha256']==ns[edge['toPath']]['sha256']
        assert edge['expectedSha256'] is None or edge['expectedSha256']==edge['actualSha256']
    for failure in status['preservedFailures']:
        p=str((ROOT/failure['receipt']).resolve())
        assert p in ns and ns[p]['sha256']==failure['receiptSha256']
    assert all(n['sourceCurrency']=='NOT_REVALIDATED_BY_LEDGER' for n in ns.values())
validate_inventory(nodes,edges,case_map)
controls=[]
for name,mutate in [
    ('missing-original-case',lambda n,e,c:c.pop()),
    ('promoted-formal-pass',lambda n,e,c:c[0].update(formalStatus='PASS')),
    ('dropped-preserved-failure',lambda n,e,c:n.pop(str((ROOT/status['preservedFailures'][0]['receipt']).resolve()))),
    ('changed-report-hash',lambda n,e,c:e[0].update(actualSha256='0'*64)),
    ('invented-current-closure',lambda n,e,c:next(iter(n.values())).update(sourceCurrency='CURRENT')),
]:
    ns=copy.deepcopy(nodes);es=copy.deepcopy(edges);cs=copy.deepcopy(case_map);mutate(ns,es,cs)
    try:validate_inventory(ns,es,cs)
    except (AssertionError,KeyError):controls.append(name)
    else:raise AssertionError('Accepted invalid ledger: '+name)

states=collections.Counter(str(n['status']) for n in nodes.values())
case_states=collections.Counter(str(c['status']) for n in nodes.values() for c in n['cases'])
ledger=dict(identity='r17-failure-ledger-record/1',status='REGISTERED_EVIDENCE_INVENTORIED' if not missing else 'REGISTERED_EVIDENCE_HAS_MISSING_REFERENCES',profile=str(PROFILE),profileSha256=sha(PROFILE),seeds=profile['seeds'],documents=list(nodes.values()),edges=edges,missingReferences=missing,originalCases=case_map,journeys=journeys,journeyBindings=journey_bindings,documentStatuses=dict(states),caseStatuses=dict(case_states),preservedFailureReferences=len(status['preservedFailures']),corruptionControls=controls,qualification='NOT_RUN',formalAdmission=False,formalProgress=status['formalProgress'],limitations=['Registered result/record/budget-report reference graph only; not a filesystem-wide inventory of unregistered attempts or full source/binary binding audit.','PASS/FAIL counts describe historical reports and repeated case executions, not unique accepted requirements or current regression counts.','Cases lacking explicit identities/status remain UNSPECIFIED; summary records and budget reports are retained without invented case coverage.','Ledger and existing journey source/audit records do not establish GUI/device coverage, observation overhead, memory stability or formal R17 acceptance.'],script=dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)))
write(out/'record.json',ledger)
print(json.dumps(dict(path=str(out/'record.json'),sha256=sha(out/'record.json'),documents=len(nodes),edges=len(edges),missing=len(missing),documentStatuses=dict(states),caseStatuses=dict(case_states),controls=len(controls))),flush=True)
