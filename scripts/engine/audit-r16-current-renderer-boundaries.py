"""Independent data coverage/math audit; current diagnostic is not acceptance."""
import copy,hashlib,json,sys
from pathlib import Path
BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def median(values):
    v=sorted(values);n=len(v)
    return v[n//2]if n%2 else(v[n//2-1]+v[n//2])/2
analysis=read(BASE/'analysis.json');spec=read(BASE/'contract.json');actor=Path(spec['actor'])
assert analysis['status']=='PASS_CURRENT_NATURAL_PRECISION_DIAGNOSTIC_ONLY'
for p,h in analysis['hashes'].items():assert sha(p)==h,p
gate=read(analysis['collection']);assert gate['status']=='PASS'and not gate['changedInputs']and not gate['skips']
assert len(analysis['cases'])==5 and all(c['status']=='PASS'for c in analysis['cases'])
cycles=read(actor/'cycles.json');precision=read(actor/'precise-closed.json')
observations=read(actor/'process-observations.json');parent=read(actor/'parent-identity.json')
assert len(cycles)==len(precision)==len(analysis['rows'])==39 and len(observations)==79
identities=set();recomputed=0
for i,(c,p,row)in enumerate(zip(cycles,precision,analysis['rows'])):
    assert c['cycle']==p['cycle']==row['cycle']==i
    o=next(o for o in observations if o['label']=='after-close-'+str(i))
    assert p['startedAt']>=o['attempts'][-1]['completedAt']
    original=json.loads(o['attempts'][-1]['stdout']);assert original==c['afterCloseTree']
    tab_pids=[m['pid']for m in c['afterClose']if m['type']=='Tab'];assert len(tab_pids)==1
    tab=next(t for t in original['processes']if t['pid']==tab_pids[0]);identities.add((tab['pid'],tab['birthFileTime100ns']))
    browser=next(t for t in original['processes']if t['pid']==parent['pid'])
    assert row['rendererRss']==tab['rssBytes']and row['rendererPrivate']==tab['privateBytes']and row['browserRss']==browser['rssBytes']and row['treeRss']==original['rssBytes']
    assert row['finalDpi']==c['liveTransitionDpi']
    for k,v in p['heap'].items():assert row[k]==v
    for k,v in p['dom'].items():assert row[k]==v
    assert row['precisionDurationMs']==p['completedAt']-p['startedAt']
    assert c['completedFrames']==len(c['frames'])==120 and len({f['captureSha256']for f in c['frames']})==120
    assert c['audioClosed']['starts']==c['audioClosed']['stops']==(i+1)*32
assert len(identities)==1 and list(next(iter(identities)))==analysis['rendererPidAndBirth']
for g in analysis['measuredByFinalDpi']:
    selected=[r for r in analysis['rows']if r['cycle']>=9 and r['finalDpi']==g['finalDpi']]
    assert len(selected)==10
    indices=[r['cycle']for r in selected]
    for key,s in g['metrics'].items():
        values=[r[key]for r in selected]
        assert s['samples']==values and s['cycles']==indices
        assert s['firstThreeMedian']==median(values[:3])and s['lastThreeMedian']==median(values[-3:])
        assert s['lastMinusFirstThreeMedian']==median(values[-3:])-median(values[:3])
        slopes=[]
        for i in range(10):
            for j in range(i+1,10):slopes.append((values[j]-values[i])/(indices[j]-indices[i]))
        assert s['theilSenPerReopenCycle']==median(slopes);recomputed+=1

def admission_guard(d):
    if d['productChanged']is not False or d['configurationChanged']is not False:raise ValueError('product scope')
    if d['qualification']!='NOT_RUN'or d['formalAdmission']is not False or d['rootCause']!='UNRESOLVED':raise ValueError('false promotion')
    if d['cycles']!=39 or d['frames']!=4680 or d['audioPairs']!=1248 or d['precisionReads']!=40 or d['processBoundaries']!=79:raise ValueError('work scope')
    if len(d['rows'])!=39:raise ValueError('cropped rows')
    if d['rendererPidAndBirth']!=analysis['rendererPidAndBirth']:raise ValueError('different cohort')
    if len(d['staticRowPixels'])!=3:raise ValueError('row pixel coverage')
admission_guard(analysis)
controls=[]
for key,value in [('qualification','PASS'),('formalAdmission',True),('rootCause','RESOLVED'),('productChanged',True),('configurationChanged',True),('cycles',30),('rows',analysis['rows'][9:]),('rendererPidAndBirth',[0,'0'])]:
    wrong=copy.deepcopy(analysis);wrong[key]=value
    try:admission_guard(wrong)
    except ValueError:controls.append(dict(field=key,status='PASS_REJECTED'))
    else:raise AssertionError('False evidence admitted:'+key)
hashes=analysis['hashes']|{str(BASE/'analysis.json'):sha(BASE/'analysis.json'),str(Path(__file__).resolve()):sha(__file__)}
result=dict(identity='r16-current-renderer-boundary-audit/1',status='PASS_CURRENT_NATURAL_PRECISION_DIAGNOSTIC_ONLY',
    cases=[dict(id=k,status='PASS')for k in['all-source-and-artifact-bindings','same-birth-process-cohort-and-original-sample-order','all39-uncropped-workloads-and30-measured-records','independent36-series-median-and-slope-recomputation','eight-false-promotion-rejections']],
    controls=controls,recomputedSeries=recomputed,summary=analysis['summary'],hashes=hashes,cycles=39,frames=4680,ticks=analysis['ticks'],audioPairs=1248,processBoundaries=79,precisionReads=40,productChanged=False,qualification='NOT_RUN',rootCause='UNRESOLVED',formalAdmission=False)
assert recomputed==36
with(BASE/'audit-result.json').open('x',encoding='utf8')as f:json.dump(result,f,indent=2)
print(json.dumps(dict(root=str(BASE),status=result['status'],cases=5,controls=8,series=recomputed,bindings=len(hashes),summary=result['summary'])))
