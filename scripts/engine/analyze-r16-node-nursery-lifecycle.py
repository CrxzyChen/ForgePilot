"""Natural closed-boundary comparison, preserving every original complete cycle."""
import hashlib,json,statistics,sys
from pathlib import Path
BASE=Path(sys.argv[1]).resolve();ROOT=Path(__file__).resolve().parents[2]
hashes={}
def sha(p):
    p=str(Path(p).resolve())
    if p not in hashes:
        with Path(p).open('rb')as f:hashes[p]=hashlib.file_digest(f,'sha256').hexdigest()
    return hashes[p]
def read(p):sha(p);return json.loads(Path(p).read_text(encoding='utf8'))
spec=read(BASE/'contract.json');receipt=read(BASE/'collection-receipt.json');gate=read(receipt['receipt'])
assert gate['status']=='PASS' and gate['changedInputs']==gate['skips']==gate['failures']==[]
assert len(gate['cases'])==3 and all(c['status']=='PASS'for c in gate['cases'])
for mapping in [gate['hashes'],gate['artifactHashes']]:
    for p,h in mapping.items():assert sha(p)==h,p
for p,h in spec['protectedHashes'].items():assert sha(ROOT/p)==h,p
def stats(samples,key):
    values=[s[key]for s in samples];xs=[s['cycle']for s in samples]
    slopes=[(values[j]-values[i])/(xs[j]-xs[i])for i in range(len(xs))for j in range(i+1,len(xs))]
    return dict(samples=values,cycles=xs,firstThreeMedian=statistics.median(values[:3]),lastThreeMedian=statistics.median(values[-3:]),lastMinusFirstThreeMedian=statistics.median(values[-3:])-statistics.median(values[:3]),theilSenBytesPerReopenCycle=statistics.median(slopes)if slopes else None)
parents=[];software=[];all_ticks=0;cycles_total=0;observations_total=0
for run in spec['runs']:
    out=Path(run['out']);cycles=read(out/'cycles.json');spaces=[read(out/('main-spaces-'+str(i)+'.json'))for i in range(run['cycles'])];observations=read(out/'process-observations.json');parent=read(out/'parent-identity.json');process=read(out/'process.json');raw=read(out/'workbench-result.json');startup=read(out/'nursery-startup.json')
    assert len(cycles)==run['cycles'] and len(observations)==1+2*run['cycles'] and process['exit']==0 and process['timedOut']is False
    assert raw['status']=='PASS' and raw['errors']==[] and raw['cycles']==run['cycles']
    assert process['pid']==parent['pid']==startup['pid'] and startup['rendererArg']==''
    assert startup['arg']==('--max-semi-space-size=1'if run['mode']=='cap1'else'')
    software.append(raw['versions'])
    probe=Path(run['probe']).read_text(encoding='utf8');assert 'HeapProfiler'not in probe and 'Tracing.'not in probe and 'collectGarbage'not in probe
    for edit in reversed(run['edits']):assert probe.count(edit['after'])==1;probe=probe.replace(edit['after'],edit['before'])
    assert probe==Path(spec['originalProbe']).read_text(encoding='utf8')
    rows=[];cohorts={};ticks=0
    for i,c in enumerate(cycles):
        assert c['cycle']==i and c['completedFrames']==len(c['frames'])==120 and len(set(f['captureSha256']for f in c['frames']))==120
        assert c['committedTicks']==c['lastTick']-c['firstTick']>=120 and c['closeMs']<=2000
        assert c['audioReady']['decodes']==4 and c['audioReady']['resourceRequests']==(i+1)*4 and c['audioReady']['wavHashes']==(i+1)*8
        assert c['audioClosed']['starts']==c['audioClosed']['stops']==(i+1)*32 and c['audioClosed']['contexts']==[] and c['audioClosed']['liveCursors']==0
        assert c['retiredObserver']==dict(width=0,height=0)and not any(f['family'].startswith('NativeUiPinned')for f in c['closedFonts'])
        for frame,f in enumerate(c['frames']):
            d=[1,1.5,2][(i+int(frame>=60))%3];assert f['dpi']==d and f['physical']==[int(200*d),int(24*d)]
        native=[p for p in c['beforeCloseTree']['processes']if p['name']in['game-runtime.exe','ui-runtime-v2.exe']];assert len(native)>=2
        for p in native:assert not any(n['pid']==p['pid']and n['birthFileTime100ns']==p['birthFileTime100ns']for n in c['afterCloseTree']['processes'])
        assert not any(p['name']=='studio-host-clock.exe'for p in c['afterCloseTree']['processes'])
        tree=c['afterCloseTree'];assert tree['rssBytes']==sum(p['rssBytes']for p in tree['processes'])
        browser=next(p for p in tree['processes']if p['pid']==parent['pid']);space=spaces[i];assert space['pid']==parent['pid']and space['cycle']==i and space['forcedGc']is space['sampling']is False
        young=next(s for s in space['spaces']if s['space_name']=='new_space')
        if run['mode']=='cap1':assert young['space_size']<=spec['interventionDecision']['mainNurseryMaximumBytes']
        rows.append(dict(cycle=i,finalDpi=c['liveTransitionDpi'],browserRss=browser['rssBytes'],browserPrivate=browser['privateBytes'],treeRss=tree['rssBytes'],mainHeapUsed=space['main']['heapUsed'],mainHeapTotal=space['main']['heapTotal'],mainNewSpaceSize=young['space_size'],mainNewSpaceUsed=young['space_used_size'],mainNewSpacePhysical=young['physical_space_size'],closeMs=c['closeMs'],ticks=c['committedTicks']))
        types={m['pid']:m['type']for m in c['afterClose']}
        for p in tree['processes']:
            key=(p['pid'],p['birthFileTime100ns']);cohorts.setdefault(key,dict(pid=p['pid'],birth=p['birthFileTime100ns'],type=types.get(p['pid'],'unknown'),rows=[]))['rows'].append(dict(cycle=i,finalDpi=c['liveTransitionDpi'],rss=p['rssBytes'],private=p['privateBytes']))
        ticks+=c['committedTicks']
    dpi=[]
    for d in [1,1.5,2]:
        selected=[r for r in rows if r['cycle']>=9 and r['finalDpi']==d]
        if run['cycles']==39:assert len(selected)==10
        if selected:dpi.append(dict(finalDpi=d,metrics={k:stats(selected,k)for k in ['browserRss','browserPrivate','treeRss','mainHeapUsed','mainHeapTotal','mainNewSpaceSize','mainNewSpaceUsed','mainNewSpacePhysical']}))
    separate=[]
    for cohort in cohorts.values():
        grouped=[]
        for d in [1,1.5,2]:
            selected=[r for r in cohort['rows']if r['cycle']>=9 and r['finalDpi']==d]
            grouped.append(dict(finalDpi=d,observedMeasuredSamples=len(selected),metrics={k:stats(selected,k)for k in ['rss','private']}if len(selected)>=2 else None))
        separate.append({**cohort,'measuredByFinalDpi':grouped})
    parents.append(dict(mode=run['mode'],cycles=run['cycles'],parent=parent,out=str(out),rows=rows,measuredByFinalDpi=dpi,processCohorts=separate,ticks=ticks,maximumClosedTreeRss=max(r['treeRss']for r in rows),maximumCloseMs=max(r['closeMs']for r in rows),maximumObservedMainNewSpaceBytes=max(r['mainNewSpaceSize']for r in rows)))
    all_ticks+=ticks;cycles_total+=len(cycles);observations_total+=len(observations)
