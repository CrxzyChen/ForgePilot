"""One original source run with a guarded mixed-control-only preload."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'artifacts/engine-functional/r17-control-memory-diagnostic';base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base));(out/'controls').mkdir()
inputs=[Path(__file__),ROOT/'scripts/engine/r17-control-memory-diagnostic-preload.mjs',
 ROOT/'scripts/engine/measure-r17-control-memory.py',ROOT/'scripts/engine/measure-r17-control-phases-v2.mjs',
 ROOT/'docs/testing/R17-MIXED-CONTROL-MEMORY-DIAGNOSTIC-v1.json',ROOT/'docs/testing/R17-MEMORY-v3-WINDOW.json']
hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}
def put(name,value):(out/name).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
put('preparation.json',dict(identity='r17-mixed-control-memory-diagnostic/1',preparedAtUnixNs=time.time_ns(),hashes=hashes,
 qualification='NOT_RUN',formalAdmission=False,maximumActorSeconds=900))
env={**os.environ,'AIGAME_R17_MEMORY_DIAGNOSTIC_DIR':str(out/'controls')}
env['NODE_OPTIONS']=' '.join(filter(None,[env.get('NODE_OPTIONS',''),'--import='+inputs[1].as_uri()]))
lines=[]
with (out/'collector-output.txt').open('w',encoding='utf-8') as log:
 child=subprocess.Popen([sys.executable,'-X','utf8',str(inputs[2]),'source','--memory-v3'],cwd=ROOT,env=env,
                        stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf-8',creationflags=subprocess.CREATE_NO_WINDOW)
 for line in child.stdout:
  log.write(line);log.flush();print(line.strip(),flush=True);lines.append(line)
 code=child.wait()
diagnostics=[json.loads(p.read_text(encoding='utf-8')) for p in (out/'controls').glob('*/result.json')]
changed=[p for p,h in hashes.items() if hashlib.sha256(Path(p).read_bytes()).hexdigest()!=h]
summaries=[]
for line in lines:
 try:
  value=json.loads(line)
  if 'path' in value and 'coverage' in value:summaries.append(value)
 except ValueError:pass
result=dict(identity='r17-mixed-control-memory-diagnostic/1',status='RECORDED_DIAGNOSTIC' if code==0 and len(diagnostics)==1
 and diagnostics[0]['status']=='RECORDED_DIAGNOSTIC' and not changed else 'INCOMPLETE',exitCode=code,collectors=summaries,
 diagnostics=diagnostics,hashes=hashes,changedInputs=changed,qualification='NOT_RUN',formalAdmission=False,
 artifactHashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in out.rglob('*') if p.is_file()})
put('result.json',result);print(json.dumps(dict(result=str(out/'result.json'),status=result['status'],diagnostics=len(diagnostics))))
sys.exit(0 if result['status']=='RECORDED_DIAGNOSTIC' else 1)
