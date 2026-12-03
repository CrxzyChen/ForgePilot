"""Associate real Chromium WebGL cache-permission tasks with complete app fences."""
from pathlib import Path
import collections,copy,importlib.util,json,sys
helper=Path('scripts/engine-product/analyze-native-call-task-attribution.py').resolve()
spec=importlib.util.spec_from_file_location('native_calls',helper);calls=importlib.util.module_from_spec(spec);spec.loader.exec_module(calls)
def analyze(raw,seal,trace):
    base=calls.analyze(raw,seal,trace);renderer=tuple(base['renderer']);rows=seal['scalar']['rows']
    anchor=next(e for e in trace['traceEvents']if e.get('name')=='n08-cadence-start')
    offset=anchor['ts']-seal['scalar']['marks'][0]['at']*1000;time=lambda r:r[1]*1000+offset
    lo,hi=[m['at']*1000+offset for m in seal['scalar']['marks']]
    thread=[e for e in trace['traceEvents']if(e.get('pid'),e.get('tid'))==renderer]
    native=[e for e in thread if e.get('name')=='ThreadControllerImpl::RunTask'and e.get('args',{}).get('src_file','').replace('\\','/').endswith('/webgl_sync.cc')and lo<=e['ts']<=hi]
    assert native and all(e['ph']in ['X','I']and e['args']['src_func']=='ScheduleAllowCacheUpdate'and e.get('dur',0)>=0 for e in native)
    spans=[e for e in thread if e.get('ph')=='X'and e.get('dur',0)>0 and e['ts']<hi and e['ts']+e['dur']>lo]
    by=collections.defaultdict(list)
    for r in rows:by[r[2]].append(r)
    fences=[];excluded=[]
    for id,events in by.items():
        submit=[r for r in events if r[0]=='fence-submit'];polls=[r for r in events if r[0]=='fence-poll-end']
        if not submit and not polls:continue
        assert len(submit)<=1
        if submit:assert submit[0][3]in [0,1]
        if not submit or not polls or polls[-1][3]==37147:
            excluded.append(dict(id=id,reason='trace-boundary-incomplete',submitted=bool(submit)));continue
        assert polls[-1][3]in [37146,37148]and all(p[3]==37147 for p in polls[:-1])
        a,b=time(submit[0]),time(polls[-1]);assert lo<=a<=b<=hi
        fences.append(dict(id=id,role=submit[0][3],start=a,end=b,polls=polls))
    assert fences
    associated=collections.defaultdict(list);unassociated=[]
    for n in native:
        matches=[f for f in fences if f['start']<=n['ts']<=f['end']+110]
        if len(matches)==1:associated[matches[0]['id']].append(n)
        else:unassociated.append(dict(at=n['ts'],matches=[f['id']for f in matches],source=n['args']))
    segments=[];finished=[];clamps=0
    for f in fences:
        tasks=sorted(associated[f['id']],key=lambda e:e['ts'])
        if not tasks:excluded.append(dict(id=f['id'],reason='no-unique-native-task',role=f['role']));continue
        cursor=f['start'];cache=permission=0
        for n in tasks:
            end=n['ts']+n.get('dur',0);assert cursor-110<=end<=f['end']+110
            bounded=min(f['end'],max(cursor,end));clamps+=bounded!=end
            available=[p for p in f['polls']if time(p)+110>=bounded]
            assert available
            poll=min(f['end'],max(bounded,time(available[0])))
            segments.append(dict(fence=f['id'],role=f['role'],start=cursor,end=bounded,nativeTaskStart=n['ts'],nativeTaskEnd=end,pollAt=poll,
                                 cacheWaitMs=(bounded-cursor)/1000,permissionToPollMs=(poll-bounded)/1000))
            cache+=(bounded-cursor)/1000;permission+=(poll-bounded)/1000;cursor=poll
        tail=(f['end']-cursor)/1000;assert tail>=0
        assert abs(cache+permission+tail-(f['end']-f['start'])/1000)<1e-7
        finished.append(dict(id=f['id'],role=f['role'],totalMs=(f['end']-f['start'])/1000,cacheWaitMs=cache,permissionToPollMs=permission,tailMs=tail,nativeTasks=len(tasks)))
    assert len(finished)>=20
    intervals=calls.parent.union((s['start'],s['end'])for s in segments)
    partition=calls.partition(intervals,spans);overlap={}
    for kind in base['calls']:
        cs=calls.parent.union((r['start']*1000+offset,r['end']*1000+offset)for r in base['callRows']if r['kind']==kind)
        overlap[kind]=sum(calls.parent.length(calls.parent.clip(intervals,a,b))/1000 for a,b in cs)
    callbacks=[]
    for e in spans:
        if e['name']!='FunctionCall':continue
        occupied=calls.parent.length(calls.parent.clip(intervals,e['ts'],e['ts']+e['dur']))/1000
        if occupied>0:callbacks.append(dict(start=e['ts'],wallOverlapMs=occupied,data=e.get('args',{}).get('data',{})))
    return dict(status='CURRENT_NATIVE_CACHE_PERMISSION_TASK_WAITS_PARTITIONED',qualification='NOT_RUN',
        renderer=renderer,completeFences=len(fences),associatedFences=len(finished),nativeTasks=len(native),unassociatedNativeTasks=unassociated,
        excludedFences=excluded,boundaryClamps=clamps,quantizationToleranceUs=110,segments=segments,fences=finished,
        byRole={name:{key:calls.parent.stats(f[key]for f in finished if f['role']==role)for key in ['totalMs','cacheWaitMs','permissionToPollMs','tailMs']}for role,name in [(0,'animation'),(1,'main')]},
        cacheWaitUnion=partition,nativeCallOverlapWithCacheWaitMs=overlap,callbackEnclosuresInclusive=sorted(callbacks,key=lambda r:-r['wallOverlapMs'])[:30],
        callWall=base['calls'],
        limitations=['Chromium source identity is measured; fence association is unique temporal containment, not a query ID exposed by Chrome.',
                    'Cache permission is not hardware completion. After-cache polling intervals may include driver/GPU work and app scheduling.',
                    'Scalar/native boundary quantization tolerance110us is retained; every clamp and unmatched/ambiguous task is reported.',
                    'Callback enclosures overlap and include uninstrumented native work; do not sum or call them nativeCPU.',
                    'All results come from the same trace-marked diagnostic window, not ordinary input qualification.'])
