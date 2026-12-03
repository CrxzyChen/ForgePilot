"""Align native cache tasks, application polls and GPU flows without inventing GPU timestamps."""
import collections, copy, hashlib, json, math, pathlib, statistics, sys
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
def stats(v):
    a=sorted(v)
    return dict(samples=len(a),mean=statistics.mean(a),p50=statistics.median(a),p95=a[math.ceil(.95*len(a))-1],maximum=a[-1]) if a else dict(samples=0)
def one(a):
    assert len(a)==1,len(a)
    return a[0]
def union_length(a):
    merged=[]
    for lo,hi in sorted(a):
        assert lo<=hi
        if merged and lo<=merged[-1][1]:merged[-1][1]=max(hi,merged[-1][1])
        else:merged.append([lo,hi])
    return sum(hi-lo for lo,hi in merged)
def analyze(raw,trace,seal):
    assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
    rows=raw['presentationInputTrace']['rows'];assert raw['presentationInputTrace']['overflow']==0 and len(rows)<=32768
    assert seal['status']=='SEALED' and not seal['dataLossOccurred'] and 0<seal['bytes']<=33554432
    assert seal['markers']['inputs']==8 and len(seal['usage'])<=64 and all(0<=x['percentFull']<.95 for x in seal['usage'])
    ev=trace['traceEvents'];marks=[e for e in ev if e.get('cat')=='blink.user_timing' and e.get('name','').startswith('n08-')]
    assert len(marks)==len(set(e['name'] for e in marks))==len(seal['markers']['names'])<=4096
    assert set(e['name'] for e in marks)==set(seal['markers']['names'])
    first=one([e for e in marks if e['name']=='n08-service-start']);last=one([e for e in marks if e['name']=='n08-service-end'])
    renderer=(first['pid'],first['tid']);lo,hi=first['ts'],last['ts'];assert lo<hi
    assert one([e for e in ev if e.get('name')=='thread_name' and (e['pid'],e['tid'])==renderer])['args']['name']=='CrRendererMain'
    offsets=[];mapped=set();inputs=set()
    for e in marks:
        assert (e['pid'],e['tid'])==renderer
        data=e['args']['data'];detail=json.loads(data['detail']);t=data['startTime'];assert math.isfinite(t) and math.isfinite(e['ts'])
        offsets.append(e['ts']-1000*t)
        if e['name'].startswith('n08-fence-row:'):
            i=int(e['name'].split(':')[1]);r=rows[i];assert detail==dict(row=i,kind=r[0],fence=r[2],value=r[3]) and abs(t-r[1])<1e-5;mapped.add(i)
        elif e['name'].startswith('n08-input-start:'):
            seq=int(e['name'].split(':')[1]);assert 1<=seq<=8 and detail==dict(inputSequence=seq)
            assert raw['inputs'][seq-1]['ack']['inputSequence']==seq and abs(t-raw['inputRendererTimes'][seq-1]['started'])<1e-5;inputs.add(seq)
    assert inputs==set(range(1,9)) and mapped==set(range(seal['markers']['firstRow'],seal['markers']['lastRow']+1))
    assert max(offsets)-min(offsets)<=2;offset=statistics.median(offsets)
    scalar_time=lambda r:r[1]*1000+offset
    thread=[e for e in ev if (e.get('pid'),e.get('tid'))==renderer]
    native=[e for e in thread if e.get('name')=='ThreadControllerImpl::RunTask' and e.get('args',{}).get('src_file','').endswith('/webgl_sync.cc') and lo<=e['ts']<=hi]
    assert native and all(e['ph'] in ['X','I'] and e['args']['src_func']=='ScheduleAllowCacheUpdate' and e.get('dur',0)>=0 for e in native)
    fences=[]
    for r in rows:
        if r[0]!=1:continue
        completed=[x for x in rows if x[0]==4 and x[2]==r[2]];assert len(completed)<=1
        if not completed:continue
        a,b=scalar_time(r),scalar_time(completed[0])
        if not lo<=a<=b<=hi:continue
        polls=[x for x in rows if x[0]==2 and x[2]==r[2]];assert polls and polls[-1][3] in [37146,37148] and all(x[3]==37147 for x in polls[:-1])
        fences.append(dict(id=r[2],role=r[3],start=a,end=b,polls=polls))
    assert fences and all(a['end']<=b['start']+110 for a,b in zip(fences,fences[1:]))
    unknown=[];associations=collections.defaultdict(list)
    for task in native:
        matches=[f for f in fences if f['start']<=task['ts']<=f['end']]
        if len(matches)==1:associations[matches[0]['id']].append(task)
        else:unknown.append(dict(at=task['ts'],matches=[f['id'] for f in matches]))
    busy=[(e['ts'],e['ts']+e['dur']) for e in thread if e['ph']=='X' and e.get('name')=='ThreadControllerImpl::RunTask']
    def overlap(a,b):return union_length((max(a,s),min(b,t)) for s,t in busy if s<b and t>a)/1000
    output=[];segments=[]
    for f in fences:
        cs=sorted(associations[f['id']],key=lambda e:e['ts']);assert cs
        cursor=f['start'];cache_ms=permitted_ms=cache_busy=permitted_busy=0.
        for c in cs:
            ce=c['ts']+c.get('dur',0)
            assert cursor<=ce+110
            ce=max(cursor,ce)
            p=next(x for x in f['polls'] if scalar_time(x)>=ce)
            pt=max(ce,scalar_time(p));assert pt<=f['end']+110
            cache_ms+=(ce-cursor)/1000;permitted_ms+=(pt-ce)/1000
            cache_busy+=overlap(cursor,ce);permitted_busy+=overlap(ce,pt)
            segments.append(dict(fence=f['id'],role=f['role'],cacheTaskEnd=ce,observedPollAt=pt,status=p[3],cacheWaitMs=(ce-cursor)/1000,permissionToPollMs=(pt-ce)/1000))
            cursor=pt
        validation=(f['end']-cursor)/1000;assert validation>=-.11
        total=(f['end']-f['start'])/1000
        assert abs(cache_ms+permitted_ms+validation-total)<1e-5
        output.append(dict(id=f['id'],role=f['role'],totalMs=total,cacheTaskWaitMs=cache_ms,permissionToPollMs=permitted_ms,validationMs=validation,cacheWaitObservedTaskMs=cache_busy,permissionWaitObservedTaskMs=permitted_busy,cacheTasks=len(cs),polls=len(f['polls'])))
    flows={}
    for name in ['GpuChannel::Flush','Scheduler::ScheduleTask','CommandBuffer::Flush']:
        starts={};ends={}
        for e in ev:
            if e.get('name')!=name or e['ph'] not in ['s','f']:continue
            key=json.dumps([e['cat'],e.get('id'),e.get('id2'),e['pid'] if 'local' in e.get('id2',{}) else 0],sort_keys=True)
            target=starts if e['ph']=='s' else ends;assert key not in target;target[key]=e
        paired=[];boundary=0
        for k in set(starts)|set(ends):
            a,b=starts.get(k),ends.get(k)
            if a is None or b is None:
                e=a or b;assert e['ts']<lo or e['ts']>hi;boundary+=1;continue
            assert a['ts']<=b['ts']
            if lo<=a['ts']<=b['ts']<=hi:paired.append((b['ts']-a['ts'])/1000)
        assert paired;flows[name]=dict(wallMs=stats(paired),boundary=boundary)
    kinds=['totalMs','cacheTaskWaitMs','permissionToPollMs','validationMs','cacheWaitObservedTaskMs','permissionWaitObservedTaskMs']
    return dict(events=len(ev),marks=len(marks),windowMs=(hi-lo)/1000,clock=dict(offsetUs=offset,spreadUs=max(offsets)-min(offsets)),renderer=dict(pid=renderer[0],tid=renderer[1]),nativeTasks=len(native),unassociatedNativeTasks=unknown,
        animation={k:stats(x[k] for x in output if x['role']==0) for k in kinds},main={k:stats(x[k] for x in output if x['role']==1) for k in kinds},fences=output,segments=segments,flows=flows)

