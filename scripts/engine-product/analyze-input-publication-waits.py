"""Exact same-input, disjoint publication intervals; GPU time remains unknown."""
import copy,hashlib,json,math,pathlib,subprocess,sys,shutil,tempfile
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
raw_path=pathlib.Path(sys.argv[1]).resolve();raw=read(raw_path)


def validate(r):
    ev=r['presentationInputTrace']['rows']
    assert r['status']=='PASS' and r['presentationInputTrace']['overflow']==0 and 0<len(ev)<=32768
    assert all(len(e)==5 and e[0] in list(range(1,22))+[25,26] and all(isinstance(v,(int,float)) and math.isfinite(v) for v in e) for e in ev)
    assert all(a[1]<=b[1] for a,b in zip(ev,ev[1:]))
    candidates=[];active=None;initial=[]
    for i,(k,t,_id,tick,extra) in enumerate(ev):
        if k==11:
            assert active is None;active=dict(tick=tick,start=t,startIndex=i)
        elif k in [25,26,14]:
            if active is None:
                assert not candidates
                initial.append(ev[i]);continue
            assert active['tick']==tick
            if k==25:
                assert 'ready' not in active;active['ready']=t
            elif k==26:
                assert 'ready' in active and 'draw' not in active;active['draw']=t
            else:
                assert 'ready' in active and 'draw' in active
                assert active['start']<=active['ready']<=active['draw']<=t
                active.update(published=t,endIndex=i);candidates.append(active);active=None
    assert candidates and len(r['inputs'])==len(r['inputRendererTimes'])==120
    fences=[]
    for i,e in enumerate(ev):
        if e[0]!=1:continue
        polls=[x for x in ev[i+1:] if x[0]==2 and x[2]==e[2]]
        assert all(x[3] in [37146,37147,37148] for x in polls)
        ready=[x for x in polls if x[3] in [37146,37148]]
        assert len(ready)<=1
        validated=[x for x in ev[i+1:] if x[0]==4 and x[2]==e[2]]
        assert len(validated)==len(ready)
        fences.append(dict(id=e[2],role=e[3],start=e[1],ready=ready[0][1] if ready else None,
            validated=validated[0][1] if ready else None,lastPending=max([e[1]]+[x[1] for x in polls if x[3]==37147])))
    cohort=[]
    for inp in r['inputs']:
        commits=[e for e in ev if e[0]==9 and e[4]==inp['ack']['inputSequence']];assert len(commits)==1
        commit=commits[0];target=next(c for c in candidates if c['published']>=commit[1] and c['tick']>=commit[3]);assert target['start']>=commit[1]
        start,ready,draw,pub=(target[k] for k in ['start','ready','draw','published'])
        older=[(c['start'],c['published']) for c in candidates if c['tick']<commit[3] and c['published']>=commit[1] and c['published']<pub]
        initial_pub=[e for e in initial if e[0]==14 and e[3]<commit[3]]
        if initial_pub:older.append((ev[0][1],initial_pub[-1][1]))
        main=[(f['start'],f['validated'] if f['validated'] is not None else ev[-1][1]) for f in fences if f['role']==1]
        # Split at every state transition. Priority removes the tiny fence/publish overlap.
        points=sorted({commit[1],start}|{max(commit[1],min(start,x)) for pair in older+main for x in pair})
        split=dict(oldCandidateMs=0.,mainFenceObservedMs=0.,queueOrUnobservedMs=0.)
        for a,b in zip(points,points[1:]):
            middle=(a+b)/2
            key='oldCandidateMs' if any(s<=middle<t for s,t in older) else 'mainFenceObservedMs' if any(s<=middle<t for s,t in main) else 'queueOrUnobservedMs'
            split[key]+=b-a
        fs=[f for f in fences if f['role']==0 and start<=f['start']<=ready]
        assert len(fs)<=1
        phases=dict(beforeAnimationSubmitMs=0.,animationObservedWaitMs=0.,afterAnimationReadyMs=0.,noAnimationPrepareMs=0.)
        bracket=None
        if fs:
            f=fs[0];assert start<=f['start']<=f['ready']<=f['validated']<=ready
            phases.update(beforeAnimationSubmitMs=f['start']-start,animationObservedWaitMs=f['ready']-f['start'],afterAnimationReadyMs=ready-f['ready'])
            bracket=f['ready']-f['lastPending']
        else:phases['noAnimationPrepareMs']=ready-start
        phases.update(readyToDrawMs=draw-ready,drawToPublicationMs=pub-draw)
        assert abs(sum(split.values())+sum(phases.values())-(pub-commit[1]))<1e-5
        cohort.append(dict(index=inp['index'],inputSequence=inp['ack']['inputSequence'],commitTick=commit[3],publishedTick=target['tick'],
            commitAt=commit[1],candidateStartAt=start,drawReadyAt=ready,drawAt=draw,publishedAt=pub,
            totalMs=pub-commit[1],commitToStartMs=start-commit[1],beforeStart=split,phases=phases,animationFence=bool(fs),
            animationReadinessUncertaintyMs=bracket,upperBoundMs=inp['upperBoundMs']))
    return cohort,candidates


