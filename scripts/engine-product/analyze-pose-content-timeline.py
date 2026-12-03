"""Pair every passive content comparison with its original committed-frame event."""
import collections,copy,hashlib,json,math,pathlib,sys
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
flags=['unchanged','payload','drawables','cameras','lights','resources','scene','controller','catalog','privateBefore','privateNext','ownedBefore','ownedNext','envelope']
dependencies=['drawables','cameras','lights','resources','scene','catalog','privateBefore','privateNext','ownedBefore','ownedNext','envelope']
def validate(raw):
    assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
    trace=raw['presentationInputTrace'];data=trace['poseContent'];rows=data['rows'];frames=[r for r in trace['rows'] if r[0]==10]
    assert trace['version']=='n08-presentation-fence-timeline/2' and trace['overflow']==0 and len(trace['rows'])<=16384
    assert data['version']=='n08-pose-content-trace/1' and data['capacity']==4096 and data['overflow']==0 and 0<len(rows)<=4096
    assert len(rows)==len(frames)
    for i,(row,frame) in enumerate(zip(rows,frames)):
        assert all(type(row[k]) is bool for k in flags)
        assert all(math.isfinite(row[k]) for k in ['at','tick','contentTick','sequence'])
        assert isinstance(row['tick'],int) and isinstance(row['sequence'],int) and row['contentTick']<=row['tick']
        assert row['tick']==frame[3] and row['at']<=frame[1]<=row['at']+1
        if i:assert rows[i-1]['at']<=row['at'] and rows[i-1]['tick']<=row['tick'] and rows[i-1]['sequence']<=row['sequence']
    counts={k:sum(r[k] for r in rows) for k in flags}
    reasons=collections.Counter(tuple(k for k in dependencies if not r[k]) for r in rows)
    return dict(rows=len(rows),frameEvents=len(frames),trueCounts=counts,potentialControllerOnly=sum(all(r[k] for k in dependencies) for r in rows),differenceGroups=[dict(fields=list(k),rows=v) for k,v in reasons.items()],schedulerWork=trace['work'])
path=pathlib.Path(sys.argv[1]).resolve();raw=read(path);result=validate(raw);negative=[]
data=lambda r:r['presentationInputTrace']['poseContent']
for name,mutate in [
    ('overflow',lambda r:data(r).__setitem__('overflow',1)),
    ('capacity',lambda r:data(r).__setitem__('capacity',4097)),
    ('truncated',lambda r:data(r)['rows'].pop()),
    ('wrong-tick',lambda r:data(r)['rows'][0].__setitem__('tick',-1)),
    ('wrong-time',lambda r:data(r)['rows'][0].__setitem__('at',0)),
    ('wrong-flag-type',lambda r:data(r)['rows'][0].__setitem__('drawables',1)),
    ('reversed-sequence',lambda r:data(r)['rows'][1].__setitem__('sequence',-1)),
    ('nonfinite-time',lambda r:data(r)['rows'][0].__setitem__('at',float('nan'))),
]:
    bad=copy.deepcopy(raw);mutate(bad)
    try:validate(bad)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
hashes={}
for p in [path,pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-POSE-CONTENT-VERSION.json').resolve()]:hashes[str(p)]=sha(p)
for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']:
    p=path.parent/(name+'.json');a=read(p);hashes[str(p)]=sha(p)
    for file,h in a['hashes'].items():assert sha(file)==h;hashes[file]=h
record=dict(identity='n08-pose-content-analysis/1',status='ALL_CONTENT_ROWS_PAIRED_TO_COMMITTED_FRAME_EVENTS',qualification='NOT_RUN',negativeControls=negative,**result,
            limits=['Passive boolean identity comparison does not establish deep content equality. Controller-only candidates still require schema/ownership and consumer dependency proof.',
                    'Scheduler installation counts are observed alongside content changes, not proof of an exclusive causal cost. No React timing is inferred from counts.',
                    'Original120input budget remains separate; this instrumented capture is not ordinary performance qualification.'],hashes=hashes)
out=path.parent/'pose-content-analysis.json'
with out.open('x',encoding='utf8') as f:json.dump(record,f,indent=2)
print(json.dumps({k:v for k,v in record.items() if k!='hashes'}))
