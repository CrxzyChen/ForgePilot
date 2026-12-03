"""Run the frozen eighteen independent cells sequentially, with no sample replacement."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import time

def read(p): return json.loads(Path(p).read_text(encoding='utf-8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()

profile_path = 'docs/testing/R17-QUERY-REPLAY-TAIL-v2.json'
profile = read(profile_path)
assert profile['repetitions'] == [1, 2, 3] and profile['warmOperations'] == 8 and profile['measuredOperations'] == 100
actor = 'scripts/engine/measure-r17-query-replay-tail-v2.mjs'
base = Path('artifacts/engine-functional/r17-query-replay-tail-matrix-v2'); base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='matrix-', dir=base))
bindings = {p:sha(p) for p in [profile_path, actor, 'scripts/engine/r17-measurement-mcp-client.mjs', 'scripts/engine/evidence.ts', str(Path(__file__)), profile['preparedDelivery'], profile['fixture'], profile['policy'], profile['baseline']]}
result = dict(identity=profile['identity'], status='RUNNING', actorsStarted=False, bindings=bindings, cells=[], qualification='NOT_RUN', formalAdmission=False)
path = out / 'result.json'
def save(): path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
save(); print(json.dumps(dict(matrix=str(path))),flush=True)
result['actorsStarted'] = True
for repetition in profile['repetitions']:
    for mode in profile['entries']:
        for preset in profile['presets']:
            for p,h in bindings.items(): assert sha(p)==h,p
            command = ['node',actor,mode,preset,str(repetition)]
            cell = dict(mode=mode,preset=preset,repetition=repetition,command=command,startUnix=time.time(),status='RUNNING')
            result['cells'].append(cell); save()
            name=f'{repetition}-{mode}-{preset}'
            stdout_path,stderr_path = out/(name+'.stdout.log'),out/(name+'.stderr.log')
            completion = None
            with stdout_path.open('w',encoding='utf-8') as stdout, stderr_path.open('w',encoding='utf-8') as stderr:
                process = subprocess.Popen(command,stdout=subprocess.PIPE,stderr=stderr,text=True,encoding='utf-8',errors='replace')
                cell['observerPid']=process.pid; save()
                for line in process.stdout:
                    stdout.write(line);stdout.flush()
                    try: value=json.loads(line)
                    except json.JSONDecodeError: continue
                    if 'gate' in value: completion=value
                    elif 'completed' in value: print(json.dumps(value),flush=True)
                code=process.wait()
            cell.update(exitCode=code,endUnix=time.time(),stdout=str(stdout_path),stderr=str(stderr_path))
            if completion is None:
                cell['status']='INCOMPLETE_NO_GATE'
            else:
                cell.update(gate=completion['gate'],gateSha256=sha(completion['gate']),raw=completion['raw'],status=completion['status'],timingGroups=completion['timingGroups'])
            save();print(json.dumps(dict(completedCell=name,status=cell['status'])),flush=True)
assert len(result['cells'])==18
result['status']='RECORDED' if all(c['status']=='PASS' and c['exitCode']==0 for c in result['cells']) else 'INCOMPLETE_OR_FAILED'
result['measuredTimingGroups']=[g for c in result['cells'] for g in c.get('timingGroups',[])]
result['timingExceedingGroups']=[g for g in result['measuredTimingGroups'] if g['timingStatus']!='WITHIN_TARGET']
for p,h in bindings.items():assert sha(p)==h,p
save();print(json.dumps(dict(matrix=str(path),status=result['status'],groups=len(result['measuredTimingGroups']),exceeding=len(result['timingExceedingGroups']))),flush=True)
