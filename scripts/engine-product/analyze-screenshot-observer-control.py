"""Analyze fixed-cadence capture/quiet windows without inventing visible-input latency."""
import copy
import hashlib
import json
import math
import pathlib
import statistics
import sys

root=pathlib.Path.cwd()
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
def prefix(relative,delimiter):
    path=root/relative;source=path.read_text(encoding='utf-8');assert source.count(delimiter)==1
    namespace={'__file__':str(path),'__name__':'observer_analysis_dependency'}
    exec(compile(source.split(delimiter)[0],str(path),'exec'),namespace)
    return path,namespace
native_path,native_module=prefix('scripts/engine-product/analyze-gl-state-queries.py','folder = pathlib.Path(sys.argv[1]).resolve()')
handler_path,handler_module=root/'scripts/engine-product/screenshot-observer-handler-scopes.py',{}
exec(compile(handler_path.read_text(encoding='utf-8'),str(handler_path),'exec'),handler_module)
instance_path,instance_module=prefix('scripts/engine-product/analyze-presentation-instances.py',"if __name__ == '__main__':")
contract_path=root/'docs/development/contracts/N08-SCREENSHOT-OBSERVER-INDEPENDENT.json'
contract=read(contract_path)


def analyze(raw,trace,seal,marks):
    assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
    assert raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    control=raw['observerControl'];mode=control['mode'];assert contract['order'][control['run']]==mode
    assert control['identity']=='n08-screenshot-observer-independent/1'
    assert control['cadenceMs']==125 and control['inputs']==20 and control['maxInputLatenessMs']==35
    assert len(raw['inputs'])==len(raw['inputRendererTimes'])==len(control['slots'])==20
    assert len(control['captures'])==(40 if mode=='capture' else 0)
    assert 2490<=control['finishedAt']-control['epoch']<=2535
    assert raw['inputSummary']['budget']=='NOT_APPLICABLE' and 'p95UpperBoundMs' not in raw['inputSummary']
    assert raw['finalEndpoint']['visible'] and 30<=raw['finalEndpoint']['hue']<=60
    assert raw['staleIdentityRejected'] and raw['captureBoundsRejected'] and raw['sourcePreserved']
    for i,row in enumerate(raw['inputs']):
        assert row['index']==i and row['value']==(1 if i%2==0 else 0)
        assert row['ack']['inputSequence']==i+1 and row['ack']['value']==row['value']
        assert abs(row['plannedAt']-(control['epoch']+125*i))<1e-6
        assert abs(row['latenessMs']-(row['startedAt']-row['plannedAt']))<1e-6 and -1<=row['latenessMs']<=35
    commits=[row for row in raw['presentationInputTrace']['rows'] if row[0]==9]
    assert len(commits)==20 and [row[4] for row in commits]==list(range(1,21))
    assert seal['status']=='SEALED' and not seal['dataLossOccurred'] and seal['bytes']<=33554432
    assert len(seal['usage'])<=64 and all(math.isfinite(r['percentFull']) and 0<=r['percentFull']<.95 for r in seal['usage'])
    events=trace['traceEvents'];task=[e for e in events if e['name'].startswith('n08-task-')]
    expected={'n08-task-start','n08-task-end'}|{'n08-task-input:'+str(i) for i in range(1,21)}
    assert len(task)==22 and {e['name'] for e in task}==expected
    first=next(e for e in task if e['name']=='n08-task-start');last=next(e for e in task if e['name']=='n08-task-end')
    owner=dict(pid=first['pid'],tid=first['tid']);lo,hi=first['ts'],last['ts'];assert lo<hi
    offsets=[]
    for e in task:
        assert (e['pid'],e['tid'])==(owner['pid'],owner['tid']) and e['ph']=='I' and e['cat']=='blink.user_timing'
        offsets.append(e['ts']-1000*e['args']['data']['startTime'])
        if e['name'].startswith('n08-task-input:'):
            i=int(e['name'].split(':')[-1])-1
            assert abs(e['args']['data']['startTime']-raw['inputRendererTimes'][i]['started'])<1e-6
            assert json.loads(e['args']['data']['detail'])==dict(inputSequence=i+1)
    assert max(offsets)-min(offsets)<=2
    offset=statistics.median(offsets)
    observer=[e for e in events if e['name'].startswith('n08-observer:')];assert len(observer)==80
    pairs={}
    for e in observer:
        _,index,attempt,side=e['name'].split(':');index,attempt=int(index),int(attempt)
        assert 0<=index<20 and attempt in (0,1) and side in ('b','e')
        assert (e['pid'],e['tid'])==(owner['pid'],owner['tid']) and lo<=e['ts']<=hi
        assert json.loads(e['args']['data']['detail'])==dict(mode=mode,index=index,attempt=attempt)
        pair=pairs.setdefault((index,attempt),{});assert side not in pair;pair[side]=e['ts']
    assert len(pairs)==40 and all(set(v)=={'b','e'} and v['b']<=v['e'] for v in pairs.values())
    browser=dict(renderer=owner,windowMs=(hi-lo)/1000,markMapping=dict(offsetUs=offset))
    instances=instance_module['analyze'](raw)
    native=native_module['analyze'](trace,browser,marks,instances)
    handlers=handler_module['analyze'](trace,browser,dict(rows=native['rows']))
    frames=[f for f in instances['frames'] if f.get('publishedAt') is not None and lo<=f['startedAt']*1000+offset<=f['publishedAt']*1000+offset<=hi]
    assert len(frames)>=20
    elapsed=(hi-lo)/1000
    groups={k:dict(**v,wallMsPerSecond=v['wallMs']*1000/elapsed,wallMsPerCompleteFrame=v['wallMs']/len(frames),
                   overlapMsPerSecond={name:value*1000/elapsed for name,value in v['overlap'].items()}) for k,v in handlers['groups'].items()}
    return dict(mode=mode,run=control['run'],windowMs=elapsed,inputLatenessMs=[r['latenessMs'] for r in raw['inputs']],
      inputRendererIntervalsMs=[b['started']-a['started'] for a,b in zip(raw['inputRendererTimes'],raw['inputRendererTimes'][1:])],
      captures=len(control['captures']),captureObserverMs=sum(r['observerMs'] for r in control['captures']),
      observerMarkSpanMs=sum(v['e']-v['b'] for v in pairs.values())/1000,
      completeFrames=len(frames),publishedInstances=instances['published'],nativeCalls=native['calls'],
      nativeWallMs=native['totals']['wallMs'],nativeThreadClockAnomalies=len(native['threadExceedsWall']),gc='NOT_COLLECTED',
      groups=groups,clockAvailability=handlers['clockAvailability'],handlers=handlers['handlers'],renderer=owner,gpuThread=handlers['gpuThread'])


