"""Independent paired boundary math; reject false memory/source promotion."""
import copy,hashlib,json,statistics,sys
from pathlib import Path
BASE=Path(sys.argv[1]).resolve();ROOT=Path(__file__).resolve().parents[2];hashes={}
def sha(p):
    p=str(Path(p).resolve())
    if p not in hashes:
        with Path(p).open('rb')as f:hashes[p]=hashlib.file_digest(f,'sha256').hexdigest()
    return hashes[p]
def read(p):sha(p);return json.loads(Path(p).read_text(encoding='utf8'))
spec=read(BASE/'contract.json');analysis=read(BASE/'analysis.json');gate=read(analysis['collection'])
assert gate['status']=='PASS'and len(gate['cases'])==3 and all(c['status']=='PASS'for c in gate['cases'])
assert gate['failures']==gate['changedInputs']==gate['skips']==[]
for mapping in [gate['hashes'],gate['artifactHashes'],analysis['hashes']]:
    for p,h in mapping.items():assert sha(p)==h,p
for p,h in spec['protectedHashes'].items():assert sha(ROOT/p)==h,p
expected=[]
for run in spec['runs']:
    out=Path(run['out']);cycles=read(out/'cycles.json');assert len(cycles)==run['cycles']
    parent=read(out/'parent-identity.json');rows=[]
    for i,c in enumerate(cycles):
        assert c['cycle']==i and c['completedFrames']==len(c['frames'])==120
        assert len(set(f['captureSha256']for f in c['frames']))==120
        assert c['committedTicks']==c['lastTick']-c['firstTick']>=120 and c['closeMs']<=2000
        assert c['audioClosed']['starts']==c['audioClosed']['stops']==(i+1)*32 and c['audioClosed']['contexts']==[] and c['audioClosed']['liveCursors']==0
        assert c['audioReady']['decodes']==4 and c['audioReady']['resourceRequests']==(i+1)*4 and c['audioReady']['wavHashes']==(i+1)*8
        tree=c['afterCloseTree'];browser=next(p for p in tree['processes']if p['pid']==parent['pid']);space=read(out/('main-spaces-'+str(i)+'.json'));young=next(s for s in space['spaces']if s['space_name']=='new_space')
        rows.append(dict(cycle=i,finalDpi=c['liveTransitionDpi'],browserRss=browser['rssBytes'],browserPrivate=browser['privateBytes'],treeRss=tree['rssBytes'],mainHeapUsed=space['main']['heapUsed'],mainHeapTotal=space['main']['heapTotal'],mainNewSpaceSize=young['space_size'],mainNewSpaceUsed=young['space_used_size'],mainNewSpacePhysical=young['physical_space_size'],closeMs=c['closeMs'],ticks=c['committedTicks']))
    expected.append(dict(parent=parent,mode=run['mode'],cycles=run['cycles'],rows=rows,ticks=sum(c['committedTicks']for c in cycles)))
def check(data):
    assert data['status']=='PASS_COLLECTION_AND_RECOMPUTATION_ONLY'
    assert data['productChanged']is data['formalAdmission']is False
    assert data['qualification']==data['fullRssQualification']=='NOT_RUN'and data['memoryLeakRootCause']=='UNRESOLVED'
    assert data['deliverySupport']=='PRIVATE_STARTUP_FLAG_ONLY_PRODUCT_CONFIG_NOT_CHANGED'
    assert data['totalCycles']==81 and data['totalFrames']==9720 and data['audioPairs']==2592 and data['processBoundaries']==165
    assert len(data['parents'])==3 and data['totalTicks']==sum(p['ticks']for p in expected)
    for p,want in zip(data['parents'],expected):
        for k,v in want.items():assert p[k]==v,k
        assert p['maximumObservedMainNewSpaceBytes']==max(r['mainNewSpaceSize']for r in p['rows'])
        if p['mode']=='cap1':assert p['maximumObservedMainNewSpaceBytes']<=2097152
        if p['cycles']==39:
            assert len(p['measuredByFinalDpi'])==3
            for d in p['measuredByFinalDpi']:
                selected=[r for r in p['rows']if r['cycle']>=9 and r['finalDpi']==d['finalDpi']];assert len(selected)==10
                for key,stat in d['metrics'].items():
                    values=[r[key]for r in selected];xs=[r['cycle']for r in selected];slopes=[(values[j]-values[i])/(xs[j]-xs[i])for i in range(10)for j in range(i+1,10)]
                    assert stat==dict(samples=values,cycles=xs,firstThreeMedian=statistics.median(values[:3]),lastThreeMedian=statistics.median(values[-3:]),lastMinusFirstThreeMedian=statistics.median(values[-3:])-statistics.median(values[:3]),theilSenBytesPerReopenCycle=statistics.median(slopes))
    comparison=[]
    for b,c in zip(data['parents'][1]['measuredByFinalDpi'],data['parents'][2]['measuredByFinalDpi']):
        bg=b['metrics']['browserRss']['lastMinusFirstThreeMedian'];cg=c['metrics']['browserRss']['lastMinusFirstThreeMedian'];comparison.append(dict(finalDpi=b['finalDpi'],defaultBrowserRssGrowthBytes=bg,candidateBrowserRssGrowthBytes=cg,browserGrowthReductionBytes=bg-cg,defaultClosedTreeGrowthBytes=b['metrics']['treeRss']['lastMinusFirstThreeMedian'],candidateClosedTreeGrowthBytes=c['metrics']['treeRss']['lastMinusFirstThreeMedian'],meetsPredeclared16MiBInvestigationRule=(bg-cg)>=16777216))
    assert comparison==data['comparison'];count=sum(c['meetsPredeclared16MiBInvestigationRule']for c in comparison);assert count==data['decisionDpiCount']
    assert data['decision']==('COUPLED_NODE_NURSERY_INTERVENTION_SUPPORTS_CAPACITY_FOLLOWUP_NOT_LEAK_PROOF'if count>=2 else'NO_COUPLED_NODE_NURSERY_CAPACITY_EFFECT_MEETING_FROZEN_SCREEN')
