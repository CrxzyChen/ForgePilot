"""Attribute every observed submission, retaining cross-callback and end boundaries."""
from pathlib import Path
import collections,copy,hashlib,json,math,statistics,sys

def stats(values):
    values=sorted(values)
    return dict(n=len(values),meanMs=statistics.mean(values),p95Ms=values[math.ceil(len(values)*.95)-1],maxMs=max(values)) if values else dict(n=0)

def analyze(seal):
    assert seal['status']=='SEALED' and seal['browserTrace']==seal['gpuQueries']=='NOT_ENABLED'
    s=seal['scalar'];rows=s['rows'];assert s['status']=='CAPTURED' and s['frames']==256 and s['overflow']==0 and len(rows)<=s['capacity']
    assert all(math.isfinite(r[1]) for r in rows) and all(a[1]<=b[1] for a,b in zip(rows,rows[1:]))
    by=collections.defaultdict(list)
    for index,row in enumerate(rows):by[row[2]].append((index,row))
    owners=[];submits={};ready={}
    for identity,events in by.items():
        submitted=[x for x in events if x[1][0]=='fence-submit'];assert len(submitted)<=1
        if submitted:
            assert submitted[0][1][3] in (0,1);submits[identity]=submitted[0]
        polls=[x for x in events if x[1][0]=='fence-poll-end'];assert all(x[1][3] in (37146,37147,37148) for x in polls)
        completed=[x for x in polls if x[1][3]!=37147];assert len(completed)<=1
        if submitted:assert all(x[0]>submitted[0][0] for x in polls)
        if completed:ready[identity]=completed[0]
        for kind in ('raf','task'):
            a=[x for x in events if x[1][0]==kind+'-start'];b=[x for x in events if x[1][0]==kind+'-end']
            if not a and not b:continue
            assert len(a)==len(b)==1 and a[0][0]<b[0][0]
            queue=[x for x in events if x[1][0]==kind+'-queue'];assert len(queue)<=1
            delay=queue[0][1][3] if queue else None
            if kind=='task':assert delay in (0,4)
            owners.append(dict(id=identity,start=a[0][0],end=b[0][0],at=a[0][1][1],kind=kind,delay=delay))
    assert sum(o['kind']=='raf' for o in owners)==256
    owners.sort(key=lambda o:o['start']);assert all(a['end']<b['start'] for a,b in zip(owners,owners[1:]))
    # Ordinary preserved-frame draws seal exactly one main fence before the
    # successful callback returns. Cross-check role tags against those draws.
    observed_main=set()
    for events in by.values():
        starts=[x for x in events if x[1][0]=='draw-begin'];success=[x for x in events if x[1][0]=='draw-success']
        if not success:continue
        assert len(starts)==len(success)==1 and starts[0][0]<success[0][0]
        main=[(identity,index) for identity,(index,row) in submits.items()
              if row[3]==1 and starts[0][0]<index<success[0][0]]
        assert len(main)==(0 if success[0][1][4] else 1)
        observed_main.update(identity for identity,_ in main)
    assert observed_main=={identity for identity,(_,row) in submits.items() if row[3]==1}
    samples=[]
    for identity,(index,row) in sorted(submits.items(),key=lambda x:x[1][0]):
        if row[3]!=0:continue
        match=[o for o in owners if o['start']<index<o['end']];assert len(match)==1;owner=match[0]
        prior=[(i,r) for i,r in submits.values() if i<index and r[3]==1]
        main=max(prior,key=lambda x:x[0])[1][2] if prior else None
        main_ready=ready.get(main);error=None;location='left-boundary-main-unobserved'
        if main is not None:
            assert main_ready and main_ready[0]<index
            starts=[x for x in by[main] if x[1][0]=='fence-error-begin'];ends=[x for x in by[main] if x[1][0]=='fence-error-end']
            assert len(starts)==len(ends)==1 and main_ready[0]<starts[0][0]<ends[0][0]<index
            same=owner['start']<main_ready[0]<owner['end'];location='same-callback' if same else 'earlier-callback'
            if same:error=ends[0][1][1]-starts[0][1][1]
            else:assert any(o['start']<main_ready[0]<ends[0][0]<o['end']<owner['start'] for o in owners)
        completed=ready.get(identity);cost=row[1]-owner['at'];assert cost>=0
        samples.append(dict(fence=identity,mainFence=main,owner=owner['id'],kind=owner['kind'],delay=owner['delay'],
            mainReadinessOwner=location,ownerStartToSubmitMs=cost,mainErrorInOwnerMs=error,
            otherOwnerWallMs=cost-(error or 0),mainReadyToSubmitMs=row[1]-main_ready[1][1] if main_ready else None,
            completion='observed' if completed else 'end-boundary-incomplete',
            observedReadyMs=completed[1][1]-row[1] if completed else None))
    assert samples
    return dict(status='EXACT_SUBMISSION_OWNERS_WITH_EXPLICIT_CALLBACK_AND_CAPTURE_BOUNDARIES',qualification='NOT_RUN',samples=samples,
        submissions=len(samples),completed=sum(r['completion']=='observed' for r in samples),
        incomplete=[r['fence'] for r in samples if r['completion']!='observed'],
        readinessOwners=dict(collections.Counter(r['mainReadinessOwner'] for r in samples)),
        byOwner=dict(collections.Counter(r['kind']+':'+str(r['delay']) for r in samples)),
        metrics={key:stats(r[key] for r in samples if r[key] is not None) for key in
            ['ownerStartToSubmitMs','mainErrorInOwnerMs','otherOwnerWallMs','mainReadyToSubmitMs','observedReadyMs']},
        scope='Same captured event order and actual callback/fence IDs. Wall spans include synchronous native/driver calls; not pure CPU/GPU or causal waiting attribution. Earlier-callback error cost is not charged to the later animation callback.')

