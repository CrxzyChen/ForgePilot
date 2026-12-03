"""Current fixed39 on/off sampler pairs; retain complete original workloads."""
import hashlib,importlib.util,json,os,subprocess,sys,time,traceback
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,data):
 p=Path(p);t=p.with_suffix('.tmp');t.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');t.replace(p)
def module(name,path):
 spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
Launcher=module('bounded_launcher',ROOT/'scripts/engine/suspended-owned-process.py').SuspendedOwnedProcess
inventory=module('bounded_inventory',ROOT/'scripts/engine/run-r16-memory-trend-calibration.py')
OBSERVER=ROOT/'scripts/engine/observe-r16-owned-memory-timeline-v3.py'
def wait(path,child,seconds):
 deadline=time.monotonic()+seconds
 while time.monotonic()<deadline:
  if path.exists():return read(path)
  assert child.poll() is None,f'EXIT_BEFORE_RESULT:{child.poll()}:{path}'
  time.sleep(.1)
 raise TimeoutError(f'TIMEOUT:{path}')
def run_window(row,cfg):
 directory=Path(row['directory']);monitor=None;failure=None;timeline=None;launch={};result=None
 env={k:v for k,v in os.environ.items() if k!='ELECTRON_RUN_AS_NODE' and not(k.startswith('AIGAME_STUDIO_') and 'GATE' in k)}
 env.update(NODE_OPTIONS='',AIGAME_COMPUTE_SERVICE_DIRECTORY=str(directory/'compute'))
 with Launcher([cfg['electron'],row['entry']],ROOT,env,directory/'process.log') as child:
  try:
   launch={'pid':child.pid,'birth':child.birth,'createdBeforeNs':child.created_before_ns,'createdAfterNs':child.created_after_ns}
   target=directory/'timeline'
   if row['mode']=='on':
    monitor=subprocess.Popen([sys.executable,'-X','utf8',str(OBSERVER),str(child.pid),child.birth,str(target),'--maximum-seconds','1200'],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW)
    ready=wait(target/'ready.json',monitor,10);assert ready['status']=='MEASURED' and ready['rootPid']==child.pid and ready['rootBirth']==child.birth
    launch['firstSampleEndedNs']=ready['firstSampleEndedNs']
   child.resume();launch.update(resumeBeforeNs=child.resume_before_ns,resumeAfterNs=child.resume_after_ns)
   if row['mode']=='on':assert launch['firstSampleEndedNs']<launch['resumeBeforeNs']
   write(directory/'launch.json',launch)
   deadline=time.monotonic()+1200;last_count=-1
   while not (directory/'workbench-result.json').exists():
    assert child.poll() is None,f'OWNED_WORKLOAD_EXIT:{child.poll()}'
    assert time.monotonic()<deadline,'WORKLOAD_DEADLINE'
    count=len([p for p in directory.glob('cycle-*.json') if p.stem[6:].isdigit()])
    if count!=last_count:
     last_count=count;print(json.dumps({'repetition':row['repetition'],'cycles':count,'target':39,'mode':row['mode'],'observerLive':monitor is not None and monitor.poll() is None}),flush=True)
    time.sleep(.2)
   result=read(directory/'workbench-result.json');launch['resultObservedNs']=time.perf_counter_ns()
   if row['mode']=='on':
    write(target/'stop.json',{'identity':'r16-owned-memory-timeline/3','rootPid':child.pid,'rootBirth':child.birth})
    stdout,stderr=monitor.communicate(timeout=10);write(directory/'observer-process.json',{'exitCode':monitor.returncode,'stdout':stdout.decode(),'stderr':stderr.decode()})
    timeline=read(target/'final.json')
   write(directory/'observer-stopped.json',{'identity':'r16-memory-observer-pair/1','mode':row['mode']})
   exit_code=child.wait(10);launch.update(exitCode=exit_code,exitObservedNs=time.perf_counter_ns())
   assert exit_code==0 and result['status']=='PASS' and result['cycles']==39,result
   if row['mode']=='on':
    assert monitor.returncode==0 and timeline['status']=='PASS' and timeline['coverage']=='COMPLETE_SAMPLED_WINDOW',timeline
    assert not any(timeline[k] for k in ['unavailableSamples','skippedSlots','lateSamples','overlongSamples','identityFailures','changedInputs'])
    assert timeline['sampledTreeRssPeak']['bytes']<=1536*1048576
    with (target/'samples.jsonl').open(encoding='utf-8') as f:
     first=json.loads(next(f));last=first
     for line in f:last=json.loads(line)
    assert first['slot']==0 and first['endedNs']<launch['resumeBeforeNs'] and last['kind']=='final' and last['startedNs']>launch['resultObservedNs']
    assert not any(p['name'].lower() in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe'] for p in last['sample']['observation']['processes'])
  except Exception:failure=traceback.format_exc()
  finally:
   if monitor and monitor.poll() is None:
    monitor.terminate();monitor.wait(timeout=5)
   write(directory/'observer-stopped.json',{'identity':'r16-memory-observer-pair/1','cleanup':bool(failure)})
   if child.poll() is None:
    try:child.wait(5)
    except TimeoutError:pass
   launch['terminalExitCode']=child.poll();write(directory/'launch.json',launch)
 # Aggregation and expensive verification happen outside the measured child lifetime.
 reconstruction=subprocess.run([cfg['node'],'--input-type=module','-e',"import {reconstructLifecycleRecords} from './scripts/engine/lifecycle-record-writes.ts';console.log(JSON.stringify(reconstructLifecycleRecords(process.argv[1])));",str(directory)],cwd=ROOT,capture_output=True,text=True,creationflags=subprocess.CREATE_NO_WINDOW)
 write(directory/'reconstruction-process.json',{'exit':reconstruction.returncode,'stdout':reconstruction.stdout,'stderr':reconstruction.stderr})
 evaluated=subprocess.run([sys.executable,'-X','utf8','scripts/engine/evaluate-r16-memory-lifecycle.py',str(directory/'cycles.json'),'--manifest',str(directory/'method.json'),'--output',str(directory/'resource-audit.json')],cwd=ROOT,capture_output=True,text=True,creationflags=subprocess.CREATE_NO_WINDOW)
 write(directory/'resource-audit-process.json',{'exit':evaluated.returncode,'stdout':evaluated.stdout,'stderr':evaluated.stderr})
 pairs=[]
 try:
  assert reconstruction.returncode==0 and evaluated.returncode==0
  for dpi in [1,1.5,2]:
   for kind in ['cdp','electron']:
    name=f'capture-pair-{dpi}-{kind}.png'
    with Image.open(directory/name) as a,Image.open(Path(next(v['directory'] for v in cfg['windows'] if v['repetition']==row['repetition']))/name) as b:assert a.size==b.size and a.convert('RGBA').tobytes()==b.convert('RGBA').tobytes()
    pairs.append(name)
 except Exception:failure=(failure or '')+traceback.format_exc()
 reference=next(v['directory'] for v in cfg['windows'] if v['repetition']==row['repetition'])
 receipt={'status':'FAIL' if failure else 'PASS_PAIRED_ARM','repetition':row['repetition'],'mode':row['mode'],'directory':str(directory),'launch':launch,'failure':failure,'timeline':str(directory/'timeline/final.json') if timeline else None,'staticPixelPairs':pairs if reference!=str(directory) else [],'referenceCaptures':pairs if reference==str(directory) else [],'qualification':'NOT_RUN'}
 write(directory/'result.json',receipt);return receipt
def main():
 prepared_path=Path(sys.argv[1]).resolve();cfg=read(prepared_path);out=prepared_path.parent;assert cfg['identity']=='r16-memory-observer-pair/1'
 for p,h in cfg['hashes'].items():assert sha(p)==h,p
 assert not (out/'execution-start.json').exists(),'ONE_SHOT_ALREADY_STARTED'
 write(out/'execution-start.json',{'status':'STARTED','pid':os.getpid(),'preparedSha256':sha(prepared_path)})
 before=inventory.environment(out/'environment-before.json');rows=[];failure=None
 for row in cfg['windows']:
  result=run_window(row,cfg);rows.append(result);write(out/'progress.json',{'windows':rows,'qualification':'NOT_RUN'});print(json.dumps({'repetition':row['repetition'],'mode':row['mode'],'status':result['status'],'failure':result['failure']}),flush=True)
  if result['status']!='PASS_PAIRED_ARM':failure=result['failure'];break
 after=inventory.environment(out/'environment-after.json');changed=[p for p,h in cfg['hashes'].items() if sha(p)!=h]
 hashes={**cfg['hashes'],str(prepared_path):sha(prepared_path),str(Path(__file__)):sha(__file__)}
 artifacts={str(p):sha(p) for p in out.rglob('*') if p.is_file() and not any(n in p.parts for n in ['project','user-data','compute']) and p.name!='prepared.json'}
 status='PASS_SIX_PAIRED_ARMS' if not failure and len(rows)==6 and before==after and not changed else 'FAIL'
 write(out/'result.json',{'identity':cfg['identity'],'status':status,'windows':rows,'notRunArms':[{'repetition':r['repetition'],'mode':r['mode']} for r in cfg['windows'][len(rows):]],'failure':failure,'environmentStable':before==after,'changedInputs':changed,'hashes':hashes,'artifactHashes':artifacts,'qualification':'NOT_RUN','formalAdmission':False})
 print(json.dumps({'result':str(out/'result.json'),'status':status,'changedInputs':changed}),flush=True);return int(status=='FAIL')
if __name__=='__main__':raise SystemExit(main())
