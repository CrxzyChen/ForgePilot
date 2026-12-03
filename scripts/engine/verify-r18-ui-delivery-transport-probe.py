"""Compare paired transports without interpreting no-op ACKs as UI delivery."""
import hashlib
import json
import math
from pathlib import Path
import statistics
import sys

def read(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def describe(values):
    assert values and all(math.isfinite(v) for v in values)
    v=sorted(values)
    return dict(samples=len(v),p50Ms=statistics.median(v),p95Ms=v[math.ceil(len(v)*.95)-1],minimumMs=v[0],maximumMs=v[-1])

prepared_path,observations_path,gate_path=map(lambda p:Path(p).resolve(),sys.argv[1:])
prepared=read(prepared_path);execution=read(observations_path);gate=read(gate_path)
assert gate['status']=='PASS' and gate['failures']==[] and gate['skips']==[] and gate['changedInputs']==[]
assert len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'
bindings={**prepared['bindings'],**gate['hashes'],**gate['artifactHashes']}
for p,h in bindings.items(): assert sha(p)==h,p
assert len(execution['rows'])==1
run=execution['rows'][0]
assert run['status']=='PASS' and run['sourcePreserved'] and run['applicationExit']=={'code':0,'signal':None}
assert run['geometry']['status']=='ACTUAL_WINDOW'
assert run['allObservedRetirement']['alive']==run['nativeRetirement']['alive']==[]
assert [e['kind']for e in run['events']]==['project-reopen','resource-revision','source-revision','webgl-context-rebuild','seed-and-replay']
assert all(e['status']=='PASS'for e in run['events'])
base=prepared_path.parent
raw=read(base/'probe.json');phases=read(base/'phases.json')
assert raw['errors']==[] and raw['pending']==[] and len(raw['owners'])==1
assert len(raw['rows'])==512 and [r['index']for r in raw['rows']]==list(range(512))
assert len({r['key']for r in raw['rows']})==512
assert phases['uiOverflow']==0
actual={r['token']+':'+str(r['sequence']):r for r in phases['uiPublications']}
renderer=read(run['rendererPhases']['path'])
rendered={r['token']+':'+str(r['sequence']):r for r in renderer['ui']}
for r in raw['rows']:
    assert r['key']==r['token']+':'+str(r['sequence']) and r['key']in actual and r['key']in rendered
    assert r['order']==('ipc-first'if r['index']%2==0 else'port-first')
    for kind in ['ipc','port']:
        assert r[kind+'Ack']>=r[kind+'Sent'] and math.isfinite(r[kind+'Ack'])
    p=actual[r['key']];v=rendered[r['key']]
    assert p['reset'] is False and v['reset'] is False and p['updates']==v['updates']
    assert p['acknowledged']>=p['delivery'] and v['end']>=v['start']
groups=[]
for order in ['ipc-first','port-first']:
    rows=[r for r in raw['rows'][32:]if r['order']==order];assert len(rows)==240
    ipc=[r['ipcAck']-r['ipcSent']for r in rows];port=[r['portAck']-r['portSent']for r in rows]
    groups.append(dict(order=order,ipc=describe(ipc),port=describe(port),pairedIpcMinusPort=describe([a-b for a,b in zip(ipc,port)]),ordinaryUiDelivery=describe([actual[r['key']]['acknowledged']-actual[r['key']]['delivery']for r in rows]),ordinaryUiSynchronous=describe([rendered[r['key']]['end']-rendered[r['key']]['start']for r in rows])))
advantage=all(g['pairedIpcMinusPort']['p50Ms']>=1 for g in groups)
decision='PROTOTYPE_DIRECT_PORT_WITH_ORIGINAL_UI_ACK_AND_FAILURE_CONTRACT'if advantage else'DO_NOT_REPLACE_UI_TRANSPORT_FOR_THIS_WAIT'
for p in [Path(__file__).resolve(),prepared_path,observations_path,gate_path,base/'probe.json',base/'phases.json',Path(run['rendererPhases']['path'])]:bindings[str(p)]=sha(p)
record=dict(identity=prepared['identity'],status='VERIFIED_PAIRED_TRANSPORT_DIAGNOSTIC',groups=groups,decision=decision,pairedPublications=512,warmPairs=32,measuredPairs=480,actualUiPublicationsMatched=512,recoveries=5,normalExit=True,retiredOwners=run['allObservedRetirement']['checked'],probePortCloseEvents=[o['closed']for o in raw['owners']],bindings=bindings,sourceApplicability=prepared['sourceApplicability'],limits=prepared['scope'],qualification='NOT_RUN',formalAdmission=False)
output=base/'review.json'
with output.open('x',encoding='utf8')as f:json.dump(record,f,indent=2)
print(json.dumps(dict(path=str(output),sha256=sha(output),decision=decision,groups=groups)),flush=True)
