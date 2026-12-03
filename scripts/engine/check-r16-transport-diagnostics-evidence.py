"""Audit native memory and isolated delivery comparisons, never RSS qualification."""
import hashlib,json,statistics,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'artifacts/engine-functional/r16-transport-diagnostics-evidence';base.mkdir(exist_ok=True)
OUT=Path(tempfile.mkdtemp(prefix='run-',dir=base));bindings={};cases=[]
def bind(path,expected=None):
    p=ROOT/path
    with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
    assert expected is None or h==expected,str(p)
    bindings[str(p)]=h;return p
def read(path):return json.loads(bind(path).read_text(encoding='utf8'))
def gate(path,count):
    g=read(path);assert g['status']=='PASS' and len(g['cases'])==count
    assert g['changedInputs']==g['skips']==g['failures']==[]
    for p,h in (g['hashes']|g['artifactHashes']).items():bind(p,h)
    return g
def workload(folder,count):
    raw=read(folder/'workbench-result.json');rows=read(folder/'cycles.json')
    assert raw['status']=='PASS' and raw['errors']==[] and len(rows)==raw['cycles']==count
    parent=None
    for i,r in enumerate(rows):
        assert r['cycle']==i and r['completedFrames']==len(r['frames'])==120
        assert len({f['captureSha256'] for f in r['frames']})==120
        assert r['committedTicks']==r['lastTick']-r['firstTick']>=120
        assert r['audioClosed']['starts']==r['audioClosed']['stops']==(i+1)*32
        assert r['audioClosed']['contexts']==[] and r['audioClosed']['liveCursors']==0
        for n,f in enumerate(r['frames']):assert f['dpi']==[1,1.5,2][(i+(n>=60))%3]
        t=r['afterCloseTree'];identity=(t['rootPid'],t['rootBirth']);parent=parent or identity
        assert identity==parent and t['status']=='MEASURED' and t['rssBytes']==sum(p['rssBytes'] for p in t['processes'])
        assert all(p['snapshotBirth']==p['birthFileTime100ns'] for p in t['processes'])
    return {'cycles':count,'frames':count*120,'ticks':sum(r['committedTicks'] for r in rows),'audioPairs':count*32,'parent':parent}
def native():
    g=gate(sys.argv[1],1);folder=Path(g['cases'][0]['details']['output']);w=workload(folder,6)
    analysis_path=folder/'native-memory-analysis.json';a=read(analysis_path)
    for p,h in a['hashes'].items():bind(p,h)
    dumps=read(folder/'memory-dumps.json');trace=read(folder/'trace-result.json')
    assert len(dumps)==len(a['samples'])==6 and trace['forcedGc']==False and trace['status']=='COLLECTED'
    rows=[]
    for i,(sample,dump) in enumerate(zip(a['samples'],dumps)):
        assert sample['label']==dump['label']=='closed-'+str(i) and dump['result']['success']
        assert dump['stageDom']['nodes']==1421 and dump['stageDom']['documents']==3
        by_pid={p['pid']:p for p in dump['tree']['processes']}
        renderer=next(r for r in sample['rows'] if r['type']=='Tab');gpu=next(r for r in sample['rows'] if r['type']=='GPU')
        for r in sample['rows']:assert r['rssBytes']==by_pid[r['pid']]['rssBytes']
        alloc=renderer['allocators']
        rows.append({'label':sample['label'],'dpi':dump['geometry']['dpi'],'dom':dump['stageDom'],
            'rendererRssBytes':renderer['rssBytes'],'gpuRssBytes':gpu['rssBytes'],
            'newSpace':alloc['v8/main/heap/new_space'],'oldSpace':alloc['v8/main/heap/old_space'],
            'blink':alloc['blink_gc/main/heap'],'gpuMalloc':gpu['allocators']['malloc'],
            'gpuTransferCache':gpu['allocators']['gpu/transfer_cache']})
    return {'receipt':sys.argv[1],'analysis':str(analysis_path),**w,'rows':rows,
        'limits':'Tracing perturbs memory; allocator hierarchies/shared aliases overlap. No sum into RSS, leak claim, causal optimization comparison or qualification.'}
