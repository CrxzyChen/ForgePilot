"""Run the frozen9-cell MCP timing matrix serially, retaining every outcome."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import time

ROOT=Path(__file__).resolve().parents[2]
PROFILE=ROOT/'docs/testing/R17-NATIVE-LAUNCHER-TAIL-v1.json'
ACTOR=ROOT/'scripts/engine/measure-r17-native-launcher-tail.mjs'
parser=argparse.ArgumentParser();parser.add_argument('--prepared',required=True);args=parser.parse_args()
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
profile=read(PROFILE);assert profile['independentRuns']==3 and profile['measuredOperationsPerPreset']==100
receipt=ROOT/args.prepared;build=read(receipt);assert build['status']=='PREPARED_NOT_MEASURED'
for p,h in build['hashes'].items():assert sha(ROOT/p)==h,p
base=ROOT/'artifacts/engine-functional/r17-native-launcher-tail-matrix';base.mkdir(parents=True,exist_ok=True);out=Path(tempfile.mkdtemp(prefix='matrix-',dir=base))
gates=ROOT/'artifacts/engine-functional/R17/P88-01-native-launcher-tail';gates.mkdir(parents=True,exist_ok=True)
bindings={str(p):sha(p) for p in [Path(__file__).resolve(),PROFILE,ACTOR,receipt,Path(shutil.which('node'))]}
schedule=[dict(repetition=r,preset=p,mode=m) for r in [1,2,3] for p in profile['presets'] for m in profile['entries']]
state=dict(identity='r17-native-launcher-tail-matrix/1',status='RUNNING',schedule=schedule,cells=[],hashes=bindings,formalAdmission=False,qualification='NOT_RUN')
def write():
    target=out/'result.json';temporary=out/'result.tmp';temporary.write_text(json.dumps(state,ensure_ascii=False,indent=2)+'\n',encoding='utf8');temporary.replace(target)
write();print(json.dumps(dict(matrix=str(out),cells=9,status='FROZEN_BEFORE_ACTORS')),flush=True)
for index,cell in enumerate(schedule):
    if any(sha(p)!=h for p,h in bindings.items()):state['status']='STOPPED_SOURCE_CHANGED';break
    before=set(gates.iterdir());folder=out/f'cell-{index+1:02d}';folder.mkdir()
    argv=[shutil.which('node'),str(ACTOR),cell['mode'],cell['preset'],str(cell['repetition'])]
    argv.append(str(receipt))
    child=subprocess.Popen(argv,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
    state['active']=dict(index=index+1,pid=child.pid,command=argv,**cell);write()
    def consume(stream,name):
        with (folder/name).open('w',encoding='utf8') as output:
            for line in stream:
                output.write(line);output.flush()
                if 'BATCH_RESTORED' in line:print(line.strip(),flush=True)
    threads=[threading.Thread(target=consume,args=(child.stdout,'stdout.txt'),daemon=True),threading.Thread(target=consume,args=(child.stderr,'stderr.txt'),daemon=True)]
    for t in threads:t.start()
    expired=False
    try:code=child.wait(timeout=profile['observerLimits']['perCellWatchdogSeconds'])
    except subprocess.TimeoutExpired:expired=True;child.terminate();code=child.wait(timeout=15)
    for t in threads:t.join(10)
    added=set(gates.iterdir())-before
    row=dict(**cell,exitCode=code,watchdogExpired=expired,output=str(folder))
    if len(added)!=1 or expired:state['cells'].append(row);state['status']='STOPPED_INCOMPLETE_CELL';break
    gate_path=next(iter(added))/'result.json'
    if not gate_path.exists():state['cells'].append(row);state['status']='STOPPED_INCOMPLETE_CELL';break
    gate=read(gate_path)
    row.update(receipt=dict(path=str(gate_path),sha256=sha(gate_path)),status=gate['status'],cases=[dict(id=c['id'],status=c['status']) for c in gate['cases']])
    state['cells'].append(row);state.pop('active',None);write();print(json.dumps(dict(completed=index+1,total=9,**cell,status=gate['status'])),flush=True)
    if len(gate['cases'])!=3 or any(c['status']!='PASS' for c in gate['cases'][:2]) or gate['skips'] or gate['changedInputs']:
        state['status']='STOPPED_FUNCTIONAL_OR_IDENTITY_FAILURE';break
    if index<8:time.sleep(profile['observerLimits']['fixedInterCellSeconds'])
else:state['status']='COLLECTED'
state.pop('active',None);state['changedInputs']=[p for p,h in bindings.items() if sha(p)!=h]
state['artifactHashes']={str(p):sha(p) for p in out.glob('cell-*/*.txt')}
write();print(json.dumps(dict(result=str(out/'result.json'),status=state['status'],completed=len(state['cells']),timingFailures=sum(c.get('status')!='PASS' for c in state['cells']))),flush=True)
sys.exit(0 if state['status']=='COLLECTED' and not state['changedInputs'] else 1)
