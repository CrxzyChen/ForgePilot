"""Cross-partition CPU sample weights by simultaneous native/browser spans.

This is measured scope overlap, never native instruction-level attribution.
"""
import collections, copy, hashlib, json, math, pathlib, sys

def read(p): return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
def union(rows):
    out=[]
    for lo,hi in sorted(rows):
        assert math.isfinite(lo) and math.isfinite(hi) and lo<=hi
        if lo==hi: continue
        if out and lo<=out[-1][1]: out[-1][1]=max(hi,out[-1][1])
        else: out.append([lo,hi])
    return out
def intersect(a,b):
    out=[];i=j=0
    while i<len(a) and j<len(b):
        lo=max(a[i][0],b[j][0]);hi=min(a[i][1],b[j][1])
        if lo<hi: out.append([lo,hi])
        if a[i][1]<b[j][1]: i+=1
        else: j+=1
    return out
def category(e):
    n=e['name']
    if n in ('MinorGC','MajorGC') or n.startswith('V8.GC') or (n=='ThreadControllerImpl::RunTask' and any(s in e.get('args',{}).get('src_file','') for s in ('cppgc','v8/src/heap/'))): return 0,'gc'
    if n=='SerializedScriptValueFactory::deserialize': return 1,'deserialize_excluding_gc'
    if n in ('ImplementationBase::WaitForCmd','CommandBufferHelper::Finish','CommandBufferProxyImpl::WaitForGetOffset'): return 2,'gpu_client_synchronous_wait'
    if n=='measured-message-data-getter': return 3,'message_getter_residual'
    if n.startswith(('GLES2','WebGL','CommandBuffer','RasterImplementation')): return 4,'gpu_client_other'
    if n in ('Layerize','Layout','Paint','PrePaint','UpdateLayoutTree','HitTest'): return 5,'browser_layout_paint'
    if n=='FunctionCall': return 6,'callback_residual_not_native_self'
    if n in ('ThreadControllerImpl::RunTask','SimpleWatcher::OnHandleReady','Receive mojo message','Receive mojo reply'): return 8,'dispatch_residual'
    return 7,'browser_other_scope'
def partition(windows,spans):
    windows=union(windows);edges=[]
    for i,e in enumerate(spans):
        for lo,hi in intersect(windows,[[e['ts'],e['ts']+e['dur']]]): edges.extend([(lo,1,i),(hi,-1,i)])
    for i,(lo,hi) in enumerate(windows): edges.extend([(lo,1,-i-1),(hi,-1,-i-1)])
    active=set();inside=set();previous=None;counts=collections.defaultdict(float);details=collections.defaultdict(float)
    for at,mode,i in sorted(edges):
        if previous is not None and previous<at and inside:
            if active:
                e=spans[min(active,key=lambda j:(category(spans[j])[0],spans[j]['dur'],-spans[j]['ts'],j))]
                label=category(e)[1];name=e['name']
            else: label=name='untraced_not_assumed_idle'
            counts[label]+=(at-previous)/1000;details[(label,name)]+=(at-previous)/1000
        target=inside if i<0 else active
        if mode==1: target.add(i)
        else: target.remove(i)
        previous=at
    total=sum(hi-lo for lo,hi in windows)/1000
    assert abs(sum(counts.values())-total)<.00001
    return dict(totalMs=total,exclusiveMs=dict(counts),details=[dict(category=k[0],event=k[1],ms=v) for k,v in sorted(details.items(),key=lambda r:-r[1])])
def sample_windows(cpu,brackets):
    assert brackets['start'][0]<=cpu['startTime']<=brackets['start'][1] and brackets['end'][0]<=cpu['endTime']<=brackets['end'][1]
    nodes={n['id']:n for n in cpu['nodes']};assert len(nodes)==len(cpu['nodes'])
    assert 0<len(cpu['samples'])<=30000 and len(cpu['samples'])==len(cpu['timeDeltas'])
    assert all(n in nodes for n in cpu['samples']) and all(math.isfinite(d) for d in cpu['timeDeltas'])
    result=collections.defaultdict(list);anomalies=[];cursor=high=cpu['startTime']
    for i,(node,delta) in enumerate(zip(cpu['samples'],cpu['timeDeltas'])):
        at=cursor+delta;assert cpu['startTime']<=at<=cpu['endTime']
        if at<cursor or cursor<high: anomalies.append(dict(index=i,deltaUs=delta,fromUs=cursor,toUs=at,highWater=high))
        elif at>cursor:
            name=nodes[node]['callFrame']['functionName']
            label='program' if name=='(program)' else 'gc_sample' if name=='(garbage collector)' else 'idle_sample' if name=='(idle)' else 'observer_mark' if name=='mark' else 'other_sample'
            result[label].append([cursor,at])
        high=max(high,at);cursor=at
    return {k:union(v) for k,v in result.items()},anomalies
def spans_for(trace,renderer,start,end,reads):
    thread=[e for e in trace['traceEvents'] if (e.get('pid'),e.get('tid'))==(renderer['pid'],renderer['tid'])]
    def marker(name):
        es=[e for e in thread if e['name']==name];assert len(es)==1;return es[0]['ts']
    assert marker('n08-service-start')==start and marker('n08-service-end')==end
    spans=[e for e in thread if e.get('ph')=='X' and e.get('dur',0)>0 and e['ts']<end and e['ts']+e['dur']>start]
    assert any(e['name']=='SerializedScriptValueFactory::deserialize' for e in spans),'MISSING_DESERIALIZER_EVENTS_NOT_ZERO'
    for r in reads:
        lo=marker('native-data-start:'+str(r['index']));hi=marker('native-data-end:'+str(r['index']))
        assert start<=lo<=hi<=end and abs((hi-lo)/1000-r['ms'])<.002
        spans.append(dict(name='measured-message-data-getter',ts=lo,dur=hi-lo))
    brackets=dict(start=[marker('cache-cpu-start-before'),marker('cache-cpu-start-after')],end=[marker('cache-cpu-stop-before'),marker('cache-cpu-stop-after')])
    return spans,brackets

