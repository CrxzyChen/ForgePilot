"""Source-bound ordinary callback diagnosis. Original input assertions unchanged."""
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve()
mode=sys.argv[2] if len(sys.argv)>2 else 'mixed'
assert mode in ['mixed','ui']
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding=read(base/'build-binding.json')
out=Path(tempfile.mkdtemp(prefix='host-loop-'+mode+'-',dir=root/'artifacts/engine-product/N08'))
binary=binding['executable']
package=(read(base/'baseline.json')['package']['path'] if mode=='mixed' else
         str(root/'artifacts/engine-functional/r16-player-input-latency/run-C8l3w9/fixture/neutral-ui-audio/input-latency.player.json'))
method=root/'scripts/engine/measure-r16-player-input-latency.py'
hashes={**binding['sourceHashes'],binary:binding['executableSha256'],package:sha(package),str(Path(__file__).resolve()):sha(__file__),str(method):sha(method)}
report=dict(identity='game-host-event-loop-diagnosis/1',status='RUNNING',mode=mode,build=str(base/'build-binding.json'),hashes=hashes,qualification='NOT_RUN_DIAGNOSTIC',warmupTick=120)
def save(): (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
def stats(values):
 assert values and all(math.isfinite(x) and x>=0 for x in values)
 s=sorted(values);return dict(count=len(s),totalMs=sum(s),meanMs=sum(s)/len(s),p50Ms=s[math.ceil(.5*len(s))-1],p95Ms=s[math.ceil(.95*len(s))-1],p99Ms=s[math.ceil(.99*len(s))-1],maxMs=s[-1])
try:
 for f,h in hashes.items():assert sha(f)==h,f
 assert subprocess.run([binary,'--package',package,'--verify'],cwd=root,capture_output=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW).returncode==0,'FIXTURE_ADMISSION'
 env={**os.environ,'AI_GAME_PLAYER_EVENT_LOOP_PROFILE':'1','AI_GAME_PLAYER_OBSERVE_UI_WORK':'1'}
 if mode=='mixed':
  command=[binary,'--package',package,'--native-window-input-trace','--profile-frames','2400'];stderr=out/'stderr.txt'
 else:
  journey=out/'journey';journey.mkdir();stderr=journey/'stderr.jsonl'
  command=[sys.executable,'-X','utf8',str(method),binary,package,str(journey)]
 report['command']=command;save();print(json.dumps(dict(out=str(out),status='MEASURING',mode=mode)),flush=True)
 with (out/'stdout.txt').open('xb') as stdout,(out/('stderr.txt' if mode=='mixed' else 'harness.stderr')).open('xb') as errors:
  result=subprocess.run(command,cwd=root,env=env,stdout=stdout,stderr=errors,timeout=140,creationflags=subprocess.CREATE_NO_WINDOW)
 report['exit']=result.returncode
 lines=[json.loads(line) for line in stderr.read_text(encoding='utf8').splitlines() if line.startswith('{')]
 traces=[v for v in lines if v.get('kind')=='game-host-event-loop/1'];assert len(traces)==1,'MISSING_TRACE'
 trace=traces[0];assert trace['status']=='MEASURED' and trace['omitted']==0 and not trace['stackImbalance'] and trace['activeSpans']==0 and trace['probeJoined']
 rows=trace['rows'];byid={r['id']:r for r in rows};assert len(byid)==len(rows)
 for row in rows:
  assert 0<=row['exclusiveUs']<=row['wallUs']
  if row['parent'] is not None:
   parent=byid[row['parent']];assert parent['startUs']<=row['startUs'] and row['startUs']+row['wallUs']<=parent['startUs']+parent['wallUs']+2
 formal=[r for r in rows if r['tick']>=report['warmupTick']]
 callbacks=[r for r in formal if r['stage'].startswith('callback.')];assert len(callbacks)>100
 start=min(r['startUs'] for r in callbacks);end=max(r['startUs']+r['wallUs'] for r in callbacks)
 dispatch=[r for r in trace['dispatch'] if start<=r['sentUs']<=r['receivedUs']<=end];assert len(dispatch)>100
 stages=sorted({r['stage'] for r in formal})
 report['stages']={s:dict(wall=stats([r['wallUs']/1000 for r in formal if r['stage']==s]),exclusive=stats([r['exclusiveUs']/1000 for r in formal if r['stage']==s])) for s in stages}
 report['callbacks']=stats([r['wallUs']/1000 for r in callbacks])
 report['dispatchLatency']=stats([(r['receivedUs']-r['sentUs'])/1000 for r in dispatch])
 report['probeTimerOvershoot']=stats([r['timerLateUs']/1000 for r in dispatch])
 report['longCallbacks']=sorted([r for r in callbacks if r['wallUs']>=4000],key=lambda r:r['wallUs'],reverse=True)[:40]
 report['slowDispatch']=[]
 for probe in sorted(dispatch,key=lambda r:r['receivedUs']-r['sentUs'],reverse=True)[:20]:
  overlap=[r for r in callbacks if r['startUs']<probe['receivedUs'] and r['startUs']+r['wallUs']>probe['sentUs']]
  busy=sum(max(0,min(probe['receivedUs'],r['startUs']+r['wallUs'])-max(probe['sentUs'],r['startUs'])) for r in overlap)
  report['slowDispatch'].append({**probe,'measuredCallbackOverlapUs':busy,'outsideMeasuredCallbacksUs':probe['receivedUs']-probe['sentUs']-busy,'callbacks':overlap})
 report['probeAccounting']={k:trace[k] for k in ['sent','pendingAtExit','skippedWhilePending','probeJoined']}
 report['trace']={'path':str(stderr),'sha256':sha(stderr),'rows':len(rows),'dispatch':len(trace['dispatch'])}
 report['startup']=[r for r in rows if r['stage']=='callback.resumed']
 first_tick=min((r['startUs'] for r in rows if r['stage'].startswith('callback.') and r['tick']>0),default=end)
 report['initializationCallbacks']=[r for r in rows if r['stage'].startswith('startup.') or (r['stage'].startswith('callback.') and r['wallUs']>=4000 and r['startUs']<first_tick)]
 initial_dispatch=[(r['receivedUs']-r['sentUs'])/1000 for r in trace['dispatch'] if r['sentUs']<first_tick]
 report['initializationDispatch']=stats(initial_dispatch) if initial_dispatch else None
 ends=[r for r in lines if r.get('stage')=='window-loop-ended']
 report['renderStartup']=ends[-1]['details'].get('renderService',{}).get('startup') if ends else None
 if mode=='ui':
  report['uiJourney']=read(journey/'result.json');assert report['uiJourney']['status']=='PASS',report['uiJourney']['failures']
 assert result.returncode==0,'CHILD_FAILED'
 for f,h in hashes.items():assert sha(f)==h,f
 report['status']='MEASURED_NOT_QUALIFIED'
except Exception as error:report.update(status='FAIL',error=str(error))
finally:
 save();print(json.dumps({k:report[k] for k in ['status','callbacks','dispatchLatency','error'] if k in report}|{'out':str(out)}),flush=True)
if report['status']=='FAIL':sys.exit(1)