check(analysis)
pixels=read(BASE/'static-pixels.json');assert pixels['status']=='PASS_STATIC_GAME_ROW_ONLY'and pixels['withinParentExactPairs']==9 and pixels['crossParentExactComparisons']==6
assert pixels['qualification']==pixels['fullWorkbenchVisualParity']=='NOT_RUN'
for p,h in pixels['hashes'].items():assert sha(p)==h,p
controls=[]
def reject(name,mutation):
    data=copy.deepcopy(analysis);mutation(data)
    try:check(data)
    except (AssertionError,KeyError,TypeError):controls.append(dict(id=name,status='PASS_REJECTED'))
    else:raise AssertionError('FALSE_EVIDENCE_ACCEPTED:'+name)
reject('missing-long-parent',lambda d:d['parents'].pop())
reject('dropped-original-frame-work',lambda d:d.update(totalFrames=9719))
reject('forged-source-adoption',lambda d:d.update(productChanged=True))
reject('false-memory-qualification',lambda d:d.update(qualification='PASS'))
reject('false-leak-root-cause',lambda d:d.update(memoryLeakRootCause='RESOLVED'))
reject('false-formal-admission',lambda d:d.update(formalAdmission=True))
reject('false-default-delivery-support',lambda d:d.update(deliverySupport='DEFAULT_PRODUCT_SUPPORTED'))
reject('changed-coupled-flag-parent-mode',lambda d:d['parents'][2].update(mode='default'))
reject('altered-main-nursery-observation',lambda d:d['parents'][2]['rows'][0].update(mainNewSpaceSize=16777216))
reject('warmup-sample-spliced-into-measurement',lambda d:d['parents'][1]['measuredByFinalDpi'][0]['metrics']['browserRss']['cycles'].__setitem__(0,0))
reject('post-hoc-rss-growth-median',lambda d:d['parents'][2]['measuredByFinalDpi'][0]['metrics']['browserRss'].update(lastMinusFirstThreeMedian=0))
reject('promoted-intervention-decision-count',lambda d:d.update(decisionDpiCount=4))
sha(Path(__file__))
result=dict(identity='r16-coupled-node-nursery-natural-lifecycle-audit/1',status='PASS_NATURAL_COUPLED_NURSERY_DIAGNOSTIC_ONLY',cases=[dict(id=n,status='PASS')for n in['all-input-artifact-and-product-bindings','all-original-scheduled-work-and-closed-boundaries','independent-every-DPI-median-and-slope-recomputation','fixed-intervention-decision-and-delivery-scope','twelve-false-promotion-controls']],controls=controls,comparison=analysis['comparison'],decision=analysis['decision'],totalCycles=81,totalFrames=9720,totalTicks=analysis['totalTicks'],audioPairs=2592,processBoundaries=165,staticRowPairs=9,crossParentStaticRowComparisons=6,hashes=hashes,productChanged=False,formalAdmission=False,qualification='NOT_RUN',memoryLeakRootCause='UNRESOLVED',fullRssQualification='NOT_RUN',deliverySupport=analysis['deliverySupport'])
(BASE/'audit-result.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps({**result,'hashes':len(hashes)}))
