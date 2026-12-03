"""Separate first eligible frame from the later frame selected for actual publication."""
import copy
import hashlib
import json
import math
import pathlib
import sys


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf8'))


def stats(values):
    values=sorted(values)
    return dict(samples=len(values),p50=values[math.ceil(len(values)*.5)-1],p95=values[math.ceil(len(values)*.95)-1],maximum=values[-1])


def correlate(raw,analysis,host):
    frames=[r for r in raw['publicationMilestones']['rows'] if r[0]==2]
    assert len(analysis['samples'])==len(host['cohort'])==120
    output=[]
    for index,(r,h) in enumerate(zip(analysis['samples'],host['cohort'])):
        assert r['index']==h['index']==index
        assert r['inputSequence']==h['sequence']==raw['inputs'][index]['ack']['inputSequence']
        assert r['appliedTick']==h['tick']+1
        times=r['rendererTimes']; selected=[f for f in frames if f[1]==times['frame'] and f[2]==r['drawnTick'] and f[3]==r['drawnSequence']]
        assert len(selected)==1
        eligible=[f for f in frames if times['store']<=f[1]<=times['frame'] and r['appliedTick']<=f[2]<=r['drawnTick']]
        assert eligible
        first=eligible[0];ht=h['times']
        assert times['store']<=first[1]<=times['frame']<=times['candidate']
        output.append(dict(index=index,sequence=r['inputSequence'],upperBoundMs=r['upperBoundMs'],firstTick=first[2],drawnTick=r['drawnTick'],
            storeToFirstEligibleFrameMs=first[1]-times['store'],firstToSelectedFrameMs=times['frame']-first[1],
            inputToStoreMs=times['store']-times['input'],hostQueueMs=ht['request']-ht['queued'],hostRequestMs=ht['reply']-ht['request'],hostPublishMs=ht['published']-ht['publishing']))
    return output


if __name__=='__main__':
    path=pathlib.Path(sys.argv[1]);folder=path.parent
    raw=read(path);a=read(folder/'input-publication-milestones-analysis.json');h=read(folder/'input-host-stages-analysis.json')
    rows=correlate(raw,a,h);negative=[]
    def remove_selected(d):
        t=a['samples'][0]['rendererTimes']['frame']
        d['publicationMilestones']['rows']=[r for r in d['publicationMilestones']['rows'] if not(r[0]==2 and r[1]==t)]
    for name,target,mutate in [
        ('missing-selected-frame','raw',remove_selected),
        ('foreign-sequence','host',lambda d:d['cohort'][0].__setitem__('sequence',9999)),
        ('foreign-tick','host',lambda d:d['cohort'][0].__setitem__('tick',9999)),
        ('future-store','analysis',lambda d:d['samples'][0]['rendererTimes'].__setitem__('store',1e10)),
    ]:
        copies=dict(raw=copy.deepcopy(raw),analysis=copy.deepcopy(a),host=copy.deepcopy(h));mutate(copies[target])
        try:correlate(**copies)
        except (AssertionError,KeyError):negative.append(name)
        else:raise AssertionError(name)
    tail=sorted(rows,key=lambda r:r['upperBoundMs'])[-6:]
    stages=['storeToFirstEligibleFrameMs','firstToSelectedFrameMs','inputToStoreMs','hostQueueMs','hostRequestMs','hostPublishMs']
    record=dict(identity='n08-input-milestone-cohorts/1',qualification='NOT_RUN',rows=rows,negativeControls=negative,
        summary={k:stats([r[k] for r in rows]) for k in stages},coalescedInputCount=sum(r['firstTick']<r['drawnTick'] for r in rows),
        slowestSixIndices=[r['index'] for r in tail],slowestSixMeans={k:sum(r[k] for r in tail)/6 for k in stages},
        interpretation='storeToCommittedFrame in the prior milestone analysis means the committed frame selected for actual publication. It is not necessarily the first eligible React frame. First-to-selected includes state coalescing/candidate selection; do not label it UI execution or React blockage. Host and renderer elapsed durations are reported separately and cannot be summed across overlapping spans.',
        hashes={str(p.resolve()):hashlib.sha256(p.read_bytes()).hexdigest() for p in [path,folder/'input-publication-milestones-analysis.json',folder/'input-host-stages-analysis.json',pathlib.Path(__file__)]})
    out=folder/'input-milestone-cohorts-analysis.json';assert not out.exists();out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8')
    print(json.dumps({k:v for k,v in record.items() if k not in ('rows','hashes')}))
