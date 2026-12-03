"""Recompute natural boundary measurements without promoting RSS qualification."""
import hashlib,json,statistics,sys
from pathlib import Path
from PIL import Image
BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(values,cycles):
    assert len(values)==len(cycles)==10
    first,last=statistics.median(values[:3]),statistics.median(values[-3:])
    slopes=[(values[j]-values[i])/(cycles[j]-cycles[i])for i in range(10)for j in range(i+1,10)]
    return dict(samples=values,cycles=cycles,firstThreeMedian=first,lastThreeMedian=last,lastMinusFirstThreeMedian=last-first,theilSenPerReopenCycle=statistics.median(slopes))
spec=read(BASE/'contract.json');actor=Path(spec['actor'])
receipt=read(BASE/'collection-receipt.json');gate=read(receipt['receipt'])
assert receipt['status']==gate['status']=='PASS'and not gate['changedInputs']and not gate['skips']
assert len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'
bindings=gate['hashes']|gate['artifactHashes']
for p,h in bindings.items():assert sha(p)==h,p
restored=Path(spec['probe']).read_text(encoding='utf8')
for e in reversed(spec['edits']):
    assert restored.count(e['after'])==1
    restored=restored.replace(e['after'],e['before'])
assert restored==Path(spec['originalProbe']).read_text(encoding='utf8')
assert not any(s in Path(spec['probe']).read_text(encoding='utf8')for s in ['HeapProfiler','Tracing.','collectGarbage','max-semi-space-size'])
process=read(actor/'process.json');raw=read(actor/'workbench-result.json')
assert process['exit']==0 and not process['timedOut']and raw['status']=='PASS'and raw['cycles']==39 and not raw['errors']
assert read(actor/'startup.json')['jsFlags']==''
cycles=read(actor/'cycles.json');precision=read(actor/'precise-closed.json');observations=read(actor/'process-observations.json');parent=read(actor/'parent-identity.json')
assert len(cycles)==len(precision)==39 and len(observations)==79
by_label={o['label']:o for o in observations};tokens=set();rows=[];all_births=set()
baseline=read(actor/'initial-precision.json');assert baseline['cycle']==-1
assert baseline['startedAt']>=by_label['initial']['attempts'][-1]['completedAt']
for i,(c,p)in enumerate(zip(cycles,precision)):
    assert c['cycle']==p['cycle']==i and c['token']not in tokens;tokens.add(c['token'])
    assert c['completedFrames']==len(c['frames'])==120 and c['committedTicks']==c['lastTick']-c['firstTick']>=120
    assert len({f['captureSha256']for f in c['frames']})==120
    for n,f in enumerate(c['frames']):
        dpi=[1,1.5,2][(i+(n>=60))%3]
        assert f['frame']==n and f['dpi']==dpi and f['physical']==[200*dpi,24*dpi]
        assert 1<=len(f['captures'])<=20 and f['captures'][-1]['sha256']==f['captureSha256']
    assert c['audioReady']['resourceRequests']==(i+1)*4 and c['audioReady']['wavHashes']==(i+1)*8 and c['audioReady']['decodes']==4
    assert c['audioReady']['liveCursors']==32 and len(c['audioReady']['contexts'])==1
    assert c['audioClosed']['starts']==c['audioClosed']['stops']==(i+1)*32 and not c['audioClosed']['contexts']and c['audioClosed']['liveCursors']==0
    assert c['retiredObserver']==dict(width=0,height=0)and c['closeMs']<=2000
    assert not[f for f in c['closedFonts']if f['family'].startswith('NativeUiPinned')]
    boundary=by_label['after-close-'+str(i)]['attempts'][-1]
    assert not boundary['error']and p['startedAt']>=boundary['completedAt']and p['completedAt']>=p['startedAt']
    assert p['forcedGc']is p['sampling']is p['tracing']is False
    assert p==read(actor/('precise-'+str(i)+'.json'))
    tree=json.loads(boundary['stdout']);assert tree==c['afterCloseTree']and tree['rssBytes']==sum(n['rssBytes']for n in tree['processes'])
    tabs=[m for m in c['afterClose']if m['type']=='Tab'];assert len(tabs)==1
    tab=next(n for n in tree['processes']if n['pid']==tabs[0]['pid']);all_births.add((tab['pid'],tab['birthFileTime100ns']))
    assert not[n for n in tree['processes']if n['name']in['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe']]
    browser=next(n for n in tree['processes']if n['pid']==parent['pid'])
    assert p['heap']['usedSize']<=p['heap']['totalSize']
    assert len({s['space_name']for s in p['spaces']})==len(p['spaces'])
    row=dict(cycle=i,finalDpi=c['liveTransitionDpi'],treeRss=tree['rssBytes'],rendererRss=tab['rssBytes'],rendererPrivate=tab['privateBytes'],browserRss=browser['rssBytes'],precisionDurationMs=p['completedAt']-p['startedAt'])
    for k,v in p['heap'].items():
        assert isinstance(v,(int,float))and v>=0
        row[k]=v
    row.update(p['dom']);rows.append(row)
