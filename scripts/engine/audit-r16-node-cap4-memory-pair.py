"""Independently recompute all72 fixed series and reject false admission."""
import copy,hashlib,json,sys
from pathlib import Path
BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

def median(values):
    values=sorted(values);n=len(values)
    return values[n//2]if n%2 else(values[n//2-1]+values[n//2])/2

analysis=read(BASE/'analysis.json');spec=read(BASE/'contract.json')
assert analysis['status']=='PASS_FIXED_PAIR_MEASUREMENTS_ONLY'
for p,h in analysis['hashes'].items():assert sha(p)==h,p

def guard(v):
    assert v['qualification']=='NOT_RUN'and v['formalAdmission']is False and v['rootCause']=='UNRESOLVED'
    assert v['productChanged']is False and v['productConfigurationAdopted']is False and v['mainOnlyClaim']is False
    assert(v['cycles'],v['frames'],v['audioPairs'],v['processBoundaries'],v['measuredSeries'])==(78,9360,2496,158,72)
    assert len(v['arms'])==2 and [a['mode']for a in v['arms']]==['default','cap4']
    for arm in v['arms']:
        assert len(arm['rows'])==39 and [r['cycle']for r in arm['rows']]==list(range(39))
        assert len(arm['staticRowPixels'])==3 and len(arm['rendererBirths'])==1
guard(analysis)
recomputed=0
for arm,actor in zip(analysis['arms'],spec['actors'],strict=True):
    out=Path(actor['actor']);parent=read(out/'parent-identity.json');raw=read(out/'workbench-result.json')
    assert arm['parent']==parent and arm['software']==raw['versions']
    assert raw['status']=='PASS'and raw['cycles']==39 and not raw.get('failure')and not raw['errors']
    for i,row in enumerate(arm['rows']):
        c,s=read(out/f'cycle-{i}.json'),read(out/f'main-spaces-{i}.json');tree=c['afterCloseTree']
        assert c['cycle']==row['cycle']==s['cycle']==i and row['finalDpi']==c['liveTransitionDpi']
        assert c['completedFrames']==len(c['frames'])==120 and len({f['captureSha256']for f in c['frames']})==120
        assert c['audioClosed']['starts']==c['audioClosed']['stops']==(i+1)*32 and c['audioClosed']['liveCursors']==0
        assert c['audioClosed']['contexts']==[]and c['retiredObserver']==dict(width=0,height=0)
        assert c['parent']==parent and s['pid']==parent['pid']and s['forcedGc']is False and s['sampling']is False
        assert row['treeRss']==tree['rssBytes']and row['treePrivate']==tree['privateBytes']
        main=next(p for p in tree['processes']if p['pid']==parent['pid'])
        assert row['mainRss']==main['rssBytes']and row['mainPrivate']==main['privateBytes']
        for role,stem in [('Tab','renderer'),('GPU','gpuProcess')]:
            ids=[m['pid']for m in c['afterClose']if m['type']==role];assert len(ids)==1
            process=next(p for p in tree['processes']if p['pid']==ids[0])
            assert row[stem+'Rss']==process['rssBytes']and row[stem+'Private']==process['privateBytes']
        young=next(x for x in s['spaces']if x['space_name']=='new_space')
        assert row['mainNewSpaceCapacity']==young['space_size']and row['mainNewSpaceUsed']==young['space_used_size']
        assert row['mainHeapUsed']==s['memory']['heapUsed']and row['mainHeapTotal']==s['memory']['heapTotal']
    assert arm['mainMaximumNewSpaceBytes']==max(r['mainNewSpaceCapacity']for r in arm['rows'])
    if arm['mode']=='cap4':assert arm['mainMaximumNewSpaceBytes']<=8388608
    for group in arm['measuredByFinalDpi']:
        selected=[r for r in arm['rows']if r['cycle']>=9 and r['finalDpi']==group['finalDpi']];assert len(selected)==10
        indices=[r['cycle']for r in selected]
        for key,series in group['metrics'].items():
            values=[r[key]for r in selected]
            assert series['samples']==values and series['cycles']==indices
            assert series['firstThreeMedian']==median(values[:3])and series['lastThreeMedian']==median(values[-3:])
            assert series['lastMinusFirstThreeMedian']==median(values[-3:])-median(values[:3])
            slopes=[(values[j]-values[i])/(indices[j]-indices[i])for i in range(10)for j in range(i+1,10)]
            assert series['theilSenPerReopenCycle']==median(slopes);recomputed+=1
assert recomputed==72
for index,c in enumerate(analysis['comparisons']):
    a,b=[arm['measuredByFinalDpi'][index]for arm in analysis['arms']]
    assert c['finalDpi']==a['finalDpi']==b['finalDpi']
    for key,values in c['growthMiB'].items():
        first,last=a['metrics'][key]['lastMinusFirstThreeMedian'],b['metrics'][key]['lastMinusFirstThreeMedian']
        assert values==dict(default=first/1048576,cap4=last/1048576,candidateMinusDefault=(last-first)/1048576)
controls=[]
for key,value in [('qualification','PASS'),('formalAdmission',True),('rootCause','RESOLVED'),('productChanged',True),('productConfigurationAdopted',True),('mainOnlyClaim',True),('cycles',60),('audioPairs',0)]:
    corrupt=copy.deepcopy(analysis);corrupt[key]=value
    try:guard(corrupt)
    except(AssertionError,KeyError):controls.append(dict(id=key,status='PASS_REJECTED'))
    else:raise AssertionError('FALSE_PROMOTION_ACCEPTED:'+key)
corrupt=copy.deepcopy(analysis);corrupt['arms'][0]['rows']=corrupt['arms'][0]['rows'][9:]
try:guard(corrupt)
except AssertionError:controls.append(dict(id='cropped-fixed-warm-window',status='PASS_REJECTED'))
else:raise AssertionError('CROPPED_ROWS_ACCEPTED')
hashes=analysis['hashes']|{str(BASE/'analysis.json'):sha(BASE/'analysis.json'),str(Path(__file__).resolve()):sha(__file__)}
audit=dict(identity='r16-node-cap4-memory-pair-audit/1',status='PASS_INDEPENDENT_FIXED_PAIR_DIAGNOSTIC_ONLY',
    cases=[dict(id=k,status='PASS')for k in ['all-current-source-and-artifact-bindings','all78-original-workload-retirements-and-uncropped-fixed-records',
        'separate-owned-main-renderer-and-GPUprocess-residency','independent72series-median-slope-and-pair-delta-recomputation','nine-false-promotion-and-cropping-rejections']],
    controls=controls,hashes=hashes,recomputedSeries=recomputed,comparisons=analysis['comparisons'],mainMaximumNewSpaceBytes=[a['mainMaximumNewSpaceBytes']for a in analysis['arms']],
    cycles=78,frames=9360,ticks=analysis['ticks'],audioPairs=2496,processBoundaries=158,
    productChanged=False,productConfigurationAdopted=False,mainOnlyClaim=False,rootCause='UNRESOLVED',qualification='NOT_RUN',formalAdmission=False,
    limitations=analysis['limitations'])
with(BASE/'audit-result.json').open('x',encoding='utf8')as f:json.dump(audit,f,indent=2)
print(json.dumps(dict(status=audit['status'],cases=5,rejections=len(controls),series=recomputed,bindings=len(hashes),mainMaximumNewSpaceBytes=audit['mainMaximumNewSpaceBytes'],treeGrowthMiB=[dict(dpi=c['finalDpi'],**c['growthMiB']['treeRss'])for c in audit['comparisons']])))
