"""Run original Worker tasks once; retain each actual terminal result."""
import hashlib, json, subprocess, sys, time
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def write(p,v):
    Path(p).write_bytes((json.dumps(v,indent=2)+'\n').encode('utf8'))

spec=read(BASE/'contract.json')
assert spec['status']=='FROZEN_BEFORE_TASK_ACTORS'
for p,h in spec['hashes'].items():
    assert sha(p)==h,p
assert not(BASE/'execution-start.json').exists(),'ONE_SHOT_ALREADY_STARTED'
write(BASE/'execution-start.json',dict(status='STARTED',contractSha256=sha(BASE/'contract.json')))
rows=[];failed=False
for mode in spec['order']:
    for task in spec['tasks']:
        if failed:
            rows.append(dict(mode=mode,task=task['id'],status='NOT_RUN_PREREQUISITE_FAILED'))
            continue
        out=BASE/(mode+'-'+task['id']);out.mkdir()
        args=[spec['node'],*(spec['cap4Args']if mode=='cap4'else[]),task['script']]
        if task.get('extraOutput'):
            args.append(str(out/'actual-report.json'))
        started=time.perf_counter();code=None;error=None
        with (out/'stdout.txt').open('xb')as stdout,(out/'stderr.txt').open('xb')as stderr:
            try:
                proc=subprocess.Popen(args,cwd=ROOT,stdout=stdout,stderr=stderr,creationflags=subprocess.CREATE_NO_WINDOW)
                write(out/'started.json',dict(pid=proc.pid,args=args))
                code=proc.wait(timeout=180)
            except subprocess.TimeoutExpired:
                proc.kill();proc.wait();error='ACTOR_TIMEOUT_NO_REPLAY'
        receipt=dict(mode=mode,task=task['id'],status='PASS_TERMINAL_ORIGINAL_ASSERTIONS'if code==0 and error is None else'FAIL_PRESERVED',
            exitCode=code,error=error,args=args,pid=proc.pid,elapsedSeconds=time.perf_counter()-started,
            stdout=str(out/'stdout.txt'),stderr=str(out/'stderr.txt'),sourceSha256=sha(task['script']))
        write(out/'terminal.json',receipt);rows.append(receipt);failed=receipt['status']=='FAIL_PRESERVED'
        print(json.dumps({k:receipt[k]for k in ['mode','task','status','exitCode','elapsedSeconds']}),flush=True)
        for p,h in spec['hashes'].items():
            assert sha(p)==h,p
result=dict(identity=spec['identity'],status='FAIL_PRESERVED'if failed else'PASS_NODE_CLI_ORIGINAL_TASKS_ONLY',rows=rows,
    ElectronWorkerWorkloadAdmission='NOT_RUN',StudioMemoryLeakRootCause='UNRESOLVED',productChanged=False,qualification='NOT_RUN',formalAdmission=False)
write(BASE/'result.json',result)
print(json.dumps(dict(status=result['status'],actualTaskParents=sum('pid'in r for r in rows))),flush=True)
sys.exit(1 if failed else 0)
