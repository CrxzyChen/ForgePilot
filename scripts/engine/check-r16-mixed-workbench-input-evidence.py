"""Audit complete Workbench semantic traces; no physical-input/performance claim."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

base=Path('artifacts/engine-functional/r16-mixed-workbench-input-evidence')
base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base)).resolve()
cases,samples=[],[]
inputs=[Path(__file__),Path('docs/testing/R16-MIXED-WORKBENCH-INPUT-TRACE.json')]
def read(path):return json.loads(Path(path).read_text(encoding='utf8'))
def sha(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def check(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})
def route(row):
    assert row['reply']['ok']
    assert row['completedAt']>=row['startedAt']
    return row['reply']['value']['routed']
def journey(path):
    gate=read(path);inputs.append(path)
    assert gate['status']=='PASS' and not gate['changedInputs']
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert sha(p)==h,p
    for p in ['scripts/engine/r16-mixed-workbench-input-probe.mjs','scripts/engine/owned-process-observer-source.ts','scripts/engine/owned-process-tree.py','docs/testing/R16-MIXED-WORKBENCH-INPUT-TRACE.json']:
        assert p in gate['hashes'],p
    build_path = gate['cases'][0]['details'].get('buildReceipt', 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json')
    assert build_path in gate['hashes']
    for p,h in (read(build_path)['hashes']|read(build_path)['artifactHashes']).items():assert gate['hashes'].get(p)==h,p
    root=Path(gate['cases'][0]['details']['receipt']).parent
    result=read(root/'result.json');assert result['status']=='PASS' and not result['errors']
    assert len(result['cases'])==9 and all(c['status']=='PASS' for c in result['cases'])
    by_id={c['id']:c for c in result['cases']}
    dpi=result['dpi'];assert dpi in [1,1.5,2]
    manifest=read(root/'project/scripts/runtime.json');assert manifest['version']=='game-project/10'
    assert manifest['audio']['version']=='native-scene-audio/2'
    assert len(read(root/'project/audio/voices.json')['voices'])==32
    assert len([n for n in read(root/'project/ui/main.ui.json')['nodes'] if n['id'].startswith('row-')])==200
    initial=result['cases'][0]['snapshot'];assert initial['viewport']==[1280,720] and initial['text']=='触发0' and len(initial['rows'])==20
    for c in result['cases'][:-1]:
        s=c['snapshot'];assert not s['errors'] and s['dpi']==dpi
        assert s['audio']['starts']==32 and s['audio']['stops']==0 and s['audio']['decodes']==4 and s['audio']['liveCursors']==32
    boundary=by_id['actual-pointer-half-open-and-clipped-list-boundaries']
    expected=['row-000','row-000','row-001',None,None,'row-000','row-001','row-020',None]
    assert len(boundary['boundaries'])==9
    for row,target in zip(boundary['boundaries'],expected):
        routed=route(row['reply']);assert routed['activated']==row['expected']==target
        assert row['game']==(target is None)
        actual=row['reply']['args'][2]['event']['point']
        assert all(abs(a-b)<=1/dpi for a,b in zip(actual,row['point']))
    clipped=boundary['clipped']['rows'];assert len(clipped)==21
    assert clipped[0]['rect']['height']==clipped[-1]['rect']['height']==12
    wheel_sends=[s for s in result['sends'] if s.get('nativeType')=='wheel']
    assert len(wheel_sends)>=8
    for sent in wheel_sends:
        received=[r for r in result['inputs'] if r['phase']==sent['phase'] and r['args'][2]['event']['type']=='wheel']
        assert len(received)==1 and received[0]['reply']['ok']
        event=received[0]['args'][2]['event']
        assert event['unit']==0 and event['delta']==-sent['event']['deltaY']/dpi
    wheel=by_id['actual-wheel-offsets-and-both-clamps-retain20-or21-clipped-rows']['wheel']
    assert [r['target'] for r in wheel]==[0,12,24,120,4320,5000,-24]
    for row in wheel:
        offset=max(0,min(4320,row['target']));assert row['offset']==offset
        first=int(offset//24);last=int((offset+480+23)//24)-1
        assert [r['id'] for r in row['rows']]==[f'row-{i:03d}' for i in range(first,last+1)]
        assert len(row['rows'])==(21 if offset%24 else 20)
        assert sum(r['rect']['height'] for r in row['rows'])==480
    keyboard=by_id['Tab-ShiftTab-wrap-scroll-and-Enter-Space-exactly-once-SDK-activation']['snapshot']
    assert keyboard['text']=='触发8' and keyboard['focus']=='row-000'
    for label in ['hidden','disabled']:
        c=by_id['SDK-'+label+'-captured-focused-button-cancels-release-without-game-click']
        assert [r['held'] for r in c['cancellations']]==['pointer','Enter','Space']
        for r in c['cancellations']:
            assert r['changed']['focus'] is None
            reply=route(r['release']);assert reply['consumed'] and reply['activated'] is None
            assert not [g for g in result['gameplay'] if g['phase']==r['release']['phase']]
            if label=='hidden':assert not [n for n in r['changed']['rows'] if n['id']=='row-000' and n['display']!='none']
            else:assert next(n for n in r['changed']['rows'] if n['id']=='row-000')['disabled']=='true'
        assert c['snapshot']['text']=='触发8'
    cancel=by_id['window-blur-pointercancel-and-held-game-key-retire-without-duplicate-release']
    assert cancel['syntheticCancellation'] is True
    assert [r['kind'] for r in cancel['canceled']]==['blur','cancel']
    assert all(route(r['reply'])['activated'] is None for r in cancel['canceled'])
    assert [(r['args'][0]['action'],r['args'][0]['value']) for r in cancel['released']]==[('game:key',1),('game:key',0)]
    resize=by_id['real-ResizeObserver-viewport-change-with-inflight-pointer']
    assert resize['resized']['viewport']==[1200,680] and resize['snapshot']['viewport']==[1280,720]
    for key,size in [('nativeResize',[1200,680]),('nativeRestore',[1280,720])]:
        r=resize[key];assert r in result['resizes'] and r['args'][1]=='runtime.ui.resize' and r['args'][2]['viewport']==size
        assert r['reply']['ok'] and r['completedAt']>=r['startedAt']
    assert route(resize['releaseAfterResize'])['activated']=='row-000'
    assert result['finalCounter']==9 and resize['snapshot']['text']=='触发9' and resize['snapshot']['game']=='游戏4'
    game_actions=[r['args'][0]['action'] for r in result['gameplay']]
    assert game_actions.count('game:click')==3 and game_actions.count('game:key')==2
    assert not any(a in ['game:enter','game:space'] for a in game_actions)
    assert all(r['reply']['ok'] for r in result['gameplay'])
    assert result['audio']=={'starts':32,'stops':32,'decodes':4,'contexts':[],'liveCursors':0}
    before,after=result['liveTree'],result['closedTree']
    assert (before['rootPid'],before['rootBirth'])==(after['rootPid'],after['rootBirth'])
    assert len([p for p in before['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']])==2
    assert not [p for p in after['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']]
    for tree in [before,after]:assert tree['status']=='MEASURED' and tree['version']=='owned-process-tree/2'
    for name in ['initial','final']:
        with Image.open(root/(name+'.png')) as im:assert im.size==(1280*dpi,720*dpi)
    sample={'dpi':dpi,'root':str(root),'cases':9,'uiInputs':len(result['inputs']),'gameInputs':len(result['gameplay']),'finalCounter':9,'retiredVoices':32,'parent':[before['rootPid'],before['rootBirth']]}
    samples.append(sample);return sample
for path in map(Path,sys.argv[1:]):check(str(path),lambda path=path:journey(path))
def matrix():
    assert sorted(s['dpi'] for s in samples)==[1,1.5,2]
    assert len({tuple(s['parent']) for s in samples})==3
    return {'cases':27,'independentParents':3,'retiredVoices':96}
check('three-DPR-full-Workbench-input-matrix',matrix)

def preserved_failure():
    gate_path=Path('artifacts/engine-functional/R16/mixed-workbench-input-trace-dpi-1.5/run-cSj8Tk/result.json')
    root=Path('artifacts/engine-functional/r16-mixed-workbench-input-trace/run-jdGALx')
    replacements={
        'scripts/engine/r16-mixed-workbench-input-probe.mjs':root/'probe-before-wheel-scale.mjs',
        'docs/testing/R16-MIXED-WORKBENCH-INPUT-TRACE.json':root/'contract-before-wheel-scale.json',
    }
    inputs.extend([gate_path,*replacements.values()])
    gate=read(gate_path);assert gate['status']=='FAIL' and not gate['changedInputs']
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert sha(replacements.get(p,p))==h,p
    result=read(root/'result.json');assert result['status']=='FAIL' and result['dpi']==1.5
    sent=[s for s in result['sends'] if s.get('nativeType')=='wheel'];assert len(sent)==1
    assert sent[0]['event']['deltaY']==-12
    received=[r for r in result['inputs'] if r['args'][2]['event']['type']=='wheel'];assert len(received)==1
    assert received[0]['reply']['ok'] and received[0]['args'][2]['event']['delta']==8
    assert [result['failureState']['rows'][i]['rect']['height'] for i in [0,-1]]==[16,8]
    assert '16 !== 12' in result['failure']
    return {'status':'PRESERVED_FAIL','requestedLogicalDelta':12,'receivedLogicalDelta':8,'actualEdgeHeights':[16,8],
            'resolution':'Measurement injection scales wheel delta once by actual DPR; original clipping assertions unchanged.'}
check('preserved-first-150-percent-wheel-unit-failure',preserved_failure)
report={'identity':'r16-mixed-workbench-input-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','scope':'Semantic Studio mixed input/layout/control lifetime only. Synthetic blur/cancel explicit; no physical input, performance, glyph pressure or full R16 acceptance.',
        'cases':cases,'samples':samples,'hashes':{str(p):sha(p) for p in inputs}}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases}))
sys.exit(0 if report['status']=='PASS' else 1)
