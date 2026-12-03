"""Audit three ordinary, untraced host-clock runs; never infer frame/GPU budgets."""
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile

def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def stats(v):
    v=sorted(v)
    return {'samples':len(v),'meanMs':sum(v)/len(v),'p95Ms':v[math.ceil(.95*len(v))-1],
            'p99Ms':v[math.ceil(.99*len(v))-1],'minMs':v[0],'maxMs':v[-1]}

gate_path=Path(sys.argv[1]);gate=read(gate_path)
base=Path('artifacts/engine-functional/r16-studio-host-clock-validation-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base));cases=[]
def check(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})

def closure():
    assert gate['status']=='PASS' and not gate['changedInputs'] and not gate['skips']
    assert [c['id'] for c in gate['cases']]==[f'ordinary-host-clock-repetition-{i}'for i in (1,2,3)]
    assert all(c['status']=='PASS'for c in gate['cases'])
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert sha(p)==h,p
    probe=Path('scripts/engine/r16-studio-host-clock-validation-probe.mjs').read_text()
    for forbidden in ['Tracing.start','globalThis.setTimeout=','threads.Worker=','native-start-held','HeapProfiler.collectGarbage','max-semi-space-size','force-gpu-mem-available-mb']:
        assert forbidden not in probe,forbidden
    return{'repetitions':3,'currentSourceAndBinaryHashes':True,'timerOrStartupInjection':False,'globalTracing':False}
check('current-ordinary-build-and-three-untraced-repetitions',closure)

identities=[]
for index,c in enumerate(gate['cases'],1):
    def run(c=c,index=index):
        root=Path(c['details']['receipt']).parent;r=read(root/'result.json')
        assert r['status']=='PASS'and not r['errors'] and not (root/'trace.json').exists()
        assert r['measuredMainEnd']>r['measuredMainStart']
        blocks={}
        for name,count in [('warm',120),('measured',600)]:
            b=r[name];assert b==read(root/(name+'.json'))
            assert b['lastTick']-b['firstTick']==count and len(b['rows'])>=count
            texts=[]
            for row in b['rows']:
                assert row['nodes']==24 and row['viewport']==[1280,720] and row['dpi']==1 and not row['errors']
                assert row['runtime']['status']=='running'
                a=row['audio'];assert a['starts']==a['liveCursors']==32 and a['stops']==0 and a['decodes']==4
                assert len(a['contexts'])==1 and a['contexts'][0]['state']=='running'
                tick=int(row['text'].split()[-1]);assert row['text'].startswith('当前 Tick ') and tick%60==0
                if not texts or texts[-1]!=tick:texts.append(tick)
            assert all(b-a==60 for a,b in zip(texts,texts[1:]))
            blocks[name]={'ticks':count,'callbacks':len(b['rows']),'callbackSpanMs':b['rows'][-1]['raf']-b['rows'][0]['raf'],'textTicks':texts}
        m=r['measured'];ps=r['tickPublications'];assert len(ps)<4000 and ps==read(root/'tick-publications.json')
        selected={}
        for p in ps:
            if m['firstTick']<p['tick']<=m['lastTick']:selected.setdefault(p['tick'],p)
        assert sorted(selected)==list(range(m['firstTick']+1,m['lastTick']+1))
        publications=list(selected.values());assert all(p['status']=='running'for p in publications)
        assert len({(p['sessionId'],p['generation'])for p in publications})==1
        trees={}
        for o in r['observations']:
            sample=json.loads(o['attempts'][-1]['stdout']);assert not o['attempts'][-1]['error']
            assert sample['status']=='MEASURED' and sample==r[o['label']+'Tree']
            assert sample['rssBytes']==sum(p['rssBytes']for p in sample['processes'])
            assert all(p['status']=='MEASURED'and p['snapshotBirth']==p['birthFileTime100ns']for p in sample['processes'])
            trees[o['label']]=sample
        assert set(trees)=={'initial','warm','end','closed'}
        identity=(trees['initial']['rootPid'],trees['initial']['rootBirth']);identities.append(identity)
        assert all((t['rootPid'],t['rootBirth'])==identity for t in trees.values())
        native={'game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe'}
        for stage in ('warm','end'):assert {p['name']for p in trees[stage]['processes']if p['name']in native}==native
        assert not [p for p in trees['closed']['processes']if p['name']in native]
        assert r['retiredAudio']=={'starts':32,'stops':32,'decodes':4,'contexts':[],'liveCursors':0}
        key=lambda p:(p['pid'],p['birthFileTime100ns'])
        warm={key(p):p for p in trees['warm']['processes']};end={key(p):p for p in trees['end']['processes']}
        common=[{'identity':k,'name':end[k]['name'],'cpuDeltaMs':end[k]['cpuMs']-warm[k]['cpuMs']}for k in end.keys()&warm.keys()]
        assert all(p['cpuDeltaMs']>=0 for p in common)
        return{'root':str(root),'parentIdentity':identity,'blocks':blocks,
                'measuredMainSpanMs':r['measuredMainEnd']-r['measuredMainStart'],
                'advanceAsyncDuration':stats([p['durationMs']for p in publications]),
                'publicTickArrivalInterval':stats([b['at']-a['at']for a,b in zip(publications,publications[1:])]),
                'processCpu':{'commonProcesses':common,'newIdentities':list(end.keys()-warm.keys()),'retiredIdentities':list(warm.keys()-end.keys()),
                              'scope':'Wider OS sample boundaries; no exclusive-frame or budget inference, and no silent exclusion of transient children.'},
                'nativeChildrenAfterClose':0,'audioPairs':32,'completedFrames':'NOT_RUN','gpuMainPass':'NOT_RUN'}
    check(f'ordinary-untraced-run-{index}-workload-publication-and-retirement',run)

def distinct():
    assert len(identities)==len(set(identities))==3
    return{'distinctParentIdentities':identities,'sharedSourceBuild':True}
check('three-distinct-parent-lifetimes',distinct)
report={'identity':'r16-studio-host-clock-validation-evidence/1','status':'PASS'if all(c['status']=='PASS'for c in cases)else'FAIL',
        'qualification':'NOT_RUN','cases':cases,'hashes':{str(p):sha(p)for p in [Path(__file__),gate_path]}}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),**report}))
sys.exit(0 if report['status']=='PASS'else 1)
