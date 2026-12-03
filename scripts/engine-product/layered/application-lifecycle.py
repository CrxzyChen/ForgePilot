"""Real ordinary native host protocol: start, pause, step, resume, scene switch, close."""
from pathlib import Path
import argparse,copy,json,os,subprocess,time
from sources import ROOT,native_sources,write_new,sha
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--binding',required=True);a=p.parse_args()
out=ROOT/'artifacts/engine-product/N11'/('application-lifecycle-'+a.attempt);out.mkdir(exist_ok=False)
bp=ROOT/a.binding;b=json.loads(bp.read_bytes());exe=bp.parent/b['executable'];before=native_sources();assert before==b['sources'] and sha(exe)==b['sha256']
scene=json.loads((ROOT/'fixtures/r10/native-render-2d/scenes/main.game.json').read_bytes());registry=json.loads((ROOT/'fixtures/r10/native-render-2d/capabilities/native-components.json').read_bytes())
components=[[{'object':o['id'],'component':c['id']},{'component_type':c['type'],'value':c['data']}] for o in scene['objects'] for c in o['components']]
base={'version':'native-player/2','program':{'op':'open','input_actions':{'input:move':'number'},'project_revision':'a'*64,'registry':registry,'objects':[o['id'] for o in scene['objects']],'components':components,'modules':[{'id':'fixture:movement','source':'scripts/movement.ts','code':'exports.movement={onFixedUpdate(ctx){}};'}],'systems':[{'id':'fixture:movement','module':'fixture:movement','export':'movement','writable':[{'object':'fixture:actor','component':'instance:transform'}],'object_namespace':'fixture'}],'seed':7,'persistence':'native-persistence-mailbox/2'}}
target=copy.deepcopy(base);target_scene=copy.deepcopy(scene);target_scene['id']='fixture:second'
base['program']['modules'][0]['code']="exports.movement={onFixedUpdate(ctx){if(ctx.tick===120)ctx.requestScene('fixture:second');}};"
base['version']='native-player/4';base['scene_catalog']={'fixture:second':{'native':target,'scene':target_scene}}
package={'schemaVersion':'3.0.0','sdkVersion':'game-sdk/2','kind':'ai-game-studio/player-package','project':{'id':'fixture:application','name':'Application lifecycle','version':'1'},'scene':scene,'runtime':{'tickRate':60,'memoryBytes':268435456,'stackBytes':1048576,'native':base}}
path=out/'player-package.json';write_new(path,package)
owner='preview:n11-application';stdout=out/'stdout.jsonl';stderr=out/'stderr.jsonl';rows=[];seq=0;child=None;report={'status':'RUNNING','binding':a.binding,'events':rows,'forcedCleanup':False}
def observations():
 values=[]
 for line in stdout.read_text(encoding='utf8').splitlines():
  try:values.append(json.loads(line))
  except ValueError:pass
 return values
def wait(predicate,seconds=30):
 end=time.monotonic()+seconds
 while time.monotonic()<end:
  for row in observations():
   if predicate(row):return row
  assert child.poll() is None,('early exit',child.returncode,stderr.read_text(encoding='utf8')[-2000:])
  time.sleep(.01)
 raise AssertionError('ordinary lifecycle timeout')
def command(op):
 global seq
 seq+=1;child.stdin.write((json.dumps({'protocol':'native-game-host/1','owner':owner,'sequence':seq,'operation':{'op':op}})+'\n').encode());child.stdin.flush()
 row=wait(lambda x:x.get('sequence')==seq and x.get('status') in ['STATE','REJECTED','CLOSED','FAILED']);rows.append({'op':op,'reply':row});assert row['status'] in ['STATE','CLOSED'],row;return row['state']
try:
 env=os.environ.copy();env.update(AIGAME_GRAPHICS_BACKEND='vulkan',AIGAME_BACKEND_VALIDATION='off',AIGAME_GPU_PASS_PROFILE='off')
 with stdout.open('xb') as output,stderr.open('xb') as errors:
  cmd=[str(exe),'--package',str(path),'--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',str(out/'saves')]
  child=subprocess.Popen(cmd,cwd=ROOT,stdin=subprocess.PIPE,stdout=output,stderr=errors,env=env,creationflags=subprocess.CREATE_NO_WINDOW);report.update(pid=child.pid,command=cmd)
  ready=wait(lambda r:r.get('status')=='READY');rows.append({'op':'startup','reply':ready});assert ready['state']['failed']==False
  paused=command('pause');assert paused['paused'] and not paused['inFlight'];tick=paused['tick'];assert tick<120,('scene switch happened before pause',tick)
  time.sleep(.10);assert command('read-state')['tick']==tick
  stepped=command('step');assert stepped['tick']==tick+1 and stepped['paused'] and not stepped['inFlight']
  resumed=command('resume');assert not resumed['paused']
  end=time.monotonic()+10
  while True:
   state=command('read-state')
   if state['replacementPreparation']['completedIo']==1 and not state['awaitingRestore'] and state['replacementPreparation']['pending'] is None and not state['inFlight'] and state['queuedDeliveries']==0:break
   assert time.monotonic()<end;time.sleep(.04)
  assert state['failed']==False and state['replacementPreparation']['pending'] is None
  switched=command('pause');assert switched['tick']<120 and switched['paused'] and not switched['awaitingRestore'];report['sceneSwitch']=switched['replacementPreparation']
  closed=command('close');assert all(closed.get(k)==True for k in ['workerReleased','audioReleased','rendererReleased','windowReleased']);child.wait(timeout=15);assert child.returncode==0
  request=out/'headless-request.json';write_new(request,{'ticks':3})
  headless=out/'headless.json'
  tool=subprocess.run([str(exe),'--package',str(path),'--observe-runtime',str(headless),'--request',str(request)],cwd=ROOT,capture_output=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
  (out/'headless.stdout').write_bytes(tool.stdout);(out/'headless.stderr').write_bytes(tool.stderr)
  assert tool.returncode==0,tool.stderr.decode(errors='replace')
  observed=json.loads(headless.read_bytes());assert observed['status']=='completed' and observed['backend']=='game-runtime' and observed['tick']==3
  report['headless']={'exit':tool.returncode,'result':str(headless.relative_to(ROOT)),'sha256':sha(headless),'tick':observed['tick'],'backend':observed['backend']}
  report.update(status='PASS_ORDINARY_LIFECYCLE',exit=child.returncode,processRetired=child.poll() is not None)
except Exception as e:report.update(status='FAIL',error=repr(e))
finally:
 if child and child.poll() is None:
  try:child.stdin.close();child.wait(timeout=15)
  except Exception:report['forcedCleanup']=True;child.kill();child.wait(timeout=10)
 report['sourcesUnchanged']=native_sources()==before;report['binaryUnchanged']=sha(exe)==b['sha256'];report['hashes']={str(q.relative_to(ROOT)):sha(q) for q in [bp,path,stdout,stderr,Path(__file__)] if q.exists()}
 if not report['sourcesUnchanged'] or not report['binaryUnchanged'] or report['forcedCleanup']:report['status']='FAIL'
 write_new(out/'result.json',report);print(json.dumps({'out':str(out),'status':report['status'],'error':report.get('error')}),flush=True)
raise SystemExit(0 if report['status']=='PASS_ORDINARY_LIFECYCLE' else 1)
