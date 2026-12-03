"""Run the complete ordinary current Player test snapshot once."""
import hashlib,json,os,subprocess,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,v):Path(p).write_bytes((json.dumps(v,indent=2)+'\n').encode('utf8'))
spec=read(BASE/'contract.json');assert spec['status']=='FROZEN_BEFORE_DEFAULT_TEST_ACTOR'
for p,h in spec['inputs'].items():assert sha(p)==h,p
assert not(BASE/'execution-start.json').exists(),'ONE_SHOT_ALREADY_STARTED'
env={k:v for k,v in os.environ.items()if not k.startswith(('AIGAME_','R16_PRIVATE_'))};env.update(spec['environment'])
started=time.perf_counter()
with(BASE/'stdout.txt').open('xb')as stdout,(BASE/'stderr.txt').open('xb')as stderr:
    proc=subprocess.Popen(spec['command'],cwd=ROOT,env=env,stdout=stdout,stderr=stderr,creationflags=subprocess.CREATE_NO_WINDOW)
    write(BASE/'execution-start.json',dict(status='STARTED',pid=proc.pid,command=spec['command'],contractSha256=sha(BASE/'contract.json'),selectedEnvironment=spec['environment']))
    try:code=proc.wait(timeout=180)
    except subprocess.TimeoutExpired:
        write(BASE/'observation-timeout.json',dict(status='OBSERVATION_TIMEOUT_NOT_TERMINAL',pid=proc.pid,restarted=False));code=proc.wait()
changed=[p for p,h in spec['inputs'].items()if sha(p)!=h]
result=dict(identity=spec['identity'],status='TERMINAL_REQUIRES_CASE_COVERAGE_AUDIT',pid=proc.pid,command=spec['command'],exitCode=code,
    elapsedSeconds=time.perf_counter()-started,changedInputs=changed,productChanged=False,qualification='NOT_RUN',formalAdmission=False)
write(BASE/'result.json',result);print(json.dumps(result),flush=True);sys.exit(code)
