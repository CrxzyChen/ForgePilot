"""Real pipe process checks; no OS input or rendering claim."""
import hashlib
import json
import pathlib
import subprocess
import tempfile
import threading

root = pathlib.Path(__file__).resolve().parents[1]
base = root / 'artifacts/r10-ui-observation-v1'
base.mkdir(exist_ok=True)
out = pathlib.Path(tempfile.mkdtemp(prefix='run-', dir=base))
sources = [root/'Cargo.toml', root/'Cargo.lock', root/'crates/ui/Cargo.toml', *sorted((root/'crates/ui/src').rglob('*.rs')), pathlib.Path(__file__).resolve(), root/'docs/testing/R10-UI-PROCESS-v1.json', root/'docs/testing/R10-UI-OBSERVATION-v1.json']
sources.extend(p for folder in ['crates/ui-host', 'crates/servers/text', 'crates/engine-core'] for p in (root/folder).rglob('*') if p.is_file())
sources.extend(root/p for p in ['third-party/ai-game-sans-sc/AIGameSansSC.ttf', 'third-party/noto-sans-sc/NotoSansSC.ttf'])

def hashes(): return {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sources}
sources.extend([root/'docs/testing/R10-UI-SCROLL-v1.json', root/'docs/testing/R10-UI-SCROLL-PROCESS-v1.json'])
sources.append(root/'docs/testing/R10-UI-WHEEL-v1.json')
before = hashes()
exe = root/'target/debug/ui-runtime.exe'
log = []
checks = []
error = None
try:
    for name, cmd in [('build', ['cargo','build','--locked','--offline','-p','ai-game-ui-host','--bin','ui-runtime']), ('clippy',['cargo','clippy','--locked','--offline','-p','ai-game-ui','-p','ai-game-ui-host','--all-targets','--','-D','warnings'])]:
        result = subprocess.run(cmd,cwd=root,capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW,timeout=120)
        (out/f'{name}.log').write_bytes(result.stdout+result.stderr)
        assert result.returncode == 0, name
    binary_hash = hashlib.sha256(exe.read_bytes()).hexdigest()
    doc = {'version':'native-ui-document/1','nodes':[{'id':'menu:start','parent':None,'kind':'button','anchors_min':[0,0],'anchors_max':[1,1],'offsets':[20,20,-20,-20],'visible':True,'enabled':True,'clip_children':True,'text':'开始'}]}
    doc['nodes'].extend({**doc['nodes'][0], 'id':f'label:{i}', 'kind':'label','text':''} for i in range(4095))
    p = subprocess.Popen([str(exe)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,encoding='utf-8',creationflags=subprocess.CREATE_NO_WINDOW)
    timer = threading.Timer(30, p.kill); timer.start()
    def send(command):
        p.stdin.write(json.dumps({'protocol':'native-ui-session/1','command':command},ensure_ascii=False)+'\n'); p.stdin.flush()
        response=json.loads(p.stdout.readline()); log.append({'command':command,'response':response}); return response
    def request(op, revision=0, **fields): return {'op':op,'session':'ui-session:test','revision':revision,**fields}
    try:
        assert send({'op':'open','session':'ui-session:test','document':doc,'viewport':[1280,720]})['ok']
        snap=send(request('snapshot'))['value']; assert snap['nodes'][0]['text']=='开始'
        checks.append('open-source-snapshot')
        assert send(request('input',event={'type':'pointer_down','point':[30,30]}))['value']['routed']['consumed']
        assert len(send(request('observe',ids=['menu:start']))['value']['nodes'])==1
        assert send(request('input',event={'type':'pointer_up','point':[30,30]}))['value']['routed']['activated']=='menu:start'
        checks.append('pointer-activation')
        assert send(request('patch',id='menu:start',text='继续'))['value']['revision']==1
        assert send(request('resize',1,viewport=[1920,1080]))['value']['revision']==2
        state=send(request('snapshot',2))['value']
        assert state['nodes'][0]['text']=='继续' and state['nodes'][0]['bounds']['width']==1880
        selected=send(request('observe',2,ids=['label:4094','menu:start']))['value']
        single=send(request('observe',2,ids=['menu:start']))['value']
        assert len(single['nodes'])==1 and single['nodes'][0]['text']=='继续' and len(json.dumps(single))<800
        assert [n['id'] for n in selected['nodes']]==['label:4094','menu:start']
        assert selected['nodes'][1]['text']=='继续' and len(json.dumps(selected))<1500
        ids=[f'label:{i}' for i in range(256)]
        assert len(send(request('observe',2,ids=ids))['value']['nodes'])==256
        for bad in [ids+['label:256'], ['menu:start','menu:start'], ['menu:start','missing']]:
            assert send(request('observe',2,ids=bad))['error'].startswith('NATIVE_UI_OBSERVATION:')
        assert send(request('snapshot',2))['value']==state
        checks.append('bounded-ordered-observation-from-4096-nodes')
        checks.append('patch-resize-persistence')
        assert send(request('patch',0,id='menu:start',text='stale'))['error']=='NATIVE_UI_REVISION'
        assert send({**request('snapshot',2),'session':'ui-session:wrong'})['error']=='NATIVE_UI_SESSION'
        assert send({**request('snapshot',2),'unknown':True})['error']=='NATIVE_UI_REQUEST'
        assert send(request('snapshot',2))['value']==state
        checks.append('stale-identity-and-unknown-field-atomic-rejection')
        assert send(request('close',2))['value']['closed']
        assert send(request('input',2,event={'type':'blur'}))['error']=='NATIVE_UI_SESSION'
        assert send({'op':'open','session':'ui-session:test','document':doc,'viewport':[1280,720]})['error']=='NATIVE_UI_SESSION_REUSED_OR_EXHAUSTED'
        checks.append('close-and-session-id-reuse-rejection')
        panel={**doc['nodes'][0], 'id':'list:root', 'kind':'panel', 'offsets':[0,0,0,0], 'text':''}
        rows=[{**panel, 'id':f'row:{i}', 'parent':'list:root', 'kind':'button', 'anchors_max':[1,0], 'offsets':[0,i*40,0,(i+1)*40], 'text':f'条目 {i}'} for i in range(100)]
        assert send({'op':'open','session':'ui-session:scroll','document':{'version':'native-ui-document/1','nodes':[panel,*rows]},'viewport':[300,200]})['ok']
        def sc(op, rev=0, **fields): return {'op':op,'session':'ui-session:scroll','revision':rev,**fields}
        assert send(sc('scroll',id='list:root',offset=9999))['value']=={'revision':1,'changed':True}
        assert send(sc('input',1,event={'type':'pointer_down','point':[10,180]}))['value']['routed']['consumed']
        assert send(sc('input',1,event={'type':'pointer_up','point':[10,180]}))['value']['routed']['activated']=='row:99'
        assert send(sc('scroll',1,id='list:root',offset=-1))['error'].startswith('NATIVE_UI_SCROLL:')
        assert send(sc('scroll',1,id='list:root',offset=3800))['value']=={'revision':1,'changed':False}
        wheel=send(sc('wheel',1,point=[10,20],delta=40,unit=0))['value']
        assert wheel['consumed'] and not wheel['changed'] and wheel['nodes'] is None and wheel['revision']==1
        wheel=send(sc('wheel',1,point=[10,20],delta=-99999,unit=0))['value']
        assert wheel['consumed'] and wheel['changed'] and len(wheel['nodes'])==101 and wheel['revision']==2
        assert send(sc('close',2))['value']['closed']
        checks.append('real-process-hundred-row-scroll-and-revision-rejection')
        p.stdin.write(' '* (4194304+1));p.stdin.flush()
        assert json.loads(p.stdout.readline())['error']=='NATIVE_UI_REQUEST_TOO_LARGE'
        assert p.wait(timeout=5)==0
        checks.append('bounded-frame-terminal-rejection')
    finally:
        timer.cancel()
        if p.poll() is None: p.kill();p.wait()
        (out/'stderr.log').write_text(p.stderr.read(),encoding='utf-8')
    assert before==hashes() and binary_hash==hashlib.sha256(exe.read_bytes()).hexdigest()
except Exception as exc:
    error=repr(exc)
(out/'trace.json').write_text(json.dumps(log,ensure_ascii=False,indent=2),encoding='utf-8')
report={'status':'PASS' if error is None else 'FAIL','cases':checks,'error':error,'before':before,'after':hashes(),'binaryHash':locals().get('binary_hash'),'hostIntegration':'NOT_IMPLEMENTED','qualification':'NOT_RUN'}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps({'status':report['status'],'result':str(out/'result.json')}))
raise SystemExit(0 if error is None else 1)
