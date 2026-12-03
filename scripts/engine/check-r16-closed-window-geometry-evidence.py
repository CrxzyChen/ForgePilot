"""Audit paired closed-window geometry observations; never replace qualification."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

base=Path('artifacts/engine-functional/r16-closed-window-geometry-evidence')
base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base)).resolve()
inputs=[Path(__file__),Path('docs/testing/R16-CLOSED-WINDOW-GEOMETRY-DIAGNOSTIC.json'),Path(sys.argv[1])]
cases=[]
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def check(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})
gate=read(sys.argv[1]);root=Path(gate['cases'][0]['details']['output'])
cycles=read(root/'cycles.json');pairs=read(root/'closed-geometry.json')

def closure():
    assert gate['status']=='PASS' and not gate['changedInputs'] and not gate['skips']
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert sha(p)==h,p
    assert 'docs/testing/R16-CLOSED-WINDOW-GEOMETRY-DIAGNOSTIC.json' in gate['hashes']
    result=read(root/'workbench-result.json');assert result['status']=='PASS' and result['cycles']==6 and not result['errors']
    assert len(cycles)==6
    for i,c in enumerate(cycles):
        assert c['cycle']==i and c['completedFrames']==len(c['frames'])==120 and c['committedTicks']>=120
        assert len({f['captureSha256'] for f in c['frames']})==120
        assert all(f['dpi']==[1,1.5,2][(i+(f['frame']>=60))%3] for f in c['frames'])
        assert c['audioReady']['starts']==(i+1)*32 and c['audioReady']['decodes']==(i+1)*4
        assert c['audioReady']['liveCursors']==32 and c['audioClosed']['liveCursors']==0 and c['audioClosed']['contexts']==[]
        assert c['retiredObserver']=={'width':0,'height':0}
    canvas=read(root/'canvas-backing.json');assert canvas['mode']=='baseline'
    for k in ['glyphs','surface']:
        v=canvas[k];assert v['calls']>0 and v['requested']==0
        assert all(not json.loads(a)['willReadFrequently'] for a in v['attributes'])
    return {'cycles':6,'completedFrames':720,'committedTicks':sum(c['committedTicks'] for c in cycles),'canvasOptions':'unchanged'}
check('same-current-build-original-mixed-workload-and-full-retirement',closure)

def paired():
    assert len(pairs)==6
    identity=(pairs[0]['originalTree']['rootPid'],pairs[0]['originalTree']['rootBirth'])
    for i,p in enumerate(pairs):
        assert p['cycle']==i and p['originalTree']==cycles[i]['afterCloseTree']
        dpi=[1.5,2,1][i%3];g=p['originalGeometry']
        assert g['zoom']==dpi and g['contentSize']==[2000*dpi,1600*dpi] and g['renderer'][0]==dpi
        assert p['controlGeometry']==g
        assert p['normalizedGeometry']=={'zoom':1.5,'contentSize':[3000,2400],'renderer':[1.5,2000,1600]}
        assert p['controlStarted']<=p['controlCompleted']<=p['resizeStarted']<=p['resizeCompleted']
        for key in ['originalTree','controlTree','normalizedTree']:
            t=p[key];assert (t['rootPid'],t['rootBirth'])==identity
            assert t['version']=='owned-process-tree/2' and t['status']=='MEASURED'
            assert t['rssBytes']==sum(x['rssBytes'] for x in t['processes'])
            assert not [x for x in t['processes'] if x['name'] in ['game-runtime.exe','ui-runtime-v2.exe']]
        assert int(p['originalTree']['beforeUnixNs'])<int(p['controlTree']['beforeUnixNs'])<int(p['normalizedTree']['beforeUnixNs'])
    observations=read(root/'process-observations.json');assert len(observations)==31
    by_label={o['label']:json.loads(o['attempts'][-1]['stdout']) for o in observations}
    for p in pairs:
        for key,label in [('originalTree','after-close-'),('controlTree','geometry-control-'),('normalizedTree','geometry-normalized-')]:
            assert p[key]==by_label[label+str(p['cycle'])]
    for o in observations:
        a=o['attempts'];assert 1<=len(a)<=3 and all(t['error'] for t in a[:-1]) and not a[-1]['error']
        t=json.loads(a[-1]['stdout']);assert t['status']=='MEASURED' and (t['rootPid'],t['rootBirth'])==identity
    return {'independentParent':identity,'observations':31,'fixedClosedGeometry':[3000,2400],'originalSamplesPreserved':6}
check('original-control-normalized-pairs-and-birth-validated-observations',paired)

def pixel_integrity():
    baseline_path=Path('artifacts/engine-functional/R16/canvas-backing-baseline/run-BNJH0L/result.json')
    inputs.append(baseline_path);b=read(baseline_path);old=Path(b['cases'][0]['details']['output'])
    assert b['status']=='PASS' and not b['changedInputs']
    for p,h in (b['hashes']|b['artifactHashes']).items():
        source=Path(p)
        if source.name=='check-r16-canvas-backing.ts' and sha(source)!=h:source=old/'runner-before-scope-wording.ts';inputs.append(source)
        assert sha(source)==h,p
    for dpi in ['1','1.5','2']:
        with Image.open(root/f'capture-pair-{dpi}-cdp.png') as a,Image.open(old/f'capture-pair-{dpi}-cdp.png') as b:
            assert a.size==b.size and a.convert('RGBA').tobytes()==b.convert('RGBA').tobytes()
    return {'DPR':[1,1.5,2],'staticComposedPixels':'byte-identical-to-original-baseline'}
check('all-three-live-DPR-static-pixels-retain-original-baseline',pixel_integrity)

def native_trace():
    p=root/'native-memory-analysis.json';inputs.append(p);a=read(p)
    assert a['status']=='ANALYZED' and len(a['samples'])==6
    for p,h in a['hashes'].items():assert sha(p)==h,p
    return {'dumps':6,'scope':'All taken after normalized sample; overlapping native allocator sizes are not physical RSS.'}
check('complete-normalized-native-memory-trace-association',native_trace)
growth={key:[(p[key]['rssBytes']-pairs[0][key]['rssBytes'])/1048576 for p in pairs] for key in ['originalTree','controlTree','normalizedTree']}
deltas=[{'cycle':p['cycle'],'originalDpi':p['originalGeometry']['zoom'],
         'noOpDeltaMiB':(p['controlTree']['rssBytes']-p['originalTree']['rssBytes'])/1048576,
         'resizeDeltaMiB':(p['normalizedTree']['rssBytes']-p['controlTree']['rssBytes'])/1048576} for p in pairs]
report={'identity':'r16-closed-window-geometry-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','scope':'Paired diagnostic; original failures/thresholds unchanged. Order,elapsed time and reader overhead prevent sole-cause inference.',
        'cases':cases,'growthMiB':growth,'pairedDeltas':deltas,'hashes':{str(p):sha(p) for p in inputs}}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases,'growthMiB':growth,'pairedDeltas':deltas}))
sys.exit(0 if report['status']=='PASS' else 1)
