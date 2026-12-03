"""Execute each frozen original task once in a real Electron Browser parent."""
import hashlib,json,os,subprocess,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,v):Path(p).write_bytes((json.dumps(v,indent=2)+'\n').encode('utf8'))
spec=read(BASE/'contract.json');assert spec['status']=='FROZEN_BEFORE_TASK_ACTORS'
for p,h in spec['hashes'].items():assert sha(p)==h,p
assert not(BASE/'execution-start.json').exists(),'ONE_SHOT_ALREADY_STARTED'
write(BASE/'execution-start.json',dict(status='STARTED',contractSha256=sha(BASE/'contract.json')))
env=dict(os.environ);env.pop('ELECTRON_RUN_AS_NODE',None)
for k in list(env):
    if k.startswith('AIGAME_STUDIO_')and'GATE'in k:env.pop(k)
rows=[];failed=False
for mode in spec['order']:
    for task in spec['tasks']:
        if failed:
            rows.append(dict(mode=mode,task=task['id'],status='NOT_RUN_PREREQUISITE_FAILED'));continue
        out=BASE/(mode+'-'+task['id']);out.mkdir()
        args=[spec['electron'],*([spec['flag']]if mode=='cap4'else[]),spec['probe'],task['script'],str(out),mode]
        started=time.perf_counter()
        with(out/'stdout.txt').open('xb')as stdout,(out/'stderr.txt').open('xb')as stderr:
            proc=subprocess.Popen(args,cwd=ROOT,env=env,stdout=stdout,stderr=stderr,creationflags=subprocess.CREATE_NO_WINDOW)
            write(out/'started.json',dict(pid=proc.pid,args=args))
            try:code=proc.wait(timeout=240)
            except subprocess.TimeoutExpired:
                write(out/'observation-timeout.json',dict(status='OBSERVATION_TIMEOUT_NOT_TERMINAL',pid=proc.pid,actorRestarted=False))
                print(json.dumps(dict(status='OBSERVATION_TIMEOUT_CONTINUING_SAME_OWNED_ACTOR',pid=proc.pid)),flush=True)
                code=proc.wait()
        raw=read(out/'parent-result.json')if(out/'parent-result.json').exists()else{}
        receipt=dict(mode=mode,task=task['id'],status='PASS_TERMINAL_ORIGINAL_ASSERTIONS'if code==0 and raw.get('status')=='PASS_ORIGINAL_SOURCE_TASK_ASSERTIONS'else'FAIL_PRESERVED',
            exitCode=code,pid=proc.pid,args=args,elapsedSeconds=time.perf_counter()-started,sourceSha256=sha(task['script']),raw=raw)
        write(out/'terminal.json',receipt);rows.append(receipt);failed=receipt['status']=='FAIL_PRESERVED'
        print(json.dumps({k:receipt[k]for k in ['mode','task','status','exitCode','elapsedSeconds']}),flush=True)
        for p,h in spec['hashes'].items():assert sha(p)==h,p
result=dict(identity=spec['identity'],status='FAIL_PRESERVED'if failed else'PASS_ELECTRON_BROWSER_ORIGINAL_TASKS_ONLY',rows=rows,
    actualPerWorkerHeapSpaceSamples='NOT_RUN',statisticalThroughput='NOT_RUN',StudioMemoryLeakRootCause='UNRESOLVED',productChanged=False,qualification='NOT_RUN',formalAdmission=False)
write(BASE/'result.json',result);print(json.dumps(dict(status=result['status'],actualTaskParents=sum('pid'in r for r in rows))),flush=True)
sys.exit(1 if failed else 0)
