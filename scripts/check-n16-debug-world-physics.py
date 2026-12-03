"""Real native World wire roundtrip, solver pause and deterministic continuation."""
from pathlib import Path
import subprocess,sys,json,threading,queue,hashlib,base64,copy
binary,out=map(Path,sys.argv[1:]);out.mkdir(parents=True)
protocol='native-session/6';children=[]
source=json.loads(Path('fixtures/engine/runtime/physics-source.json').read_text())
source['persistence']='native-persistence-mailbox/2'
source['game_flow']={'version':'native-game-flow/2','schema':'game:world/1','system':'fixture:run','fields':{'count':{'shape':{'kind':'number'},'default':0,'carry_on_restart':True}}}
source['modules'][0]['code']="exports.run={onFixedUpdate(ctx){ctx.setGameState({count:ctx.getGameState().count+1});ctx.setState(ctx.tick+1);}};exports.menu={onFixedUpdate(ctx){if(ctx.tick===4)ctx.setGamePaused(true);if(ctx.tick===14)ctx.setGamePaused(false);}};"
source['systems'].append({'id':'game:menu','module':'fixture:module','export':'menu','writable':[]})
source['game_pause']={'version':'native-game-pause/1','owner':'game:menu','systems':{'fixture:run':'gameplay','game:menu':'control'},'actions':{},'events':{}}
class Client:
 def __init__(self,saved=None):
  self.p=subprocess.Popen([str(binary.resolve()),'--script-debug'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=(out/('native-'+str(len(children))+'.log')).open('x'),text=True,encoding='utf8');children.append(self.p);self.q=queue.Queue();self.events=[];self.sequence=0
  def consume():
   for line in self.p.stdout:self.q.put(json.loads(line))
  threading.Thread(target=consume,daemon=True).start()
  candidate={'version':'native-save-evolution-world-debug/1','expected_project_revision':source['project_revision'],'program':source,'modules':source['modules'],'saved':saved}
  self.open=self.call({'op':'open_debug_world','candidate':candidate});self.identity={k:self.open[k]for k in ['session','revision']};self.tick=self.open['checkpoint']['tick']
 def call(self,command):
  self.p.stdin.write(json.dumps({'protocol':protocol,'command':command})+'\n');self.p.stdin.flush()
  while True:
   response=self.q.get(timeout=30)
   if 'scriptDebug'in response:self.events.append(response);continue
   assert response['ok'],response
   return response['result']
 def advance(self):
  r=self.call({'op':'advance','request':{'protocol':protocol,**self.identity,'sequence':self.sequence,'expected_tick':self.tick,'ticks':1,'inputs':[[]]}});assert r['failure']is None,r;self.tick+=1;self.sequence+=1
 def capture(self):return self.call({'op':'capture_debug_world',**self.identity,'stop':0})
def saved(c):
 e=copy.deepcopy(c['encoded']);assert e.pop('kind')=='Physics'
 return {'runtimeVersion':4,'runtimeSave':{'version':'native-player-save/4','physicsCheckpoint':e}}
def metadata(c):
 e=c['encoded'];raw=base64.b64decode(e['base64']);n=int.from_bytes(raw[8:12],'little');return json.loads(raw[48:48+n])['components']
checks=[];records={}
try:
 live=Client()
 for _ in range(5):live.advance()
 first=live.capture();records['paused']=first;m=metadata(first);assert m['state']['game_pause']['clock']['paused'];assert m['state']['game_pause']['clock']['gameplay_tick']==5
 cold=Client(saved(first));assert cold.tick==5;assert cold.identity['revision']==live.identity['revision'];assert cold.capture()['encoded']==first['encoded'];checks.append('physics-wire-serialization-and-cold-world-open')
 for _ in range(9):
  live.advance();cold.advance();a=live.capture();b=cold.capture();assert a['encoded']==b['encoded'];assert metadata(a)['components']==m['components'];assert a['progress']==first['progress']
 checks.append('restored-game-pause-freezes-real-solver-and-progress')
 for _ in range(21):live.advance();cold.advance();assert live.capture()['encoded']==cold.capture()['encoded']
 final=live.capture();records['continued']=final;assert metadata(final)['components']!=m['components'];assert final['progress']!=first['progress'];checks.append('resumed-real-solver-deterministic-continuation')
 (out/'result.json').write_text(json.dumps({'status':'PASS','checks':checks,'records':records,'binarySha256':hashlib.sha256(binary.read_bytes()).hexdigest(),'methodSha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest()},indent=2)+'\n');print(json.dumps({'status':'PASS','checks':checks}))
except Exception as error:
 (out/'failure.json').write_text(json.dumps({'error':str(error),'checks':checks,'records':records},indent=2));raise
finally:
 for p in children:
  p.stdin.close()
  try:p.wait(timeout=10)
  except subprocess.TimeoutExpired:p.kill();p.wait()