if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve().parent;read=calls.read
    raw=read(folder/'result.json');seal=read(folder/'cadence-browser-result.json');trace=read(folder/'cadence-browser-trace.json')
    result=analyze(raw,seal,trace);controls=[]
    for name in ['missing-native-task','foreign-native-thread','wrong-native-function','invalid-fence-role']:
        r=copy.deepcopy(raw);s=copy.deepcopy(seal);t=copy.deepcopy(trace)
        native=[e for e in t['traceEvents']if e.get('name')=='ThreadControllerImpl::RunTask'and e.get('args',{}).get('src_file','').endswith('/webgl_sync.cc')]
        if name=='missing-native-task':t['traceEvents']=[e for e in t['traceEvents']if e not in native]
        if name=='foreign-native-thread':
            for e in native:e['tid']=-1
        if name=='wrong-native-function':
            for e in native:e['args']['src_func']='unrelated'
        if name=='invalid-fence-role':next(e for e in s['scalar']['rows']if e[0]=='fence-submit')[3]=9
        try:analyze(r,s,t)
        except AssertionError:controls.append(name)
        else:raise AssertionError(name)
    result['negativeControls']=controls
    paths=[folder/n for n in ['result.json','cadence-browser-result.json','cadence-browser-trace.json','native-call-task-attribution-analysis.json']]+[helper,Path(__file__).resolve(),Path('docs/development/contracts/N08-NATIVE-CACHE-TASK-SCOPES.json').resolve()]
    result['hashes']={str(p):calls.parent.sha(p)for p in paths}
    out=folder/'native-cache-task-scopes-analysis.json'
    with out.open('x',encoding='utf-8')as f:json.dump(result,f,indent=2);f.write('\n')
    print(json.dumps({k:v for k,v in result.items()if k not in ['hashes','segments','fences','callbackEnclosuresInclusive','callWall']}))
