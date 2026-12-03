"""Real process mailbox projection/cancellation, without Studio UI claims."""
import copy, hashlib, json, os, queue, subprocess, threading
from pathlib import Path
from tempfile import mkdtemp
root = Path.cwd()
base = root / 'artifacts/r10-physics-mailbox-process-v1'
base.mkdir(parents=True, exist_ok=True)
out = Path(mkdtemp(prefix='run-', dir=base))
binary = root / 'target/debug/game-runtime.exe'
paths = [Path('Cargo.toml'), Path('Cargo.lock'), Path(__file__).relative_to(root),
         Path('docs/testing/R10-PHYSICS-MAILBOX-v1.json'), binary]
paths += [p for p in Path('crates').rglob('*') if p.is_file()]
paths += [p for folder in ['third-party/rapier2d', 'third-party/rapier3d'] for p in Path(folder).rglob('*') if p.is_file()]
def fingerprint(): return {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
hashes = fingerprint()
clients = []
class Client:
    def __init__(self):
        self.p = subprocess.Popen([str(binary)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, text=True, encoding='utf-8',
                                  creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
        self.lines = queue.Queue()
        def read():
            for line in self.p.stdout: self.lines.put(line)
            self.lines.put(None)
        threading.Thread(target=read, daemon=True).start()
        clients.append(self)
    def raw(self, command):
        self.p.stdin.write(json.dumps({'protocol':'native-session/6', 'command':command})+'\n'); self.p.stdin.flush()
        line = self.lines.get(timeout=20)
        assert line is not None, 'process exited before reply'
        return json.loads(line)
    def ok(self, command):
        result = self.raw(command)
        assert result['ok'], result
        return result['result']
    def stop(self):
        self.p.stdin.close()
        assert self.p.wait(timeout=10) == 0, self.p.stderr.read()
def advance(client, identity, sequence, tick, inputs=None, ticks=1):
    return client.ok({'op':'advance','request':{'protocol':'native-session/6', **identity,
        'sequence':sequence,'expected_tick':tick,'ticks':ticks,'inputs':[[] for _ in range(ticks)],
        'persistence_inputs':inputs or []}})
def identity(reply): return {key:reply[key] for key in ['session','revision']}
def capture(client, ident, inputs=None):
    return client.ok({'op':'checkpoint_physics',**ident,'persistence_inputs':inputs or []})
def fixture(three, version):
    data=json.loads(Path('fixtures/engine/runtime/physics-source.json').read_text())
    if three:
        data['spatial']='bounds3d-snapshot/1'
        data['physics']['world']['dimension']='3d'; data['physics']['world']['gravity'].append(0)
        for body in data['physics']['world']['bodies']:
            body['position'].append(0); body['velocity'].append(0)
            body['orientation']={'kind':'quaternion','xyzw':[0,0,0,1]}
            if body['shape']['kind']=='box': body['shape']['half_extents'].append(5)
        data['registry']['components'][0].update(type='core:transform3d', fields=[
            {'name':name,'type':'vec3','default':dict.fromkeys(['x','y','z'], 1 if name=='scale' else 0)}
            for name in ['position','rotation','scale']])
        for _, component in data['components']:
            component['component_type']='core:transform3d'
            component['value']['position']['z']=0; component['value']['scale']['z']=1
            component['value']['rotation']=dict.fromkeys(['x','y','z'],0)
    data['persistence']=f'native-persistence-mailbox/{version}'
    scene="ctx.requestScene('scene:other');" if version==2 else ''
    scene_check="if(ctx.takePersistenceResult('save:2')?.outcome.code!=='NATIVE_SAVE_RESTORE_CANCELLED')throw Error('scene repeated');" if version==2 else ''
    data['modules'][0]['code']="""exports.run={onFixedUpdate(ctx){
      if(ctx.tick===0){ctx.requestSave('campaign');ctx.requestLoad('other');SCENE}
      if(ctx.tick===1){
        if(ctx.takePersistenceResult('save:0')?.outcome.status!=='saved')throw Error('save receipt');
        if(ctx.takePersistenceResult('save:1')?.outcome.code!=='NATIVE_SAVE_RESTORE_CANCELLED')throw Error('load repeated');
        CHECK
      }
      if(ctx.tick>0&&ctx.takePersistenceResult('save:0')!==null)throw Error('completion repeated');
      ctx.setState({tick:ctx.tick,r:ctx.randomU32()});
    }};""".replace('SCENE',scene).replace('CHECK',scene_check)
    return data
results=[]
failure=None
try:
    for three in [False,True]:
        for version in [1,2]:
            source=fixture(three,version)
            writer, reference, target=Client(),Client(),Client()
            original=identity(writer.ok(source)); ref=identity(reference.ok(source)); old=identity(target.ok(source))
            for client, ident in [(writer,original),(reference,ref),(target,old)]:
                assert advance(client,ident,0,0)['failure'] is None
            baseline=capture(writer,original); old_snapshot=capture(target,old)
            completion={'id':'save:0','outcome':{'status':'saved','tick':1}}
            bad=writer.raw({'op':'checkpoint_physics',**original,'persistence_inputs':[completion,completion]})
            assert not bad['ok'] and bad['error']['code']=='SDK_PERSISTENCE_RECEIPT_INVALID'
            assert capture(writer,original)==baseline
            saved=capture(writer,original,[completion])
            assert capture(writer,original)==baseline
            writer.stop()
            wrong=copy.deepcopy(source); wrong['modules'][0]['code']+='// changed'
            bad=target.raw({'op':'restore_physics','expected_session':old['session'],'expected_revision':old['revision'],
                'program':wrong,'checkpoint':saved,'cancel_pending_persistence':True})
            assert not bad['ok']; assert capture(target,old)==old_snapshot
            restored=target.ok({'op':'restore_physics','expected_session':old['session'],'expected_revision':old['revision'],
                'program':source,'checkpoint':saved,'cancel_pending_persistence':True})
            new=identity(restored)
            assert restored['tick']==1 and new['session']!=old['session']
            receipts=[completion]+[{'id':f'save:{i}','outcome':{'status':'failed','code':'NATIVE_SAVE_RESTORE_CANCELLED'}} for i in range(1,version+1)]
            a=advance(target,new,0,1); b=advance(reference,ref,1,1,receipts)
            assert a['failure'] is None and b['failure'] is None
            # Persistence input audit differs by design; committed authoritative state must agree.
            assert capture(target,new)==capture(reference,ref)
            for i in range(4):
                a=advance(target,new,1+i,2+8*i,ticks=8); b=advance(reference,ref,2+i,2+8*i,ticks=8)
                assert a['failure'] is None and a['ticks']==b['ticks']
            assert capture(target,new)==capture(reference,ref)
            results.append({'dimension':'3d' if three else '2d','mailbox':version,'writerPid':writer.p.pid,
                'writerExit':writer.p.returncode,'restoredPid':target.p.pid,'referencePid':reference.p.pid,
                'finalTick':34,'snapshotHash':hashlib.sha256(json.dumps(capture(target,new),sort_keys=True).encode()).hexdigest()})
            target.stop(); reference.stop()
    assert hashes==fingerprint(), 'sources changed during evidence run'
except Exception as error:
    failure=repr(error)
finally:
    for client in clients:
        if client.p.poll() is None: client.p.kill(); client.p.wait(timeout=10)
(out/'result.json').write_text(json.dumps({'status':'FAIL' if failure else 'PASS','qualification':'NOT_RUN',
    'hashes':hashes,'results':results,'failure':failure,'boundary':'Core and real process mailbox integration; no Studio/Player UI acceptance.'},indent=2),encoding='utf-8')
print(('FAIL' if failure else 'PASS')+' physics mailbox process '+str(out))
if failure: raise RuntimeError(failure)
