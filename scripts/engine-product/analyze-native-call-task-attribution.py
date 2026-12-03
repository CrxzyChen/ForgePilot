"""Disjoint measured native-call wall spans, including explicit GPU-client waits."""
from pathlib import Path
import collections,copy,hashlib,importlib.util,json,math,statistics,sys
helper=Path('scripts/engine-product/analyze-cadence-window-v2.py').resolve()
spec=importlib.util.spec_from_file_location('cadence_current',helper);parent=importlib.util.module_from_spec(spec);spec.loader.exec_module(parent)
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def category(e):
    name=e['name']
    if name in ('MinorGC','MajorGC')or name.startswith('V8.GC'):return 'gc'
    if name=='SerializedScriptValueFactory::deserialize':return 'deserialize'
    if name in ('ImplementationBase::WaitForCmd','CommandBufferHelper::Finish','CommandBufferProxyImpl::WaitForGetOffset'):return 'gpu-client-sync-wait'
    if name.startswith(('GLES2','WebGL','CommandBuffer','RasterImplementation','GpuChannel')):return 'gpu-client-other'
    if name in ('Layerize','Layout','Paint','PrePaint','UpdateLayoutTree','UpdateLayerTree','HitTest'):return 'layout-paint'
    if name in ('FunctionCall','RunMicrotasks','EvaluateScript','EvaluateModule'):return 'script-enclosure-not-self'
    if name in ('ThreadControllerImpl::RunTask','SimpleWatcher::OnHandleReady','Receive mojo message','Receive mojo reply'):return 'task-enclosure-residual'
    return 'other-observed'
priority=['gc','deserialize','gpu-client-sync-wait','gpu-client-other','layout-paint','script-enclosure-not-self','other-observed','task-enclosure-residual']
def partition(intervals,spans):
    windows=parent.union(intervals);covered=[];result={};total=parent.length(windows)
    for group in priority:
        points=[(max(lo,e['ts']),min(hi,e['ts']+e['dur']))for e in spans if category(e)==group for lo,hi in windows if e['ts']<hi and e['ts']+e['dur']>lo]
        merged=parent.union(covered+points);result[group]=(parent.length(merged)-parent.length(covered))/1000;covered=merged
    result['unobserved']=(total-parent.length(covered))/1000
    assert all(v>=-1e-7 for v in result.values())and abs(sum(result.values())-total/1000)<1e-6
    return dict(totalMs=total/1000,exclusiveMs=result)
