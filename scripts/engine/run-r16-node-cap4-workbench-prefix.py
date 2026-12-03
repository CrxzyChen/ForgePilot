"""Run one source-current coupled-policy functional prefix, preserving failure."""
import hashlib,json,os,subprocess,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

def write(p,v):Path(p).write_bytes((json.dumps(v,indent=2)+'\n').encode('utf8'))

spec=read(BASE/'contract.json');assert spec['status']=='FROZEN_BEFORE_STUDIO_ACTOR'
for p,h in spec['hashes'].items():assert sha(p)==h,p
assert not(BASE/'execution-start.json').exists(),'ONE_SHOT_ALREADY_STARTED'
env=dict(os.environ);env.pop('ELECTRON_RUN_AS_NODE',None)
for k in list(env):
    if k.startswith('AIGAME_STUDIO_')and'GATE'in k:env.pop(k)
args=[spec['electron'],spec['flag'],spec['probe']]
with(BASE/'stdout.txt').open('xb')as stdout,(BASE/'stderr.txt').open('xb')as stderr:
    proc=subprocess.Popen(args,cwd=ROOT,env=env,stdout=stdout,stderr=stderr,creationflags=subprocess.CREATE_NO_WINDOW)
    write(BASE/'execution-start.json',dict(status='STARTED',pid=proc.pid,args=args,contractSha256=sha(BASE/'contract.json')))
    started=time.perf_counter()
    try:code=proc.wait(timeout=300)
    except subprocess.TimeoutExpired:
        write(BASE/'collection-observation-timeout.json',dict(status='OBSERVATION_TIMEOUT_NOT_TERMINAL',pid=proc.pid,actorRestarted=False))
        print(json.dumps(dict(status='OBSERVATION_TIMEOUT_CONTINUING_SAME_OWNED_ACTOR',pid=proc.pid)),flush=True)
        code=proc.wait()
result=dict(status='TERMINAL',pid=proc.pid,args=args,exitCode=code,elapsedSeconds=time.perf_counter()-started,qualification='NOT_RUN',productChanged=False)
write(BASE/'collection-terminal.json',result)
print(json.dumps(result),flush=True)
if(BASE/'workbench-result.json').exists():
    raw=read(BASE/'workbench-result.json');print(json.dumps(dict(status=raw['status'],cycles=raw['cycles'],failure=raw.get('failure'))),flush=True)
sys.exit(code)