folder=pathlib.Path(sys.argv[1]).resolve()
paths=[folder/n for n in ('result.json','browser-task-trace.json','browser-task-result.json','gl-native-marks.json')]
raw,trace,seal,marks=map(read,paths);assert paths[1].stat().st_size==seal['bytes']
assert set(read(folder/'browser-task-config.json')['categories'])=={'toplevel','blink.user_timing','gpu'}
result=analyze(raw,trace,seal,marks);negative=[]
for name,mutate in [
 ('wrong-order-condition',lambda r,t,s,m:r['observerControl'].__setitem__('mode','quiet' if result['mode']=='capture' else 'capture')),
 ('missing-input',lambda r,t,s,m:r['inputs'].pop()),
 ('missed-cadence',lambda r,t,s,m:r['inputs'][0].__setitem__('latenessMs',36)),
 ('trace-loss',lambda r,t,s,m:s.__setitem__('dataLossOccurred',True)),
 ('capacity',lambda r,t,s,m:s.__setitem__('bytes',33554433)),
 ('missing-observer-mark',lambda r,t,s,m:t['traceEvents'].remove(next(e for e in t['traceEvents'] if e['name'].startswith('n08-observer:')))),
 ('wrong-marker-thread',lambda r,t,s,m:next(e for e in t['traceEvents'] if e['name']=='n08-task-input:1').__setitem__('tid',-1)),
 ('missing-native-pair',lambda r,t,s,m:t['traceEvents'].remove(next(e for e in t['traceEvents'] if e['name']=='n08-gl:1:e'))),
 ('unknown-service-handler',lambda r,t,s,m:next(e for e in t['traceEvents'] if e['name']=='CommandBufferService:PutChanged')['args'].__setitem__('handler','.Unknown-0x1')),
]:
    r,t,s,m=copy.deepcopy(raw),copy.deepcopy(trace),copy.deepcopy(seal),copy.deepcopy(marks);mutate(r,t,s,m)
    try:analyze(r,t,s,m)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in (*paths,folder/'browser-task-config.json',native_path,handler_path,instance_path,contract_path,pathlib.Path(__file__).resolve(),root/'scripts/engine-product/analyze-browser-task-trace.py')}
record=dict(identity='n08-screenshot-observer-analysis/1',status='FIXED_CADENCE_OBSERVER_SCOPE_MEASURED',qualification='NOT_RUN',**result,negativeControls=negative,hashes=hashes,
    limitations=['Separate diagnostic endpoint, not a 20sample substitute for120input visiblelatency acceptance.',
      'GPUhandler walloverlap is CPU-side service work; no unique request causality or hardware GPU timing.',
      'Missing thread clocks and clock anomalies remain explicit; GC/Blink NOT_COLLECTED.',
      'An absent nonWebGL handler is an observed zero count in enabled scopes, not proof of zero hardware/compositor work.',
      'ABBA comparison requires all4 validwindows and their actualcadence/throughput; never selectonly favorable samples.'])
out=folder/'screenshot-observer-analysis.json'
with out.open('x',encoding='utf-8') as stream:json.dump(record,stream,indent=2);stream.write('\n')
print(json.dumps(dict(path=str(out),**result,negativeControls=negative)))