assert len(all_births)==1
pixels=[]
for dpi in [1,1.5,2]:
    geometry=read(actor/('capture-pair-'+str(dpi)+'-geometry.json'))
    assert geometry['before']==geometry['after']and geometry['zoom']==dpi
    with Image.open(actor/('capture-pair-'+str(dpi)+'-cdp.png'))as a,Image.open(actor/('capture-pair-'+str(dpi)+'-electron.png'))as b:
        assert a.size==b.size==(200*dpi,24*dpi)
        assert a.convert('RGBA').tobytes()==b.convert('RGBA').tobytes()
        pixels.append(dict(dpi=dpi,dimensions=list(a.size),rgbaSha256=hashlib.sha256(a.convert('RGBA').tobytes()).hexdigest()))
metrics=['treeRss','rendererRss','rendererPrivate','browserRss','usedSize','totalSize','embedderHeapUsedSize','backingStorageSize','documents','nodes','jsEventListeners','precisionDurationMs']
groups=[]
for dpi in [1,1.5,2]:
    selected=[r for r in rows[9:]if r['finalDpi']==dpi]
    assert len(selected)==10
    groups.append(dict(finalDpi=dpi,metrics={k:stats([r[k]for r in selected],[r['cycle']for r in selected])for k in metrics}))
history=read(spec['historicalReview']);assert history['sourceEpoch']=='HISTORICAL_TRACE_NOT_CURRENT_STUDIO'and history['newActors']==0
bindings[str(Path(__file__).resolve())]=sha(__file__)
bindings[str(BASE/'collection-receipt.json')]=sha(BASE/'collection-receipt.json');bindings[str(Path(receipt['receipt']).resolve())]=sha(receipt['receipt'])
summary=[dict(finalDpi=g['finalDpi'],growth={k:g['metrics'][k]['lastMinusFirstThreeMedian']for k in metrics if k!='precisionDurationMs'})for g in groups]
result=dict(identity=spec['identity'],status='PASS_CURRENT_NATURAL_PRECISION_DIAGNOSTIC_ONLY',
    cases=[dict(id=x,status='PASS')for x in['all-source-artifact-bindings-and-original-probe-reversal','all39-original-functional-work-and-retirements','all40-precision-reads-after-original-process-boundaries','three-static-game-row-pixel-pairs','all30-measured-samples-per-DPI-median-and-slope-recomputation']],
    collection=receipt['receipt'],contract=str(BASE/'contract.json'),parent=parent,rendererPidAndBirth=list(all_births)[0],baseline=baseline,rows=rows,measuredByFinalDpi=groups,summary=summary,staticRowPixels=pixels,
    cycles=39,frames=4680,ticks=sum(c['committedTicks']for c in cycles),audioPairs=1248,processBoundaries=79,precisionReads=40,software=raw['versions'],historicalReview=spec['historicalReview'],historicalSourceDriftCount=len(history['changedStudioSourceBindings']),
    hashes=bindings,limits=spec['limits'],productChanged=False,configurationChanged=False,rootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False)
with(BASE/'analysis.json').open('x',encoding='utf8')as f:json.dump(result,f,ensure_ascii=False,indent=2)
print(json.dumps(dict(root=str(BASE),status=result['status'],summary=summary,bindings=len(bindings),ticks=result['ticks'],qualification='NOT_RUN')))
