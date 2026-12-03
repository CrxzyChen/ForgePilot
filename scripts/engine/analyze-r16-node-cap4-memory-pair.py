"""Recompute all fixed windows of one pair; never promote qualification."""
import hashlib,json,statistics,sys
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

def stats(values,indices):
    assert len(values)==len(indices)==10
    first,last=statistics.median(values[:3]),statistics.median(values[-3:])
    slopes=[(values[j]-values[i])/(indices[j]-indices[i])for i in range(10)for j in range(i+1,10)]
    return dict(samples=values,cycles=indices,firstThreeMedian=first,lastThreeMedian=last,
        lastMinusFirstThreeMedian=last-first,theilSenPerReopenCycle=statistics.median(slopes))

spec=read(BASE/'contract.json');collection=read(BASE/'result.json')
assert spec['status']=='FROZEN_BEFORE_MEMORY_ACTORS'and collection['status']=='PASS_ORIGINAL_FUNCTIONAL_WORK_MEASUREMENTS_REQUIRE_AUDIT'
assert len(collection['rows'])==2 and [r['mode']for r in collection['rows']]==['default','cap4']
assert spec['work']==dict(parents=2,order=['default','cap4'],cyclesPerParent=39,fixedWarmCycles=9,fixedMeasuredCycles=30,distinctFramesPerCycle=120,voices=32,dpis=[1,1.5,2],originalPerCycleAssertionsChanged=False)
assert read(BASE/'execution-start.json')['contractSha256']==sha(BASE/'contract.json')
hashes=dict(spec['hashes'])
for p,h in hashes.items():assert sha(p)==h,p
arms=[];metrics=['treeRss','treePrivate','mainRss','mainPrivate','rendererRss','rendererPrivate','gpuProcessRss','gpuProcessPrivate','mainNewSpaceCapacity','mainNewSpaceUsed','mainHeapUsed','mainHeapTotal']
reference=ROOT/'artifacts/engine-functional/r16-current-renderer-boundaries/prepared-9ifn3vea/actor'
for actor,terminal in zip(spec['actors'],collection['rows'],strict=True):
    out=Path(actor['actor']);mode=actor['mode'];raw=read(out/'workbench-result.json');parent=read(out/'parent-identity.json')
    assert terminal==read(out/'collection-terminal.json')and terminal['status']=='PASS_TERMINAL_ORIGINAL_39_CYCLES'and terminal['exitCode']==0
    assert raw['status']=='PASS'and raw['cycles']==39 and not raw.get('failure')and not raw['errors']
    assert raw['qualification']=='NOT_RUN'and not raw['physicalOsInput']and raw['fullWorkbench']
    assert len(raw['cases'])==1 and raw['cases'][0]['status']=='PASS'
    assert raw['cases'][0]['id']==f'current-source-{mode}-39-original-full-Workbench-cycles'
    startup=read(out/'cap4-startup.json');assert startup['pid']==parent['pid']==terminal['pid']
    assert startup['startup']==('--max-semi-space-size=4'if mode=='cap4'else'')and startup['rendererSwitch']==''and startup['mainOnlyClaim']is False
    start=read(out/'execution-start.json');assert start['pid']==terminal['pid']and start['args']==terminal['args']and start['contractSha256']==sha(BASE/'contract.json')
    restored=Path(actor['probe']).read_text(encoding='utf8')
    for e in reversed(actor['edits']):
        assert restored.count(e['after'])==1;restored=restored.replace(e['after'],e['before'])
    assert restored==Path(spec['originalProbe']).read_text(encoding='utf8')
    assert not any(s in Path(actor['probe']).read_text(encoding='utf8')for s in ['HeapProfiler','Tracing.','collectGarbage','--expose-gc'])
    initial=read(out/'initial-process-tree.json');assert initial['rootPid']==parent['pid']
    assert not[f for f in read(out/'baseline-fonts.json')if f['family'].startswith('NativeUiPinned')]
    cycles=[read(out/f'cycle-{i}.json')for i in range(39)];spaces=[read(out/f'main-spaces-{i}.json')for i in range(39)]
    observations={}
    for p in out.glob('process-observation-*-*.json'):
        o=read(p);observations.setdefault(o['observation'],[]).append(o)
    assert set(observations)==set(range(79))
    for index,attempts in observations.items():
        attempts.sort(key=lambda a:a['sample']['attempt']);assert len(attempts)<=3
        assert [a['sample']['attempt']for a in attempts]==list(range(len(attempts)))
        a=attempts[-1]['sample'];assert not a['error']and not a['killed']and a['exit']==0
        expected=initial if index==0 else cycles[(index-1)//2]['beforeCloseTree'if index%2 else'afterCloseTree']
        assert json.loads(a['stdout'])==expected
    tokens=set();rows=[];renderer_births=set();gpu_births=set()
    for i,(c,s)in enumerate(zip(cycles,spaces,strict=True)):
        assert c['cycle']==s['cycle']==i and c['parent']==parent and s['pid']==parent['pid']
        assert c['token']not in tokens;tokens.add(c['token'])
        assert c['dpi']==[1,1.5,2][i%3]and c['liveTransitionDpi']==[1.5,2,1][i%3]
        assert c['completedFrames']==len(c['frames'])==120 and c['committedTicks']==c['lastTick']-c['firstTick']>=120
        assert len({f['captureSha256']for f in c['frames']})==120 and c['closeMs']<=2000
        for n,f in enumerate(c['frames']):
            dpi=[1,1.5,2][(i+(n>=60))%3]
            assert f['frame']==n and f['dpi']==dpi and f['physical']==[200*dpi,24*dpi]
            assert 1<=len(f['captures'])<=20 and f['captures'][-1]['sha256']==f['captureSha256']and f['captures'][-1]['attempt']==len(f['captures'])-1
            assert f['text'].startswith('帧')and f['text'][1:].isdigit()and f['captureBytes']>0
            if n:assert f['committedTick']>=c['frames'][n-1]['committedTick']and f['completedAt']>=c['frames'][n-1]['completedAt']
        a,z=c['audioReady'],c['audioClosed']
        assert a['decodes']==z['decodes']==4 and a['resourceRequests']==(i+1)*4 and a['wavHashes']==(i+1)*8
        assert a['liveCursors']==32 and len(a['contexts'])==1 and a['starts']==z['starts']==z['stops']==(i+1)*32
        assert z['liveCursors']==0 and z['contexts']==[]and c['retiredObserver']==dict(width=0,height=0)
        assert len([f for f in c['liveFonts']if f['family'].startswith('NativeUiPinned')])==1
        assert not[f for f in c['closedFonts']if f['family'].startswith('NativeUiPinned')]
        before,after=c['beforeCloseTree'],c['afterCloseTree']
        for tree in [before,after]:
            assert tree['status']=='MEASURED'and tree['version']=='owned-process-tree/2'and tree['rootPid']==parent['pid']and tree['rootBirth']==initial['rootBirth']
            assert tree['rssBytes']==sum(p['rssBytes']for p in tree['processes'])and tree['privateBytes']==sum(p['privateBytes']for p in tree['processes'])
            assert not[p for p in tree['processes']if p['name']=='studio-host-clock.exe']
        assert len([p for p in before['processes']if p['name']in ['game-runtime.exe','ui-runtime-v2.exe']])>=2
        assert not[p for p in after['processes']if p['name']in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe']]
        assert s['forcedGc']is False and s['sampling']is False
        young=[a for a in s['spaces']if a['space_name']=='new_space'];assert len(young)==1 and young[0]['space_size']>0
        if mode=='cap4':assert young[0]['space_size']<=8*1024*1024
        main=next(p for p in after['processes']if p['pid']==parent['pid'])
        def process_role(role):
            ids=[m['pid']for m in c['afterClose']if m['type']==role];assert len(ids)==1,(role,i)
            return next(p for p in after['processes']if p['pid']==ids[0])
        tab,gpu=process_role('Tab'),process_role('GPU')
        renderer_births.add((tab['pid'],tab['birthFileTime100ns']));gpu_births.add((gpu['pid'],gpu['birthFileTime100ns']))
        rows.append(dict(cycle=i,finalDpi=c['liveTransitionDpi'],treeRss=after['rssBytes'],treePrivate=after['privateBytes'],
            mainRss=main['rssBytes'],mainPrivate=main['privateBytes'],rendererRss=tab['rssBytes'],rendererPrivate=tab['privateBytes'],
            gpuProcessRss=gpu['rssBytes'],gpuProcessPrivate=gpu['privateBytes'],mainNewSpaceCapacity=young[0]['space_size'],mainNewSpaceUsed=young[0]['space_used_size'],
            mainHeapUsed=s['memory']['heapUsed'],mainHeapTotal=s['memory']['heapTotal']))
    assert len(renderer_births)==1
    pixels=[]
    for dpi in [1,1.5,2]:
        geometry=read(out/f'capture-pair-{dpi}-geometry.json');assert geometry['before']==geometry['after']and geometry['zoom']==dpi
        data=[]
        for p in [out/f'capture-pair-{dpi}-cdp.png',out/f'capture-pair-{dpi}-electron.png',reference/f'capture-pair-{dpi}-cdp.png']:
            with Image.open(p)as image:assert image.size==(200*dpi,24*dpi);data.append(image.convert('RGBA').tobytes())
            hashes[str(p)]=sha(p)
        assert data[0]==data[1]==data[2];pixels.append(dict(dpi=dpi,rgbaSha256=hashlib.sha256(data[0]).hexdigest()))
    groups=[]
    for dpi in [1,1.5,2]:
        selected=[r for r in rows[9:]if r['finalDpi']==dpi]
        groups.append(dict(finalDpi=dpi,metrics={k:stats([r[k]for r in selected],[r['cycle']for r in selected])for k in metrics}))
    assert raw['cases'][0]['frames']==4680 and raw['cases'][0]['ticks']==sum(c['committedTicks']for c in cycles)
    arms.append(dict(mode=mode,parent=parent,rendererBirths=sorted(renderer_births),gpuProcessBirths=sorted(gpu_births),rows=rows,measuredByFinalDpi=groups,
        staticRowPixels=pixels,ticks=sum(c['committedTicks']for c in cycles),processObservationAttempts=sum(map(len,observations.values())),
        mainMaximumNewSpaceBytes=max(r['mainNewSpaceCapacity']for r in rows),software=raw['versions']))
    for p in out.iterdir():
        if p.is_file():hashes[str(p)]=sha(p)
assert arms[0]['software']==arms[1]['software']
comparisons=[]
for a,b in zip(arms[0]['measuredByFinalDpi'],arms[1]['measuredByFinalDpi'],strict=True):
    assert a['finalDpi']==b['finalDpi']
    comparisons.append(dict(finalDpi=a['finalDpi'],growthMiB={k:dict(default=a['metrics'][k]['lastMinusFirstThreeMedian']/1048576,cap4=b['metrics'][k]['lastMinusFirstThreeMedian']/1048576,candidateMinusDefault=(b['metrics'][k]['lastMinusFirstThreeMedian']-a['metrics'][k]['lastMinusFirstThreeMedian'])/1048576)for k in metrics}))
for p in [BASE/'contract.json',BASE/'execution-start.json',BASE/'result.json',Path(__file__).resolve()]:hashes[str(p)]=sha(p)
for p,h in hashes.items():assert sha(p)==h,p
analysis=dict(identity=spec['identity'],status='PASS_FIXED_PAIR_MEASUREMENTS_ONLY',arms=arms,comparisons=comparisons,hashes=hashes,
    cycles=78,frames=9360,ticks=sum(a['ticks']for a in arms),audioPairs=2496,processBoundaries=158,measuredSeries=72,
    productChanged=False,productConfigurationAdopted=False,mainOnlyClaim=False,rootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False,
    limitations='One default-first pair,not three independent repetitions. Per-processRSS sum can include shared pages;GPUprocessRSS is host residency,not deviceVRAM. Counters are reported separately. Original OS reads precede natural heap-space reads. No live-retainer proof,exclusiveattribution,statisticalthroughput,bundled/coldWorkerheap admission or defaultpolicy adoption.')
with(BASE/'analysis.json').open('x',encoding='utf8')as f:json.dump(analysis,f,indent=2)
print(json.dumps(dict(status=analysis['status'],cycles=78,frames=9360,ticks=analysis['ticks'],bindings=len(hashes),mainMaximumNewSpaceBytes=[a['mainMaximumNewSpaceBytes']for a in arms],treeGrowthMiB=[dict(dpi=c['finalDpi'],**c['growthMiB']['treeRss'])for c in comparisons])))