assert all(v==software[0]for v in software)
assert len(set((p['parent']['pid'],p['parent']['creationTime'])for p in parents))==3
default,candidate=parents[1:];comparison=[]
for b,c in zip(default['measuredByFinalDpi'],candidate['measuredByFinalDpi']):
    assert b['finalDpi']==c['finalDpi'];bg=b['metrics']['browserRss']['lastMinusFirstThreeMedian'];cg=c['metrics']['browserRss']['lastMinusFirstThreeMedian']
    comparison.append(dict(finalDpi=b['finalDpi'],defaultBrowserRssGrowthBytes=bg,candidateBrowserRssGrowthBytes=cg,browserGrowthReductionBytes=bg-cg,defaultClosedTreeGrowthBytes=b['metrics']['treeRss']['lastMinusFirstThreeMedian'],candidateClosedTreeGrowthBytes=c['metrics']['treeRss']['lastMinusFirstThreeMedian'],meetsPredeclared16MiBInvestigationRule=(bg-cg)>=16*1024*1024))
count=sum(r['meetsPredeclared16MiBInvestigationRule']for r in comparison)
decision='COUPLED_NODE_NURSERY_INTERVENTION_SUPPORTS_CAPACITY_FOLLOWUP_NOT_LEAK_PROOF'if count>=2 else'NO_COUPLED_NODE_NURSERY_CAPACITY_EFFECT_MEETING_FROZEN_SCREEN'
sha(Path(__file__))
result=dict(identity='r16-coupled-node-nursery-natural-lifecycle-analysis/1',status='PASS_COLLECTION_AND_RECOMPUTATION_ONLY',collection=receipt['receipt'],parents=parents,comparison=comparison,decision=decision,decisionDpiCount=count,totalCycles=cycles_total,totalFrames=cycles_total*120,totalTicks=all_ticks,audioPairs=cycles_total*32,processBoundaries=observations_total,versions=software[0],hashes=hashes,scope='Coupled Browser Node main and Worker nursery; actual Worker spaces not directly measured. Default current product and same current build with private startup flag. Renderer/GPU separate cohort rows included; no attribution from aggregate cancellation.',deliverySupport='PRIVATE_STARTUP_FLAG_ONLY_PRODUCT_CONFIG_NOT_CHANGED',productChanged=False,qualification='NOT_RUN',formalAdmission=False,memoryLeakRootCause='UNRESOLVED',fullRssQualification='NOT_RUN',limits=spec['limits'])
(BASE/'analysis.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps({**result,'parents':[{k:v for k,v in p.items()if k not in ['rows','processCohorts','measuredByFinalDpi']}for p in parents],'hashes':len(hashes)}))