def analyze(raw,seal,trace):
    base=parent.analyze(raw,seal,trace)
    assert raw['measurement']['drawCallbacks']==4200 and len(raw['negativeControls'])==12
    assert len(base['rafs'])==256 and base['markSpreadUs']<=2
    rows=seal['scalar']['rows'];by=collections.defaultdict(list)
    for r in rows:by[r[2]].append(r)
    marks=seal['scalar']['marks'];renderer=tuple(base['renderer'])
    anchor=next(e for e in trace['traceEvents']if e.get('name')=='n08-cadence-start')
    offset=anchor['ts']-marks[0]['at']*1000
    lo,hi=[m['at']*1000+offset for m in marks]
    spans=[e for e in trace['traceEvents']if (e.get('pid'),e.get('tid'))==renderer and e.get('ph')=='X'and e.get('dur',0)>0 and e['ts']<hi and e['ts']+e['dur']>lo]
    assert any(e['name']=='SerializedScriptValueFactory::deserialize'for e in spans),'explicit decoder span missing'
    callrows=[]
    for kind in ['activity-query','certificate-error','fence-error','fence-poll']:
        for id,events in by.items():
            if kind=='activity-query':
                selected=[r for r in events if r[0]=='submit-certificate-admission']
                if not selected:continue
                assert [r[3]for r in selected]==[0,1,2]
                pairs=[(selected[0],selected[1])]
            elif kind=='certificate-error':
                selected=[r for r in events if r[0]=='submit-certificate']
                if not selected:continue
                assert [r[3]for r in selected]==list(range(13))
                pairs=[(selected[9],selected[10])]
            else:
                pairs=[];pending=None
                for r in events:
                    if r[0]==kind+'-begin':assert pending is None;pending=r
                    elif r[0]==kind+'-end':
                        assert pending is not None;pairs.append((pending,r));pending=None
                assert pending is None
            for a,b in pairs:
                assert a[1]<=b[1]
                owners=[o for o in base['rafs']+base['tasks']if o['start']<=a[1]<=b[1]<=o['end']]
                assert len(owners)==1
                start,end=a[1]*1000+offset,b[1]*1000+offset
                measured=partition([(start,end)],spans)
                callrows.append(dict(kind=kind,id=id,owner=owners[0]['id'],start=a[1],end=b[1],**measured))
    assert all(any(r['kind']==k for r in callrows)for k in ['activity-query','certificate-error','fence-error','fence-poll'])
    calls={}
    for kind in ['activity-query','certificate-error','fence-error','fence-poll']:
        values=[r for r in callrows if r['kind']==kind];intervals=[(r['start']*1000+offset,r['end']*1000+offset)for r in values]
        names=collections.defaultdict(float)
        for e in spans:
            clipped=parent.clip([(e['ts'],e['ts']+e['dur'])],lo,hi)
            names[e['name']]+=sum(parent.length(parent.clip(clipped,a,b))/1000 for a,b in parent.union(intervals))
        calls[kind]=dict(wall=parent.stats(r['totalMs']for r in values),union=partition(intervals,spans),
                        overlappingNamesInclusive=sorted([dict(name=k,ms=v)for k,v in names.items()if v>0],key=lambda r:-r['ms'])[:20])
    # Ready task queue starts after its requested0/4ms delay. Union avoids
    # counting one busy interval twice when multiple tasks were waiting.
    waits=[((r['queued']+r['delay'])*1000+offset,r['start']*1000+offset)for r in base['tasks']if r['queued']is not None and r['start']>=r['queued']+r['delay']]
    assert waits
    queue=partition(waits,spans);overlap={}
    for kind in calls:
        intervals=[(r['start']*1000+offset,r['end']*1000+offset)for r in callrows if r['kind']==kind]
        overlap[kind]=sum(parent.length(parent.clip(parent.union(waits),a,b))/1000 for a,b in parent.union(intervals))
    return dict(status='CURRENT_NATIVE_CALL_WALL_PARTITIONED',qualification='NOT_RUN',renderer=renderer,clockSpreadUs=base['markSpreadUs'],
        windowMs=base['windowMs'],calls=calls,callRows=callrows,readyTaskWaitUnion=queue,callOverlapWithReadyTaskWaitMs=overlap,
        taskBoundaryExclusions=base['taskExcluded'],nominallyEligibleWaits=len(waits),
        wholeWindow=partition([(lo,hi)],spans),cadenceSummary=base['summary'],traceSpanNames=dict(collections.Counter(e['name']for e in spans)),
        normalRetirements=raw['retirement']['checked'],
        limitations=['Complete renderer X spans only, exact two clock anchors; wall occupancy is not exclusive instructionCPU or hardwareGPU time.',
                    'Specific wait overlap indicates a measured synchronous client wait, not unique driver/GPU-service/hardware cause.',
                    'Task waits subtract only the requested0/4ms delay; this is nominal eligibility, not measured OS timer readiness.',
                    'Inclusive named spans overlap; only exclusive categories and interval unions may be summed.',
                    'One diagnostic window with scalar/tracing overhead; no counterfactual input or fullframe speedup.'])
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve().parent
    raw=read(folder/'result.json');seal=read(folder/'cadence-browser-result.json');trace=read(folder/'cadence-browser-trace.json')
    result=analyze(raw,seal,trace);controls=[]
    for name in ['missing-query-start','duplicate-query','wrong-query-order','foreign-query-owner','missing-certificate-end','overflow','missing-mark','offset-drift','foreign-mark-thread','missing-deserializer','bad-retirement','false-window-count']:
        r=copy.deepcopy(raw);s=copy.deepcopy(seal);t=copy.deepcopy(trace);rows=s['scalar']['rows']
        at=next(i for i,v in enumerate(rows)if v[0]=='submit-certificate-admission'and v[3]==0)
        if name=='missing-query-start':rows.pop(at)
        if name=='duplicate-query':rows.insert(at,copy.deepcopy(rows[at]))
        if name=='wrong-query-order':rows[at][3]=9
        if name=='foreign-query-owner':rows[at][2]=-1
        if name=='missing-certificate-end':rows.remove(next(v for v in rows if v[0]=='submit-certificate'and v[3]==12))
        if name=='overflow':s['scalar']['overflow']=1
        if name=='missing-mark':t['traceEvents']=[e for e in t['traceEvents']if e.get('name')!='n08-cadence-end']
        if name=='offset-drift':next(e for e in t['traceEvents']if e.get('name')=='n08-cadence-end')['ts']+=100
        if name=='foreign-mark-thread':next(e for e in t['traceEvents']if e.get('name')=='n08-cadence-end')['tid']+=1
        if name=='missing-deserializer':t['traceEvents']=[e for e in t['traceEvents']if e.get('name')!='SerializedScriptValueFactory::deserialize']
        if name=='bad-retirement':r['retirement']['checked']-=1
        if name=='false-window-count':r['measurement']['drawCallbacks']=4199
        try:analyze(r,s,t)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    synthetic=[dict(name=n,ts=a,dur=b-a)for n,a,b in [('FunctionCall',0,10),('SerializedScriptValueFactory::deserialize',2,8),('MinorGC',3,5),('ImplementationBase::WaitForCmd',7,10)]]
    p=partition([(0,10)],synthetic)['exclusiveMs']
    assert p['gc']==.002 and p['deserialize']==.004 and p['gpu-client-sync-wait']==.002 and p['script-enclosure-not-self']==.002
    result['negativeControls']=controls;result['syntheticNestedUnion']='PASS'
    paths=[folder/n for n in ['result.json','cadence-browser-result.json','cadence-browser-trace.json','cadence-browser-config.json']]+[helper,Path(__file__).resolve(),Path('docs/development/contracts/N08-NATIVE-CALL-TASK-ATTRIBUTION.json').resolve()]
    result['hashes']={str(p):parent.sha(p)for p in paths}
    out=folder/'native-call-task-attribution-analysis.json'
    with out.open('x',encoding='utf-8')as f:json.dump(result,f,indent=2);f.write('\n')
    print(json.dumps(dict(path=str(out),calls=result['calls'],readyTaskWaitUnion=result['readyTaskWaitUnion'],callOverlapWithReadyTaskWaitMs=result['callOverlapWithReadyTaskWaitMs'],negativeControls=len(controls))))
