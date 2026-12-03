"""Collect five exact original harness processes, preserving failures and unlogged GPU limits."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[2]
config=Path(sys.argv[1]).resolve()
assert config.is_relative_to(ROOT/'artifacts/engine-functional/r16-original-player-socket-lighting-tests')
out=config.parent;policy=json.loads(config.read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def write(path,value):
    with Path(path).open('x',encoding='utf8') as stream:json.dump(value,stream,indent=2)


hashes={**policy['inputs'],str(config):digest(config)}
for p,h in hashes.items():assert digest(p)==h,p
assert len(policy['cases'])==5 and digest(policy['testExecutable'])==policy['testExecutableSha256']
environment={k:v for k,v in os.environ.items() if k not in policy['removedEnvironment'] and not k.startswith('AIGAME_')}
cases=[]
for index,item in enumerate(policy['cases']):
    folder=out/f'case-{index}';temporary=folder/'temporary';temporary.mkdir()
    selected={**item['environment'],'TEMP':str(temporary),'TMP':str(temporary)}
    command=[policy['testExecutable'],'--exact',item['id'],'--ignored','--nocapture','--test-threads=1']
    preexisting_point_outputs=sorted(str(p.resolve()) for p in (ROOT/'artifacts/engine-functional/r15-point-light-gpu').glob('run-*') if p.is_dir()) if index==1 else []
    print('EXECUTE '+item['id'],flush=True)
    with (folder/'stdout.txt').open('xb') as stdout,(folder/'stderr.txt').open('xb') as stderr:
        child=subprocess.Popen(command,cwd=ROOT,env={**environment,**selected},stdout=stdout,stderr=stderr,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0)
        write(out/f'case-{index}-started.json',dict(id=item['id'],pid=child.pid,command=command))
        timed_out=False
        try:exit_code=child.wait(timeout=180)
        except subprocess.TimeoutExpired:
            timed_out=True;child.kill();exit_code=child.wait()
    text=(folder/'stdout.txt').read_text(encoding='utf8');stderr=(folder/'stderr.txt').read_text(encoding='utf8');name=item['id']
    passed=(exit_code==0 and text.count('running 1 test')==1 and text.count('test '+name+' ... ')==1
        and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;',text))
    actual=[s for s in stderr.splitlines() if s.startswith('animation-profile-adapter ')]
    adapter_ok=(bool(actual) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)',s) and 'backend: Vulkan' in s for s in actual)) if item['gpuEvidence'] in ['logged-and-source-asserted','logged-renderer'] else not actual
    output_copies=[];original_output=None
    if index==1:
        found=re.findall(r'^R15_POINT_LIGHT_GPU (.+)$',text,re.M)
        if found:
            assert len(found)==1
            original_output=Path(found[0].strip()).resolve()
            assert original_output.parent==ROOT/'artifacts/engine-functional/r15-point-light-gpu'
            assert re.fullmatch(r'run-[0-9]+',original_output.name) and str(original_output) not in preexisting_point_outputs
            copied_output=folder/'point-output';copied_output.mkdir()
            for source in sorted(original_output.iterdir()):
                assert source.is_file() and not source.is_symlink()
                destination=copied_output/source.name;shutil.copyfile(source,destination)
                assert digest(source)==digest(destination)
                output_copies.append(dict(source=str(source),copy=str(destination),sha256=digest(source)))
    changed=[p for p,h in hashes.items() if digest(p)!=h]
    row=dict(id=name,target='player',status='PASS' if passed and adapter_ok and not changed and not timed_out else 'FAIL',
        nativeHarnessStatus='PASS' if passed else 'FAIL',pid=child.pid,exitCode=exit_code,timedOut=timed_out,
        command=command,selectedEnvironment=selected,artifactDirectory=str(folder),actualAdapterRaw=actual,
        gpuEvidenceMode=item['gpuEvidence'],gpuEvidenceAccepted=bool(adapter_ok),
        nonCpuOriginalAssertionReached=bool(passed) and item['gpuEvidence'] in ['source-asserted','logged-and-source-asserted'],changedInputs=changed,
        processMetadata='RECORDED_BY_DURABLE_COLLECTOR')
    row['originalGeneratedOutput']=str(original_output) if original_output else None
    row['preexistingPointOutputs']=preexisting_point_outputs
    row['outputCopies']=output_copies
    write(out/f'case-{index}.json',row);cases.append(row)
    print(json.dumps(dict(id=name,status=row['status'],nativeHarnessStatus=row['nativeHarnessStatus'],exitCode=exit_code)),flush=True)
result=dict(identity=policy['identity'],status='PASS_FIVE_ORIGINAL_SOCKET_LIGHTING_HARNESSES_ONLY' if all(c['status']=='PASS' for c in cases) else 'MIXED_OR_FAILED_ORIGINAL_SOCKET_LIGHTING_BATCH',
    cases=cases,hashes=hashes,artifactHashes={str(p):digest(p) for index in range(5) for p in (out/f'case-{index}').rglob('*') if p.is_file()},
    changedInputs=sorted({p for c in cases for p in c['changedInputs']}),failures=[c['id'] for c in cases if c['status']!='PASS'],
    skips=[],formalAdmission=False,qualification='NOT_RUN',productRebuilt=False,currentTestExecutableReused=True,scope=policy['scope'])
for row in cases:
    for item in row['outputCopies']:result['artifactHashes'][item['source']]=item['sha256']
for p in out.glob('case-*.json'):result['artifactHashes'][str(p)]=digest(p)
write(out/'result.json',result)
print(json.dumps(dict(status=result['status'],receipt=str(out/'result.json'))),flush=True)
sys.exit(0 if not result['failures'] else 1)
