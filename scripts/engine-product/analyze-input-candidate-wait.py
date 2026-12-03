"""Partition wait for the selected candidate using non-overlapping observed transactions."""
import copy
import hashlib
import json
import math
import pathlib
import sys

def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def stats(v):
    v=sorted(v);return dict(samples=len(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])
def partition(raw,a,c):
    candidates={};last=-1
    for kind,time,tick,sequence,identifier in raw['publicationMilestones']['rows']:
        assert math.isfinite(time) and time>=last;last=time
        if kind==3:
            assert identifier not in candidates;candidates[identifier]=dict(start=time,tick=tick,sequence=sequence)
        elif kind in (4,5):
            candidate=candidates[identifier];key={4:'ready',5:'complete'}[kind]
            assert key not in candidate and candidate['tick']==tick and candidate['sequence']==sequence
            candidate[key]=time
    ordered=list(candidates.values())
    assert all(v['start']<=v['ready']<=v['complete'] for v in ordered)
    assert all(l['complete']<=r['start'] for l,r in zip(ordered,ordered[1:]))
    result=[]
    for sample,frame in zip(a['samples'],c['rows']):
        assert sample['index']==frame['index'] and sample['inputSequence']==frame['sequence']
        start=sample['rendererTimes']['store']+frame['storeToFirstEligibleFrameMs'];end=sample['rendererTimes']['candidate']
        chosen=candidates[sample['candidateId']];assert chosen['start']==end and chosen['tick']==sample['drawnTick']
        assert start<=end
        clip=lambda x,y:max(0,min(y,end)-max(x,start))
        active=[(k,v) for k,v in candidates.items() if v['start']<end and v['complete']>start]
        admission=sum(clip(v['start'],v['ready']) for _,v in active);ready=sum(clip(v['ready'],v['complete']) for _,v in active)
        gap=end-start-admission-ready;assert gap>=-1e-7
        result.append(dict(index=sample['index'],upperBoundMs=sample['upperBoundMs'],firstToCandidateMs=end-start,olderCandidateAdmissionMs=admission,olderReadyToCompleteMs=ready,noActiveCandidateMs=max(0,gap),olderCandidates=[k for k,_ in active]))
    assert len(result)==120;return result
if __name__=='__main__':
    path=pathlib.Path(sys.argv[1]);f=path.parent;raw=read(path);a=read(f/'input-publication-milestones-analysis.json');c=read(f/'input-milestone-cohorts-analysis.json');rows=partition(raw,a,c);negative=[]
    for name,mutate in [('missing-ready',lambda d:d['publicationMilestones'].__setitem__('rows',[r for r in d['publicationMilestones']['rows'] if r[0]!=4])),('backwards-clock',lambda d:d['publicationMilestones']['rows'][1].__setitem__(1,-1)),('foreign-completion',lambda d:next(r for r in d['publicationMilestones']['rows'] if r[0]==5).__setitem__(4,999999))]:
        broken=copy.deepcopy(raw);mutate(broken)
        try:partition(broken,a,c)
        except (AssertionError,KeyError):negative.append(name)
        else:raise AssertionError(name)
    tail=sorted(rows,key=lambda r:r['upperBoundMs'])[-6:];keys=['firstToCandidateMs','olderCandidateAdmissionMs','olderReadyToCompleteMs','noActiveCandidateMs']
    record=dict(identity='n08-input-candidate-wait/1',qualification='NOT_RUN',rows=rows,summary={k:stats([r[k] for r in rows]) for k in keys},slowestSix=tail,slowestSixMeans={k:sum(r[k] for r in tail)/6 for k in keys},negativeControls=negative,limitations=['Non-overlapping renderer wall spans only. Older admission includes GPU waits, tasks and CPU; ready-to-complete includes RAF wait and drawing.','No-active-candidate gap includes prior draw fence, callback availability and content readiness; it does not identify which condition was blocking. No gap may be assigned wholly to driver/GPU or GC without further evidence.'],hashes={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest() for p in [path,f/'input-publication-milestones-analysis.json',f/'input-milestone-cohorts-analysis.json',pathlib.Path(__file__)]})
    out=f/'input-candidate-wait-analysis.json';assert not out.exists();out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps({k:v for k,v in record.items() if k not in ('rows','slowestSix','hashes')}))
