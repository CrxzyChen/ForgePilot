"""Audit a failed compact observer control without qualifying its partial RSS."""
from pathlib import Path
import json,hashlib,sys,tempfile,traceback
from PIL import Image
base=Path('artifacts/engine-functional/r16-studio-heap-comparison');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base)).resolve()
report={'identity':'r16-studio-heap-comparison/1','status':'FAIL','qualification':'NOT_RUN','cases':[],'hashes':{}}
def sha(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def read(path):return json.loads(Path(path).read_text(encoding='utf8'))
def bind(path):report['hashes'][str(path)]=sha(path)
try:
    base_path,failed_path,audit_path=map(Path,sys.argv[1:4])
    baseline,failed,audit=map(read,[base_path,failed_path,audit_path])
    assert baseline['cases'][0]['status']=='PASS' and audit['status']=='PASS' and len(audit['cases'])==7
    assert failed['status']=='FAIL' and len(failed['failures'])==2
    assert not baseline['changedInputs'] and not failed['changedInputs'] and not failed['skips']
    for record in [baseline,failed]:
        for path,h in (record['hashes']|record['artifactHashes']).items():
            assert sha(path)==h,path
            report['hashes'][path]=h
    for path,h in audit['hashes'].items():assert sha(path)==h,path
    for path in [base_path,failed_path,audit_path]:bind(path)
    baseline_root=Path(baseline['cases'][0]['details']['receipt']).parent
    failed_root=next(Path(p).parent for p in failed['artifactHashes'] if p.endswith('workbench-result.json'))
    probe=(baseline_root/'probe.mjs').read_text(encoding='utf8')
    expected=probe.replace(json.dumps(str(baseline_root))[1:-1],json.dumps(str(failed_root))[1:-1])
    original='window.aiGameStudio.workspace.onRuntimeState(s=>{window.lifecycleRuntime='
    compact='window.aiGameStudio.workspace.onRuntimePublication(p=>{const s=p.runtime;window.lifecycleRuntime='
    assert expected.count(original)==1
    expected=expected.replace(original,compact).replace('Six-cycle precise unforced heap diagnostic.','Six-cycle compact-publication telemetry control with precise unforced heap counters.')
    assert expected==(failed_root/'probe.mjs').read_text(encoding='utf8'),'UNDECLARED_PROBE_DIFFERENCE'
    reuse=read(failed_root/'build-reuse.json');assert Path(reuse['receipt']).resolve()==base_path.resolve()
    assert reuse['sha256']==sha(base_path) and reuse['verifiedArtifacts']>0 and reuse['memoryQualification']=='NOT_REUSED'
    assert Path(reuse['priorRoot']).resolve()==(baseline_root/'app/dist/electron').resolve()
    report['cases'].append({'id':'current-identical-build-and-exact-one-observer-change','status':'PASS'})
    result=read(failed_root/'workbench-result.json');assert result['status']=='FAIL' and result['cycles']==2 and not result['errors']
    cycles=read(failed_root/'cycles.json');assert len(cycles)==2
    for i,c in enumerate(cycles):
        assert c['cycle']==i and c['completedFrames']==len(c['frames'])==120
        assert c['committedTicks']>=120 and c['lastTick']-c['firstTick']==c['committedTicks']
        assert len({f['captureSha256'] for f in c['frames']})==120
        assert c['audioReady']['liveCursors']==32 and c['audioClosed']['contexts']==[] and c['audioClosed']['liveCursors']==0
        assert c['audioClosed']['starts']==c['audioClosed']['stops']==32*(i+1)
        assert c['retiredObserver']=={'width':0,'height':0}
        assert not [p for p in c['afterCloseTree']['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']]
    pending=read(failed_root/'cycle-2-pending.json');assert pending['cycle']==2 and len(pending['frames'])==120
    assert len({f['captureSha256'] for f in pending['frames']})==120
    for i,frames in enumerate([cycles[0]['frames'],cycles[1]['frames'],pending['frames']]):
        for n,f in enumerate(frames):
            dpi=[1,1.5,2][(i+(n>=60))%3]
            assert f['frame']==n and f['dpi']==dpi and f['physical']==[200*dpi,24*dpi]
            assert f['captures'][-1]['sha256']==f['captureSha256']
    report['cases'].append({'id':'two-completed-cycles-and-third-120-frame-prefix-not-six-cycles','status':'PASS','closedCycles':2,'recordedDistinctCaptures':360,'verifiedClosedCursorPairs':64})
    pixels=[]
    for i,dpi in enumerate([1.5,2,1]):
        geometry=read(failed_root/f'capture-pair-{dpi}-geometry.json')
        assert geometry['cycle']==i and geometry['before']==geometry['after'] and geometry['zoom']==dpi
        paths=[failed_root/f'capture-pair-{dpi}-{kind}.png' for kind in ['cdp','electron']]
        with Image.open(paths[0]) as a,Image.open(paths[1]) as b:
            assert a.size==b.size==(200*dpi,24*dpi)
            left=list(a.convert('RGBA').get_flattened_data());right=list(b.convert('RGBA').get_flattened_data())
            count=sum(x!=y for x,y in zip(left,right));maximum=max(abs(x-y) for p,q in zip(left,right) for x,y in zip(p,q))
            assert (count==0) if dpi!=1 else (count>0)
        pixels.append({'dpi':dpi,'differentPixels':count,'maxChannelDifference':maximum,'geometryUnchanged':True})
    assert 'AssertionError' in result['failure'] and 'to be strictly deep-equal' in result['failure']
    assert '2 !== 6' in failed['cases'][1]['error']
    report['cases'].append({'id':'actual-static-capture-pair-mismatch-retained-without-tolerance-or-success-retry','status':'PASS','pixels':pixels})
    heap=read(failed_root/'heap-states.json');assert len(heap)==5
    for i,c in enumerate(cycles):assert heap[2*i+1]==c['liveHeap'] and heap[2*i+2]==c['closedHeap']
    report['cases'].append({'id':'partial-heap-observations-not-used-for-memory-comparison','status':'PASS','boundaries':5,'memoryComparison':'NOT_RUN_INCOMPLETE_CONTROL'})
    report['scope']='Evidence integrity only. Baseline six-cycle RSS still FAIL. Compact control failed at third static pair, so no improvement or six-cycle memory comparison is claimed. Capture disagreement does not by itself establish a product pixel bug or its cause.'
    report['status']='PASS'
except Exception:report['error']=traceback.format_exc()
bind(__file__)
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'status':report['status'],'path':str(out/'result.json'),'cases':report['cases'],'error':report.get('error')}))
sys.exit(0 if report['status']=='PASS' else 1)