folder=pathlib.Path(sys.argv[1]).resolve();gate_path=pathlib.Path(sys.argv[2]).resolve();hashes={}
def bound(p):
    p=pathlib.Path(p).resolve();r=read(p);hashes[str(p)]=sha(p)
    for k,h in r.get('hashes',{}).items(): assert sha(k)==h,k;hashes[k]=h
    return r
raw=bound(folder/'result.json');gate=bound(gate_path);fence=bound(folder/'fence-callback-analysis.json');native=bound(folder/'native-message-tasks-analysis.json');mapped=bound(folder/'cache-task-cpu-analysis.json');trace=bound(folder/'gpu-service-trace.json');cpu=bound(folder/'cache-task.cpuprofile')
assert gate['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
for name in ('result.json','gpu-service-trace.json','cache-task.cpuprofile'): assert gate['artifactHashes'][str(folder/name)]==sha(folder/name)
assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
start,end=native['completeWindow'];spans,brackets=spans_for(trace,fence['renderer'],start,end,native['reads'])
windows,anomalies=sample_windows(cpu,brackets)
assert len(anomalies)==len(mapped['timestampAnomalies'])
waits=union([[s['cacheTaskEnd']-s['cacheWaitMs']*1000,s['cacheTaskEnd']] for s in fence['segments']])
groups={name:partition(intersect(ws,waits),spans) for name,ws in windows.items()}
assert abs(sum(g['totalMs'] for g in groups.values())-mapped['sampledCacheWaitMs'])<.00001
program=next(r['cacheSelfMs'] for r in mapped['groupedSelf'] if r['source']=='(program)')
assert abs(groups['program']['totalMs']-program)<.00001
negative=[]
for name,edit in [('bad-clock',lambda c:c.__setitem__('startTime',0)),('foreign-node',lambda c:c['samples'].__setitem__(0,-1)),('missing-delta',lambda c:c['timeDeltas'].pop()),('timestamp-before-start',lambda c:c['timeDeltas'].__setitem__(0,-1))]:
    c=copy.deepcopy(cpu);edit(c)
    try: sample_windows(c,brackets)
    except AssertionError: negative.append(name)
    else: raise AssertionError(name)
for name,edit in [('missing-deserialize',lambda t:t.__setitem__('traceEvents',[e for e in t['traceEvents'] if e['name']!='SerializedScriptValueFactory::deserialize'])),('foreign-thread',lambda t:t.__setitem__('traceEvents',[dict(e,tid=-1) for e in t['traceEvents']])),('missing-getter',lambda t:t.__setitem__('traceEvents',[e for e in t['traceEvents'] if e['name']!='native-data-start:0']))]:
    t=copy.deepcopy(trace);edit(t)
    try: spans_for(t,fence['renderer'],start,end,native['reads'])
    except AssertionError: negative.append(name)
    else: raise AssertionError(name)
synthetic=[dict(name=n,ts=a,dur=b-a) for n,a,b in [('FunctionCall',0,10),('SerializedScriptValueFactory::deserialize',2,8),('MinorGC',3,5)]]
assert partition([[0,10]],synthetic)['exclusiveMs']==dict(callback_residual_not_native_self=.004,deserialize_excluding_gc=.004,gc=.002)
assert intersect([[0,2],[3,5]],[[1,4]])==[[1,2],[3,4]] and union([[1,3],[2,4]])==[[1,4]]
assert partition([[1,2]],[])['exclusiveMs']==dict(untraced_not_assumed_idle=.001)
hashes[str(pathlib.Path(__file__).resolve())]=sha(__file__)
contract=pathlib.Path('docs/development/contracts/N08-NATIVE-EXECUTION-CPU.json').resolve();bound(contract)
record=dict(identity='n08-native-execution-cpu-analysis/1',status='SAME_CLOCK_SAMPLED_PROGRAM_SCOPES_PARTITIONED',qualification='NOT_RUN',renderer=fence['renderer'],windowUs=[start,end],brackets=brackets,groups=groups,cacheWait=partition(waits,spans),window=partition([[start,end]],spans),samples=len(cpu['samples']),anomalies=anomalies,unattributedProfileMs=mapped['unattributedProfileMs'],excludedFences=fence['excludedFences'],unassociatedNativeTasks=fence['unassociatedNativeTasks'],negativeControls=negative,checks=['nested-gc-subtracted-from-decode','sample-wait-intersection','union-no-double-count','untraced-is-unknown'],retirement=raw['retirement'],input=raw['measurement']['input'],limitations=['Program sample intervals are estimated CPU profiler weights, cross-classified by trace wall scopes; not exact native instruction time or counterfactual savings.','GC/deserialization/GPU/browser scopes are exclusive by documented priority. Uninstrumented work within FunctionCall remains residual.','Negative timestamp and overlapping recovery intervals are excluded identically to source-mapped analysis; gaps and ambiguous fences remain explicit.','Eight input detailed diagnostic plus full120scalar inputs; profiler and observers alter timing. Ordinary budget and physical flicker qualification remain separate.'],hashes=hashes)
out=folder/'native-execution-cpu-analysis.json'
with out.open('x',encoding='utf8') as f: json.dump(record,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),samples=record['samples'],program=groups['program'],cache=record['cacheWait'],negativeControls=len(negative))))