def capture():
    g=gate(sys.argv[2],1);d=g['cases'][0]['details'];folder=Path(d['output']);w=workload(folder,1)
    manifest=read(d['specialization']);original=bind(manifest['original'],manifest['originalSha256']).read_text(encoding='utf8')
    candidate=bind(manifest['candidate'],manifest['candidateSha256']).read_text(encoding='utf8')
    reconstructed=original
    for change in manifest['edits']:
        assert reconstructed.count(change['before'])==1
        reconstructed=reconstructed.replace(change['before'],change['after'],1)
    assert reconstructed==candidate and manifest['productChange']==False
    packets=read(d['packetFile']);assert len(packets)==len(d['rows'])==128
    assert sum(r['status']=='running' for r in d['rows'])==124
    assert sum(r['render']=='replace' for r in d['rows'])==5 and sum(r['render']=='reuse' for r in d['rows'])==123
    failure_path='artifacts/engine-functional/R16/runtime-port-stream/run-k8NdO8/result.json';failed=read(failure_path)
    assert failed['status']=='FAIL' and len(failed['failures'])==1 and 'Unable to deserialize cloned data' in failed['failures'][0]['error']
    for p,h in failed['artifactHashes'].items():bind(p,h)
    return {'receipt':sys.argv[2],**w,'packets':128,'running':124,'replace':5,'reuse':123,'failedCapture':failure_path,
      'limits':'Historical capture-tool failure preserved; its old script hash is not claimed current. V8 bytes are decoded only by the same installed Electron version. No controller delta, malformed delivery, cancellation or refresh evidence.'}
def comparison():
    g=gate(sys.argv[3],6);parents=set();versions=None;arms={'bridge':[],'port':[]}
    for case in g['cases']:
        d=case['details'];r=read(d['receipt']);p=read(Path(d['receipt']).parent/'process.json')
        assert p['exit']==0 and p['pid']==r['parent']['pid']
        identity=(r['parent']['pid'],r['parent']['creationTime']);assert identity not in parents;parents.add(identity)
        versions=versions or r['versions'];assert r['versions']==versions
        assert r['warmDeepValueComparisons']==128 and r['batches']==30 and r['messages']==3840 and r['maximumOutstandingPackets']==128
        assert r['packetCoverage']=={'running':124,'maximumTick':124,'maximumAudioVoices':32,'renderKinds':{'replace':5,'reuse':123}}
        assert [v['batch'] for v in r['acknowledgments']]==list(range(1,31))
        assert all(v['count']==128 for v in r['acknowledgments'])
        profile=read(d['profile'])['profile'];seen=set();total=0
        def visit(node):
            nonlocal total
            assert node['id'] not in seen and node['selfSize']>=0;seen.add(node['id']);total+=node['selfSize']
            for child in node['children']:visit(child)
        visit(profile['head'])
        assert total==r['estimatedBytes'] and len(seen)==r['nodes'] and len(profile['samples'])==r['samples']>0
        ordinals=set()
        for s in profile['samples']:
            assert s['nodeId'] in seen and s['size']>0 and s['ordinal'] not in ordinals;ordinals.add(s['ordinal'])
        arms[r['mode']].append({'receipt':d['receipt'],'parent':r['parent'],'estimatedBytes':total,'measuredMs':r['measuredMs']})
    assert len(arms['bridge'])==len(arms['port'])==3
    medians={k:{'estimatedBytes':statistics.median(r['estimatedBytes'] for r in rows),'measuredMs':statistics.median(r['measuredMs'] for r in rows)} for k,rows in arms.items()}
    return {'receipt':sys.argv[3],'arms':arms,'medians':medians,'medianAllocationReductionPercent':100*(1-medians['port']['estimatedBytes']/medians['bridge']['estimatedBytes']),
      'versions':versions,'parents':6,'warmCompleteValueComparisons':768,'measuredDeliveries':23040,
      'limits':'Installed isolated mechanism, captured replace/reuse stream and original decoder only; warm exact values checked separately from timed batches. Not ordinary product transport, RSS, GPU, latency or full qualification.'}
for name,fn in [('current-native-memory-workload-and-capacity',native),('exact-current-runtime-stream-capture',capture),('six-independent-isolated-transport-parents',comparison)]:
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
bind(Path(__file__))
report={'identity':'r16-transport-diagnostics-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':bindings,'qualification':'NOT_RUN','productTransportAdopted':False}
(OUT/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(report['status'],OUT/'result.json');sys.exit(0 if report['status']=='PASS' else 1)
