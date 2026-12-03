"""Run a fixed source-current pair once; preserve all cycles and failures."""
import hashlib,json,os,subprocess,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,v):Path(p).write_bytes((json.dumps(v,indent=2)+'\n').encode('utf8'))
spec=read(BASE/'contract.json');assert spec['status']=='FROZEN_BEFORE_MEMORY_ACTORS'
for p,h in spec['hashes'].items():assert sha(p)==h,p
assert not(BASE/'execution-start.json').exists(),'ONE_SHOT_ALREADY_STARTED'
write(BASE/'execution-start.json',dict(status='STARTED',contractSha256=sha(BASE/'contract.json')))
env=dict(os.environ);env.pop('ELECTRON_RUN_AS_NODE',None)
for k in list(env):
    if k.startswith('AIGAME_STUDIO_')and'GATE'in k:env.pop(k)
rows=[];failed=False
for actor in spec['actors']:
    if failed:rows.append(dict(mode=actor['mode'],status='NOT_RUN_PREREQUISITE_FAILED'));continue
    out=Path(actor['actor']);args=[spec['electron'],*([spec['flag']]if actor['mode']=='cap4'else[]),actor['probe']]
    started=time.perf_counter();seen=0
    with(out/'stdout.txt').open('xb')as stdout,(out/'stderr.txt').open('xb')as stderr:
        proc=subprocess.Popen(args,cwd=ROOT,env=env,stdout=stdout,stderr=stderr,creationflags=subprocess.CREATE_NO_WINDOW)
        write(out/'execution-start.json',dict(status='STARTED',pid=proc.pid,args=args,contractSha256=sha(BASE/'contract.json')))
        while True:
            try:code=proc.wait(timeout=20)
            except subprocess.TimeoutExpired:
                count=sum((out/f'cycle-{i}.json').exists()for i in range(39))
                if count!=seen:
                    seen=count;print(json.dumps(dict(mode=actor['mode'],completedCycles=count,total=39,phase='FIXED_MEMORY_DIAGNOSTIC_NOT_QUALIFICATION')),flush=True)
                continue
            break
    raw=read(out/'workbench-result.json')if(out/'workbench-result.json').exists()else{}
    receipt=dict(mode=actor['mode'],status='PASS_TERMINAL_ORIGINAL_39_CYCLES'if code==0 and raw.get('status')=='PASS'and raw.get('cycles')==39 else'FAIL_PRESERVED',
        pid=proc.pid,args=args,exitCode=code,elapsedSeconds=time.perf_counter()-started,completedCycles=raw.get('cycles'),failure=raw.get('failure'),qualification='NOT_RUN',productChanged=False)
    write(out/'collection-terminal.json',receipt);rows.append(receipt);failed=receipt['status']=='FAIL_PRESERVED';print(json.dumps(receipt),flush=True)
    for p,h in spec['hashes'].items():assert sha(p)==h,p
result=dict(identity=spec['identity'],status='FAIL_PRESERVED'if failed else'PASS_ORIGINAL_FUNCTIONAL_WORK_MEASUREMENTS_REQUIRE_AUDIT',rows=rows,
    StudioMemoryLeakRootCause='UNRESOLVED',productChanged=False,productConfigurationAdopted=False,qualification='NOT_RUN',formalAdmission=False)
write(BASE/'result.json',result);print(json.dumps(dict(status=result['status'],actorStarts=sum('pid'in r for r in rows))),flush=True)
sys.exit(1 if failed else 0)