p=pathlib.Path(sys.argv[1]).resolve();raw=read(p);tp=p.parent/'gpu-service-trace.json';sp=p.parent/'gpu-service-result.json';trace=read(tp);seal=read(sp)
result=analyze(raw,trace,seal);negative=[]
def mark(t):return next(e for e in t['traceEvents'] if e.get('name','').startswith('n08-fence-row:'))
for name,mutate in [
    ('missing-mark',lambda r,t,s:t['traceEvents'].remove(mark(t))),
    ('duplicate-mark',lambda r,t,s:t['traceEvents'].append(copy.deepcopy(mark(t)))),
    ('wrong-clock',lambda r,t,s:mark(t).__setitem__('ts',0)),
    ('wrong-thread',lambda r,t,s:mark(t).__setitem__('tid',0)),
    ('wrong-row',lambda r,t,s:mark(t)['args']['data'].__setitem__('detail','{}')),
    ('lost-data',lambda r,t,s:s.__setitem__('dataLossOccurred',True)),
    ('overflow',lambda r,t,s:r['presentationInputTrace'].__setitem__('overflow',1)),
    ('wrong-input-count',lambda r,t,s:s['markers'].__setitem__('inputs',20)),
    ('missing-native-tasks',lambda r,t,s:t.__setitem__('traceEvents',[e for e in t['traceEvents'] if not e.get('args',{}).get('src_file','').endswith('/webgl_sync.cc')])),
]:
    r,t,s=copy.deepcopy(raw),copy.deepcopy(trace),copy.deepcopy(seal);mutate(r,t,s)
    try:analyze(r,t,s)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
record=dict(identity='n08-fence-callback-analysis/1',status='NATIVE_CACHE_TASKS_AND_POLL_INTERVALS_VALIDATED',qualification='NOT_RUN',**result,negativeControls=negative,
    limitations=['First8input diagnostic only; native cache-task mapping uses unique temporal containment and single outstanding app fence, not an exposed Chromium query ID.',
        'Cache permission is NOT hardware completion. Permission-to-poll includes application pacing, task backlog and possibly remaining GPU/driver work. Unobserved hardware readiness cannot be subtracted.',
        'Cache wait is bracketed by after-flush/after-poll application marks, quantized to0.1ms. Scalar/native boundary tolerance0.11ms; Chrome marker clock spread limited to2us.',
        'GPU flows are exact trace-ID wall intervals across all contexts, not per-fence driver time. Nested task overlap is unioned; it is not OS CPU time or idle.',
        'Trace instrumentation changes timing. Original120input budget remains separate; no physical scanout or driver kernel event is measured.'],
    hashes={str(f.resolve()):sha(f) for f in [p,tp,sp,p.parent/'gpu-service-config.json',pathlib.Path(__file__),pathlib.Path('docs/development/contracts/N08-FENCE-CALLBACK-TRACE.json')]})
out=p.parent/'fence-callback-analysis.json';assert not out.exists();out.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8')
print(json.dumps({k:record[k] for k in ['status','windowMs','nativeTasks','unassociatedNativeTasks','main','animation','flows','negativeControls']}))
