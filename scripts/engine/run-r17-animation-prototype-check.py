"""Capture a bounded check, its inputs, log, exact cases and binary identity."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r17-animation-static-upload'
BASE.mkdir(exist_ok=True)
phase=sys.argv[1]
commands={
 'unit':['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player','static_upload','--','--test-threads=1'],
 'gpu':['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player','controller_upload_actual_gpu','--','--ignored','--exact','--test-threads=1','--nocapture'],
 'full':['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player','--','--test-threads=1'],
 'build':['cargo','build','--locked','-p','ai-game-player','--bin','ai-game-player'],
 'guard':['node','scripts/check-r10-architecture-guard.ts'],
}
# Use exact fully qualified test name so a miss cannot silently count as success.
commands['gpu'][7]='animation_selected_residency_test::animation_prototype_upload_test::animation_static_upload_actual_calls_cache_revision_failure_and_device'
commands['selected-regression']=['cargo','test','--locked','-p','ai-game-player','--bin','ai-game-player','animation_selected_residency_test::selected_residency_cadence_validation_generation_release_budget_and_device','--','--ignored','--exact','--test-threads=1','--nocapture']
commands['derived-regression']=[*commands['gpu']];commands['derived-regression'][7]='animation_selected_residency_test::animation_upload_test::animation_upload_actual_selected_calls_parity_hold_failure_and_device'
commands['static-regression']=[*commands['gpu']];commands['static-regression'][7]='static_upload_events::tests::static_upload_actual_gpu_cold_warm_shared_revision_failure_and_device'
command=commands[phase]
out=Path(tempfile.mkdtemp(prefix=phase+'-',dir=BASE))
def sha(p):
 with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(p,v):p.write_text(json.dumps(v,indent=2)+'\n',encoding='utf8')
inputs=[Path(__file__),ROOT/'docs/design/R17-ANIMATION-STATIC-UPLOAD-v1.json',ROOT/'Cargo.toml',ROOT/'Cargo.lock',ROOT/'rust-toolchain.toml',ROOT/'.cargo/config.toml',*sorted((ROOT/'crates').rglob('*.rs')),*sorted((ROOT/'crates').rglob('Cargo.toml'))]
inputs += sorted((ROOT/'crates').rglob('*.wgsl'))
environment={}
if phase in ['gpu','selected-regression','derived-regression','static-regression']:
 import shutil
 prior=ROOT/'artifacts/engine-functional/R15/selected-residency-device/run-ngjUrF/result.json'
 gate=json.loads(prior.read_text(encoding='utf8'));assert gate['status']=='PASS'
 manifest=ROOT/'artifacts/engine-functional/r15-selected-residency-device/run-vbGQjb/device-fixture.json'
 known={**gate['hashes'],**gate['artifactHashes']}
 assert sha(manifest)==known[str(manifest)]
 fixture=json.loads(manifest.read_text(encoding='utf8'));source=Path(fixture['root']);snapshot=Path(fixture['snapshot'])
 for p in [manifest,snapshot,*[p for p in source.rglob('*') if p.is_file()]]:
  assert sha(p)==known[str(p)],str(p);inputs.append(p)
 copied=out/'fixture';shutil.copytree(source,copied)
 local=out/'device-fixture.json';write(local,{'root':str(copied),'snapshot':str(snapshot)})
 inputs.extend([prior,local,*[p for p in copied.rglob('*') if p.is_file()]])
 environment['AIGAME_SELECTED_RESIDENCY_FIXTURE']=str(local)
 environment['AIGAME_SELECTED_RESIDENCY_OUTPUT']=str(out/'device')

tool_versions={name:subprocess.check_output(command,cwd=ROOT,text=True).strip() for name,command in [('rustc',['rustc','--version']),('cargo',['cargo','--version']),('node',['node','--version'])]}
hashes={str(p):sha(p) for p in inputs}
import shutil
snapshots={}
for p in inputs:
 if p.is_relative_to(ROOT/'crates') or p==ROOT/'docs/design/R17-ANIMATION-STATIC-UPLOAD-v1.json':
  target=out/'sourceSnapshots'/p.relative_to(ROOT);target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,target);snapshots[str(p)]=str(target)
write(out/'started.json',{'command':command,'hashes':hashes,'environment':environment,'toolVersions':tool_versions,'started':time.time()})
print(json.dumps({'started':str(out),'command':command}),flush=True)
with (out/'output.log').open('wb') as log:
 try: result=subprocess.run(command,cwd=ROOT,env={**os.environ,**environment},stdout=log,stderr=subprocess.STDOUT,timeout=600);code=result.returncode
 except subprocess.TimeoutExpired:code='TIMEOUT'
log=(out/'output.log').read_text(encoding='utf8',errors='replace')
cases=[]
for name,body in re.findall(r'^test (\S+) \.\.\. (.*?)(?=\r?\ntest |\r?\nfailures:|\r?\ntest result:|\Z)',log,re.M|re.S):
 lines=[line.strip() for line in body.splitlines() if line.strip()]
 statuses=[line for line in lines if line in ['ok','FAILED'] or line.startswith('ignored')]
 if statuses:cases.append({'name':name,'status':statuses[-1]})
changed=[p for p,h in hashes.items() if sha(p)!=h]
artifacts={str(out/'output.log'):sha(out/'output.log')}
for match in re.findall(r'(?:FRAME|STATIC)_UPLOAD_ARTIFACT=(.+)',log):
 for p in Path(match.strip()).parent.rglob('*'):
  if p.is_file():artifacts[str(p.resolve())]=sha(p)
binaries={}
if phase=='build' and code==0:
 p=ROOT/'target/debug/ai-game-player.exe';binaries[str(p)]=sha(p)
if phase in ['gpu','unit','full','selected-regression','derived-regression','static-regression']:
 matches=re.findall(r'Running unittests .*?\(([^)]+\.exe)\)',log)
 for match in matches:
  p=ROOT/match;binaries[str(p)]=sha(p)
ok=code==0 and not changed
if phase in ['gpu','unit','full','selected-regression','derived-regression','static-regression']:
 ok=ok and bool(cases) and not any(c['status']=='FAILED' for c in cases)
if phase in ['gpu','selected-regression','derived-regression','static-regression']:ok=ok and len(cases)==1 and cases[0]['status']=='ok'
record={'identity':'r17-animation-static-upload-check/1','phase':phase,'status':'PASS' if ok else 'FAIL','command':command,'environment':environment,'toolVersions':tool_versions,'exitCode':code,'cases':cases,'hashes':hashes,'sourceSnapshots':snapshots,'changedInputs':changed,'artifacts':artifacts,'binaries':binaries,'qualification':'NOT_RUN','formalAdmission':False}
write(out/'result.json',record)
print(json.dumps({'record':str(out/'result.json'),'status':record['status'],'exitCode':code,'caseCount':len(cases),'counts':{s:sum(c['status'].split(',')[0]==s for c in cases) for s in ['ok','ignored','FAILED']},'tail':log[-1800:]}),flush=True)
sys.exit(not ok)