cohort,candidates=validate(raw);negative=[]
def boundary(r,kind):
    target=candidates[2]
    return next(e for e in r['presentationInputTrace']['rows'] if e[0]==kind and target['start']<=e[1]<=target['published'] and e[3]==target['tick'])
for name,mutate in [
 ('missing-ready',lambda r:r['presentationInputTrace']['rows'].remove(boundary(r,25))),
 ('missing-draw',lambda r:r['presentationInputTrace']['rows'].remove(boundary(r,26))),
 ('wrong-ready-tick',lambda r:boundary(r,25).__setitem__(3,-1)),
 ('reversed-draw-time',lambda r:boundary(r,26).__setitem__(1,-1)),
 ('unknown-event',lambda r:r['presentationInputTrace']['rows'][1].__setitem__(0,99)),
 ('nonfinite-time',lambda r:r['presentationInputTrace']['rows'][1].__setitem__(1,float('nan'))),
 ('overflow',lambda r:r['presentationInputTrace'].__setitem__('overflow',1)),
 ('wrong-input-sequence',lambda r:r['inputs'][2]['ack'].__setitem__('inputSequence',999999)),
]:
    r=copy.deepcopy(raw);mutate(r)
    try:validate(r)
    except (AssertionError,StopIteration):negative.append(name)
    else:raise AssertionError(name)

# Keep all original120input, PNG, sequence, ledger, retirement and queue checks.
folder=pathlib.Path(tempfile.mkdtemp(prefix='publication-wait-original-projection-',dir=raw_path.parent))
projected=copy.deepcopy(raw);projected['presentationInputTrace']['rows']=[e for e in projected['presentationInputTrace']['rows'] if e[0]<=21]
projected['diagnosticTraceProjection']=dict(source=str(raw_path),sha256=sha(raw_path),removedKinds=[25,26])
projection=folder/'result.json';projection.write_text(json.dumps(projected)+'\n',encoding='utf8')
for name in ['ledger.json','input-host-stages.json','startup.json']:
    shutil.copyfile(raw_path.parent/name,folder/name)
queue_source=pathlib.Path('scripts/engine-product/analyze-current-presentation-queue.py').resolve()
queue_code=queue_source.read_text(encoding='utf8')
queue_code=queue_code.replace('docs/development/contracts/N08-CURRENT-PRESENTATION-QUEUE.json','docs/development/contracts/N08-PUBLICATION-WAITS.json')
queue_analyzer=folder/'analyze-queue.py';queue_analyzer.write_text(queue_code,encoding='utf8')
(folder/'queue-derivation.json').write_text(json.dumps(dict(source=str(queue_source),sha256=sha(queue_source),generated=str(queue_analyzer),generatedSha256=sha(queue_analyzer),change='Only evidence-contract reference; source provenance comes from captured build, not the later workspace.'),indent=2)+'\n',encoding='utf8')
subprocess.run([sys.executable,str(queue_analyzer),str(projection)],check=True,stdout=subprocess.DEVNULL)
subprocess.run([sys.executable,'scripts/engine-product/analyze-input-host-stages.py',str(projection)],check=True,stdout=subprocess.DEVNULL)
subprocess.run([sys.executable,'scripts/engine-product/analyze-input-stage-refresh.py',str(projection)],check=True,stdout=subprocess.DEVNULL)
original=read(folder/'input-stage-refresh-analysis.json');assert len(original['negativeControls'])==29


def stats(v):
    v=sorted(v);return dict(samples=len(v),mean=sum(v)/len(v),p50=v[math.ceil(.5*len(v))-1],p95=v[math.ceil(.95*len(v))-1],maximum=v[-1]) if v else None


def summarize(rows):
    return dict(samples=len(rows),total=stats([r['totalMs'] for r in rows]),commitToStart=stats([r['commitToStartMs'] for r in rows]),
        beforeStart={k:stats([r['beforeStart'][k] for r in rows]) for k in cohort[0]['beforeStart']},
        phases={k:stats([r['phases'][k] for r in rows]) for k in cohort[0]['phases']})


record=dict(identity='n08-input-publication-waits-analysis/1',status='FULL120_DISJOINT_INTERVALS_VALIDATED',qualification='NOT_RUN',
    summary=summarize(cohort),withAnimation=summarize([r for r in cohort if r['animationFence']]),
    withoutAnimation=summarize([r for r in cohort if not r['animationFence']]),
    slowestSix=sorted(cohort,key=lambda r:r['totalMs'],reverse=True)[:6],cohort=cohort,
    negativeControls=negative,originalNegativeControls=original['negativeControls'],
    limitations=['Observed fence occupancy includes hardware work and polling/scheduling; readiness is only bracketed by the last pending poll and first ready poll.',
        'Before-start residual includes uninstrumented work and initial unobserved state; it is not pure browser queue time.',
        'Each input partitions exactly. Means over the same cohort may add; independently computed percentiles must not be added.',
        'Event14 is GL publication, not physical display. Original PNG upper bound and all measurement overhead remain.'],
    hashes={str(p):sha(p) for p in [raw_path,pathlib.Path(__file__).resolve(),projection,*folder.glob('*analysis.json')]})
target=raw_path.parent/'input-publication-waits-analysis.json';assert not target.exists();target.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(target),summary=record['summary'],animationInputs=record['withAnimation']['samples'],negativeControls=len(negative)+29)))