if __name__=='__main__':
    path=Path(sys.argv[1]).resolve();seal=json.loads(path.read_text(encoding='utf-8'));r=analyze(seal);controls=[]
    sample=next(x for x in r['samples'] if x['mainReadinessOwner']=='same-callback' and x['completion']=='observed')
    for name in ['missing-owner-end','duplicate-owner-start','missing-main-ready','wrong-main-role','missing-error-end',
                 'bad-animation-poll','duplicate-submit','reversed-clock','nonfinite-clock','overflow']:
        s=copy.deepcopy(seal);rows=s['scalar']['rows'];owner=sample['owner'];main=sample['mainFence']
        if name=='missing-owner-end':rows.remove(next(x for x in rows if x[2]==owner and x[0] in ('raf-end','task-end')))
        if name=='duplicate-owner-start':
            at=next(i for i,x in enumerate(rows) if x[2]==owner and x[0] in ('raf-start','task-start'));rows.insert(at,copy.deepcopy(rows[at]))
        if name=='missing-main-ready':rows.remove(next(x for x in rows if x[2]==main and x[0]=='fence-poll-end' and x[3]!=37147))
        if name=='wrong-main-role':next(x for x in rows if x[2]==main and x[0]=='fence-submit')[3]=0
        if name=='missing-error-end':rows.remove(next(x for x in rows if x[2]==main and x[0]=='fence-error-end'))
        if name=='bad-animation-poll':next(x for x in rows if x[2]==sample['fence'] and x[0]=='fence-poll-end')[3]=999
        if name=='duplicate-submit':
            at=next(i for i,x in enumerate(rows) if x[0]=='fence-submit');rows.insert(at,copy.deepcopy(rows[at]))
        if name=='reversed-clock':rows[1][1]=rows[0][1]-1
        if name=='nonfinite-clock':rows[1][1]=float('nan')
        if name=='overflow':s['scalar']['overflow']=1
        try:analyze(s)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    truncated=copy.deepcopy(seal);fence=next(x['fence'] for x in reversed(r['samples']) if x['completion']=='observed')
    truncated['scalar']['rows']=[x for x in truncated['scalar']['rows'] if not(x[2]==fence and x[0].startswith(('fence-poll','fence-error')))]
    boundary=analyze(truncated);assert fence in boundary['incomplete'] and boundary['completed']==r['completed']-1
    r['negativeControls']=controls;r['incompleteBoundaryControl']=True
    paths=[path,Path(__file__).resolve(),Path('docs/development/contracts/N08-RUN-LOOP-CADENCE-OWNERS.json').resolve()]
    r['hashes']={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
    out=path.parent/'run-loop-cadence-owners-analysis.json';out.write_text(json.dumps(r,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({k:v for k,v in r.items() if k not in ('samples','hashes')}))
