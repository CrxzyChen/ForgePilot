"""Classify existing pending callbacks using actual fence IDs and return values."""
from pathlib import Path
import copy,json,hashlib,math,statistics,sys
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def stats(v):
    v=sorted(v);return dict(n=len(v),meanMs=statistics.mean(v),p50Ms=statistics.median(v),p95Ms=v[math.ceil(len(v)*.95)-1],maxMs=max(v))if v else dict(n=0)
def analyze(a,s):
    assert a['status']=='EXACT256RAF_WALL_SPAN_DIAGNOSTIC'and s['scalar']['status']=='CAPTURED'
    rows=s['scalar']['rows'];assert all(x[1]<=y[1]for x,y in zip(rows,rows[1:]))
    submits={};ready={};last_poll=None;backpressures=[]
    for index,r in enumerate(rows):
        kind,at,id,value,_=r
        if kind=='fence-submit':
            assert id not in submits and value in [0,1];submits[id]=dict(index=index,at=at,role=value)
        elif kind=='fence-poll-end':
            assert value in [37146,37147,37148]
            if id in submits:assert at>=submits[id]['at']
            last_poll=(index,r)
            if value!=37147:assert id not in ready;ready[id]=at
        elif kind=='backpressure':
            assert last_poll and last_poll[1][3]==37147
            poll_id=last_poll[1][2]
            assert poll_id in submits and submits[poll_id]['role']==1
            backpressures.append(dict(index=index,id=poll_id,at=at))
    pending=[]
    for d in a['draws']:
        if d['result']!='draw-pending':continue
        raf=next(r for r in a['rafs']if r['id']==d['raf'])
        inside=[r for r in rows if raf['start']<=r[1]<=d['end']]
        if any(r[0]=='backpressure'for r in inside):kind='previous-main-frame-pending'
        elif any(r[0]=='fence-poll-end'and r[3]==37147 and submits.get(r[2],{}).get('role')==0 for r in inside):kind='animation-output-pending'
        elif any(r[0]=='fence-submit'and r[3]==0 for r in inside):kind='new-animation-output-submitted'
        else:kind='unclassified'
        pending.append(dict(draw=d['id'],raf=d['raf'],tick=d['tick'],kind=kind))
    assert len(pending)==a['summary']['drawResults']['draw-pending']
    cohorts={}
    for role,name in [(0,'animation'),(1,'main')]:
        values=[ready[id]-r['at']for id,r in submits.items()if r['role']==role and id in ready]
        assert all(math.isfinite(v)and v>=0 for v in values)
        cohorts[name]=stats(values)
    return dict(status='PENDING_CALLBACKS_CLASSIFIED_BY_OBSERVED_FENCE_CALLS',pending=pending,
                counts={k:sum(r['kind']==k for r in pending)for k in ['previous-main-frame-pending','animation-output-pending','new-animation-output-submitted','unclassified']},
                observedReadiness=cohorts,backpressureEvents=len(backpressures),boundaryReadyWithoutSubmission=sorted(set(ready)-set(submits)),
                incompleteSubmissions=sorted(set(submits)-set(ready)),
                scope='Exact fence submission/poll IDs, roles and observed zero-timeout return values. Observed readiness includes polling schedule; not pure GPU duration or causal attribution of browser task wall spans.')
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve().parent;a=read(folder/'cadence-analysis.json');s=read(folder/'cadence-browser-result.json');result=analyze(a,s);controls=[]
    for name in ['duplicate-submit','invalid-role','invalid-poll-status','reversed-clock','backpressure-without-timeout']:
        bad=copy.deepcopy(s);rows=bad['scalar']['rows']
        if name=='duplicate-submit':
            at=next(i for i,r in enumerate(rows)if r[0]=='fence-submit');rows.insert(at,copy.deepcopy(rows[at]))
        if name=='invalid-role':next(r for r in rows if r[0]=='fence-submit')[3]=8
        if name=='invalid-poll-status':next(r for r in rows if r[0]=='fence-poll-end')[3]=0
        if name=='reversed-clock':rows[1][1]=rows[0][1]-1
        if name=='backpressure-without-timeout':
            at=next(i for i,r in enumerate(rows)if r[0]=='backpressure');r=next(r for r in reversed(rows[:at])if r[0]=='fence-poll-end');r[3]=37148
        try:analyze(a,bad)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    result['negativeControls']=controls
    paths=[folder/'cadence-analysis.json',folder/'cadence-browser-result.json',Path(__file__).resolve()]
    result['hashes']={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in paths}
    p=folder/'cadence-fences-analysis.json';p.write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:v for k,v in result.items()if k not in ['pending','hashes']}))
