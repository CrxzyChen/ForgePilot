"""Keep renderer and native clock domains separate while pairing exact input Ticks."""
import copy
import hashlib
import json
import math
from pathlib import Path
import statistics
import sys

def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def stats(values):
    values=sorted(values)
    return dict(samples=len(values),meanMs=statistics.mean(values),p50Ms=statistics.median(values),p95Ms=values[math.ceil(.95*len(values))-1],maxMs=values[-1])
def analyze(raw,ledger):
    assert raw['status']=='PASS' and len(raw['inputs'])==len(raw['inputRendererTimes'])==120
    ledger=ledger['report'];clock=ledger['completionClock']
    assert ledger['status']==clock['status']=='COMPLETE' and clock['origin']=='NATIVE_SESSION_TIMING_ENABLED'
    assert ledger['omitted']==clock['omitted']==0 and not clock['failure']
    times={};costs={};previous=-1
    for row in clock['commits']:
        assert row['tick']==len(times)+1
        value=int(row['completedAtNs']);assert value>=previous;previous=value;times[row['tick']]=value
    for row in ledger['commits']:
        assert row['tick']==len(costs)+1 and math.isfinite(row['simulationMs']) and row['simulationMs']>=0
        costs[row['tick']]=row['simulationMs']
    assert len(times)==len(costs)==ledger['afterTick']
    commits={}
    for event in raw['presentationInputTrace']['rows']:
        if event[0]==9:
            assert event[4] not in commits;commits[event[4]]=event
    rows=[]
    for index,(input,timing) in enumerate(zip(raw['inputs'],raw['inputRendererTimes'])):
        ack=input['ack'];assert ack['inputSequence']==index+1 and ack['tick']==timing['tick']
        commit=commits[index+1];start,end=timing['started'],timing['ended'];observed=commit[1]
        assert start<=end and start<=observed and commit[3]>ack['tick']
        command=min(end,observed)-start;after=max(0,observed-end);overlap=max(0,end-observed)
        assert abs(command+after-(observed-start))<1e-7
        first,last=ack['tick'],commit[3];native_gap=(times[last]-times[first])/1e6
        simulation=sum(costs[t] for t in range(first+1,last+1))
        # Native residual is signed evidence; never clamp or label it idle/driver time.
        rows.append(dict(index=index,ackTick=first,commitTick=last,tickDistance=last-first,
            rendererInputToCommitMs=observed-start,rendererCommandBeforeCommitMs=command,rendererAckReturnToCommitMs=after,rendererAckAfterCommitMs=overlap,
            nativeInterCompletionMs=native_gap,nativeSimulationMs=simulation,nativeInterCompletionResidualMs=native_gap-simulation))
    keys=[k for k in rows[0] if k.endswith('Ms')]
    return dict(rows=rows,first20={k:stats([r[k] for r in rows[:20]]) for k in keys},all120={k:stats([r[k] for r in rows]) for k in keys},tickDistances=sorted(set(r['tickDistance'] for r in rows)))

folder=Path(sys.argv[1]).resolve();raw_path=folder/'result.json';ledger_path=folder/'ledger.json';raw,ledger=read(raw_path),read(ledger_path)
result=analyze(raw,ledger);negative=[]
for name,mutate in [('missing-native-clock',lambda r,l:l['report']['completionClock']['commits'].pop()),
 ('negative-simulation',lambda r,l:l['report']['commits'][0].__setitem__('simulationMs',-1)),
 ('reversed-native-clock',lambda r,l:l['report']['completionClock']['commits'][1].__setitem__('completedAtNs','0')),
 ('wrong-input-identity',lambda r,l:r['inputs'][0]['ack'].__setitem__('inputSequence',999)),
 ('reversed-renderer-command',lambda r,l:r['inputRendererTimes'][0].__setitem__('ended',0)),
 ('false-native-origin',lambda r,l:l['report']['completionClock'].__setitem__('origin','renderer'))]:
    r,l=copy.deepcopy(raw),copy.deepcopy(ledger);mutate(r,l)
    try:analyze(r,l)
    except (AssertionError,KeyError):negative.append(name)
    else:raise AssertionError(name)
paths=[raw_path,ledger_path,Path(__file__).resolve(),Path('docs/development/contracts/N08-POST-CUTOVER-PRECOMMIT.json').resolve()]
record=dict(identity='n08-post-cutover-precommit/1',status='IDENTITY_PAIRED_SEPARATE_CLOCK_DOMAINS',qualification='NOT_RUN',**result,negativeControls=negative,
    limitations=['Renderer command includes IPC/queue/admission and return dispatch; ack-to-commit includes nextTick and state delivery. Neither is pureCPU.',
     'Native previousTick completion is not input-admission time. Intercompletion gap is not an additive renderer input phase.',
     'Native residual contains all time outside measured simulation between completions; no assertion of idle, GPU or scheduler attribution.',
     'No cross-process clock subtraction, offset fitting, threshold change or input-rate change.'],hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths})
out=folder/'post-cutover-precommit.json'
with out.open('x',encoding='utf-8') as stream:json.dump(record,stream,indent=2)
print(json.dumps(dict(path=str(out),first20=result['first20'],tickDistances=result['tickDistances'],negativeControls=negative)))
