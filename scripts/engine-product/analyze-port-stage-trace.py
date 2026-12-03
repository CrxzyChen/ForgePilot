"""Nested stage spans with explicit GC and native deserialize given priority."""
import copy, hashlib, json, pathlib, statistics, sys

source=pathlib.Path('scripts/engine-product/analyze-native-wait-partition.py').resolve()
namespace={'__file__':str(source)}
prefix=source.read_text(encoding='utf8').split('\nwaits = []\n')[0]
assert 'def partition(windows, spans=events):' in prefix
exec(compile(prefix,str(source),'exec'),namespace)
folder=namespace['folder'];read=namespace['read'];hashes=namespace['hashes']
seal=read(folder/'gpu-service-result.json');trace=namespace['trace'];fence=namespace['fence']
start,end=namespace['start'],namespace['end'];events=namespace['events'];partition=namespace['partition']
labels={'layout-expand','layout-commit','store-publish','order-check','apply-publication','own-payload','controller-unpack','delta-validation','patch-merge'}

def validate(rows, trace_events):
    assert 0<len(rows)<=2048 and {r['label'] for r in rows} == labels
    marks=[e for e in trace_events if e.get('name','').startswith('port-stage-')]
    assert len(marks)==2*len(rows)
    by_name={e['name']:e for e in marks};assert len(by_name)==len(marks)
    spans=[];offsets=[]
    for index,row in enumerate(rows):
        assert row['token']==index and row['end'] is not None
        lo=by_name['port-stage-start:'+str(index)];hi=by_name['port-stage-end:'+str(index)]
        for mark in (lo,hi):
            assert mark['pid']==fence['renderer']['pid'] and mark['tid']==fence['renderer']['tid']
            assert json.loads(mark['args']['data']['detail'])['label']==row['label']
        assert start<=lo['ts']<=hi['ts']<=end
        assert abs((hi['ts']-lo['ts'])/1000-(row['end']-row['begin']))<.002
        offsets.extend([lo['ts']-row['begin']*1000,hi['ts']-row['end']*1000])
        spans.append(dict(name='port-stage:'+row['label'],ts=lo['ts'],dur=hi['ts']-lo['ts'],args=dict(token=index)))
    assert max(offsets)-min(offsets)<=2
    parents=[s for s in spans if s['name']=='port-stage:apply-publication']
    for child in spans:
        if child['name'] in ('port-stage:controller-unpack','port-stage:delta-validation','port-stage:patch-merge'):
            # 0.1 ms clock quantization can give adjacent zero-duration parents
            # identical timestamps. The monotone begin token identifies the
            # latest enclosing invocation without broadening time containment.
            candidates=[p for p in parents if p['args']['token']<child['args']['token']]
            assert candidates
            parent=max(candidates,key=lambda p:p['args']['token'])
            assert parent['ts']<=child['ts']<=child['ts']+child['dur']<=parent['ts']+parent['dur']
    return spans

stages=validate(seal['markers']['stages'],trace['traceEvents'])
original_category=namespace['category']
def category(event):
    if event['name'].startswith('port-stage:'):
        return (6 if event['name']=='port-stage:apply-publication' else 5),event['name']
    priority,label=original_category(event)
    return priority+2*(priority>=5),label
namespace['category']=category
events.extend(stages)
waits=[[r['cacheTaskEnd']-r['cacheWaitMs']*1000,r['cacheTaskEnd']] for r in fence['segments']]
cache,_=partition(waits);whole,_=partition([[start,end]])
groups={}
for label in sorted(labels):
    spans=[e for e in stages if e['name']=='port-stage:'+label]
    durations=sorted(e['dur']/1000 for e in spans)
    groups[label]=dict(count=len(spans),inclusiveTotalMs=sum(durations),inclusiveMeanMs=statistics.mean(durations),inclusiveMaxMs=durations[-1],
        exclusiveWholeMs=whole['exclusiveMs'].get('port-stage:'+label,0),exclusiveCacheWaitMs=cache['exclusiveMs'].get('port-stage:'+label,0))
negative=[]
for name,edit in [
    ('missing-stage',lambda rows,es:rows.pop()),
    ('incomplete-stage',lambda rows,es:rows[0].__setitem__('end',None)),
    ('wrong-stage-clock',lambda rows,es:rows[0].__setitem__('end',rows[0]['end']+10)),
    ('wrong-stage-thread',lambda rows,es:next(e for e in es if e.get('name')=='port-stage-start:0').__setitem__('tid',-1)),
    ('wrong-stage-label',lambda rows,es:rows[0].__setitem__('label','unknown')),
]:
    rows=copy.deepcopy(seal['markers']['stages']);es=copy.deepcopy(trace['traceEvents']);edit(rows,es)
    try:validate(rows,es)
    except (AssertionError,KeyError):negative.append(name)
    else:raise AssertionError(name)
hashes[str(source)]=hashlib.sha256(source.read_bytes()).hexdigest()
hashes[str(pathlib.Path(__file__).resolve())]=hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest()
read('docs/development/contracts/N08-PORT-STAGE-TRACE.json')
record=dict(identity='n08-port-stage-analysis/1',status='PAIRED_STAGE_NATIVE_GC_AND_CACHE_WAITS_VALIDATED',qualification='NOT_RUN',
    stageCount=len(stages),windowMs=(end-start)/1000,groups=groups,cacheWaitUnion=cache,wholeWindow=whole,
    negativeControls=negative,originalNegativeControls=14,hashes=hashes,
    limitations=['Stage inclusive durations overlap; exclusive partition removes nested stages, GC, native deserialize and synchronous GPU waits first.',
      'Measured execution is diagnostic wall time, not native self CPU; getter/trace/timestamp instrumentation remains.',
      'A stage overlaps a blocked cache interval but eliminating it is not proven to save equal end-to-end latency.'])
out=folder/'port-stage-analysis.json'
with out.open('x',encoding='utf8') as f:json.dump(record,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),stages=len(stages),groups=groups,cache=cache['exclusiveMs'],negativeControls=19)))
