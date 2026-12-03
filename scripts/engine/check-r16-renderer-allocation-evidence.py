"""Rehash historical allocation evidence and independently fold sampled sizes."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

base=Path('artifacts/engine-functional/r16-renderer-allocation-evidence')
base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base)).resolve()
gate_path=Path(sys.argv[1]);gate=json.loads(gate_path.read_text())
root=Path(gate['cases'][0]['details']['output'])
snapshot=root/'audio-output-before-live-loop-reuse.ts'
inputs=[Path(__file__),gate_path,snapshot,root/'renderer-allocation-analysis.json']
cases=[]
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def check(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})
def closure():
    assert gate['status']=='PASS' and not gate['changedInputs']
    for p,h in (gate['hashes']|gate['artifactHashes']).items():
        source=snapshot if p.replace('\\','/').endswith('studio/electron/renderer/native-audio-output-v2.ts') else p
        assert sha(source)==h,p
    start=read(root/'allocation-start.json');assert start['sampling']=={'samplingInterval':65536,'stackDepth':32,'includeObjectsCollectedByMajorGC':True,'includeObjectsCollectedByMinorGC':True}
    assert start['samplingReply']=={}
    analysis=read(root/'renderer-allocation-analysis.json');assert analysis['status']=='ANALYZED'
    for p,h in analysis['hashes'].items():assert sha(p)==h,p
    return {'scope':'Exact pre-fix audio source preserved and rehashed; profile is historical, not new product qualification.','sampling':start['sampling']}
check('exact-source-profile-map-and-sampling-configuration',closure)
def workload():
    cycles=read(root/'cycles.json');assert len(cycles)==6
    for i,c in enumerate(cycles):
        assert c['cycle']==i and len(c['frames'])==c['completedFrames']==120
        assert len({f['captureSha256'] for f in c['frames']})==120 and c['committedTicks']>=120
        assert all(f['dpi']==[1,1.5,2][(i+(f['frame']>=60))%3] for f in c['frames'])
        assert c['audioReady']['liveCursors']==32 and c['audioReady']['starts']==32*(i+1) and c['audioReady']['decodes']==4*(i+1)
        assert c['audioClosed']['liveCursors']==0 and not c['audioClosed']['contexts']
        assert not [p for p in c['afterCloseTree']['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']]
    identity={(c['afterCloseTree']['rootPid'],c['afterCloseTree']['rootBirth']) for c in cycles};assert len(identity)==1
    observations=read(root/'process-observations.json');assert len(observations)==19
    for o in observations:
        a=o['attempts'];assert 1<=len(a)<=3 and all(x['error'] for x in a[:-1]) and not a[-1]['error']
        t=json.loads(a[-1]['stdout']);assert t['status']=='MEASURED' and t['version']=='owned-process-tree/2' and (t['rootPid'],t['rootBirth']) in identity
    return {'frames':720,'ticks':sum(c['committedTicks'] for c in cycles),'observations':19,'retiredAudioSources':192}
check('six-original-mixed-workload-cycles-and-lifetime',workload)
def profiles():
    analysis=read(root/'renderer-allocation-analysis.json');assert len(analysis['summaries'])==6
    previous=0;rows=[]
    for i,summary in enumerate(analysis['summaries']):
        capture=read(root/f'renderer-allocations-{i}.json');assert capture['cycle']==i and capture['started']<=capture['completed']
        p=capture['reply']['profile'];nodes={}
        def walk(n):
            assert n['id'] not in nodes;nodes[n['id']]=n
            for c in n['children']:walk(c)
        walk(p['head']);samples=p['samples'];ordinals={s['ordinal'] for s in samples}
        assert len(ordinals)==len(samples) and all(s['nodeId'] in nodes for s in samples)
        assert summary['treeNodes']==len(nodes) and summary['samples']==len(samples)
        assert summary['estimatedSelfBytes']==sum(n['selfSize'] for n in nodes.values())
        assert summary['estimatedSampleBytes']==sum(s['size'] for s in samples)
        assert summary['newEstimatedSampleBytes']==sum(s['size'] for s in samples if s['ordinal']>previous)
        assert sum(s['estimatedBytes'] for s in summary['bySource'])==summary['estimatedSelfBytes']
        for top in summary['topCallsites']:assert top['estimatedSelfBytes']==nodes[top['id']]['selfSize']
        previous=max(ordinals);rows.append({'cycle':i,'estimatedAllocatedMiB':summary['estimatedSelfBytes']/1048576})
    return {'cumulativeEstimates':rows,'meaning':'Allocated including collected objects; not retained memory/RSS. Source mappings verified against exact embedded source by analyzer.'}
check('independent-profile-node-sample-and-source-total-fold',profiles)
report={'identity':'r16-renderer-allocation-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','cases':cases,'hashes':{str(p):sha(p) for p in inputs}}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases}))
sys.exit(0 if report['status']=='PASS' else 1)
