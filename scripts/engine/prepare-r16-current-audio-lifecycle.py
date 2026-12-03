"""Rebind the original bounded 39-cycle lifecycle to the current private Studio."""
import hashlib
import json
import re
import shutil
import tempfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
PRIOR=ROOT/'artifacts/engine-functional/r16-memory-observer-pair/matrix-kUhTDd'
WORKBENCH=ROOT/'artifacts/engine-functional/R16/current-ordinary-studio-audio2-window/run-vCpuQS/result.json'
HOST=ROOT/'artifacts/engine-functional/r16-current-public-audio/prepared-4SIzYA/host-build-binding.json'

def sha(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
def read(path):return json.loads(Path(path).read_text(encoding='utf8'))
def write(path,value):Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

def main():
    previous=read(PRIOR/'prepared.json');wb=read(WORKBENCH);host=read(HOST)
    assert wb['status']=='PASS' and not wb['failures'] and not wb['skips'] and not wb['changedInputs']
    assert host['status']=='PASS_CURRENT_PRIVATE_HOST_BINARIES'
    bindings={**wb['hashes'],**wb['artifactHashes'],**host['sourceHashes'],**host['binaries'],**host['protectedHashes']}
    for path,expected in bindings.items():assert sha(path)==expected,path
    base=ROOT/'artifacts/engine-functional/r16-current-audio-lifecycle';base.mkdir(parents=True,exist_ok=True)
    out=Path(tempfile.mkdtemp(prefix='prepared-',dir=base));window=out/'studio';window.mkdir()
    old=PRIOR/'pair-1-off';source=old/'probe.mjs'
    assert sha(source)==previous['hashes'][str(source)]
    drift=[]
    for path,expected in previous['hashes'].items():
        full=Path(path)
        if 'artifacts' in full.parts:continue
        actual=sha(full) if full.is_file() else None
        if actual!=expected:drift.append(dict(path=path,originalSha256=expected,currentSha256=actual))
    app=Path(wb['cases'][0]['details']['result']).parent/'app'
    assert (app/'dist/electron/main/main.js').is_file()
    project=window/'project';project.mkdir();fixture={}
    for path in (old/'project').rglob('*'):
        if not path.is_file() or '.aigame' in path.relative_to(old/'project').parts:continue
        expected=previous['hashes'][str(path)];assert sha(path)==expected,path
        target=project/path.relative_to(old/'project');target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(path,target)
        fixture[str(target)]=expected
        bindings[str(path)]=expected
    assert len(fixture)==77
    text=source.read_text(encoding='utf8')
    line=next(row for row in text.splitlines() if row.startswith('const out='))
    replacement='const out='+json.dumps(str(window))+',root='+json.dumps(str(project))+',appRoot='+json.dumps(str(app))+';'
    assert text.count(line)==1
    generated=text.replace(line,replacement)
    assert generated.replace(replacement,line)==text
    assert len(re.findall(r'\bassert(?:\.\w+)?\s*\(',generated))==len(re.findall(r'\bassert(?:\.\w+)?\s*\(',text))==40
    probe=window/'probe.mjs';probe.write_text(generated,encoding='utf8')
    method=read(old/'method.json')
    method.update(candidate=str(probe),candidateHash=sha(probe),prepared=str(out/'prepared.json'),
        currentExecution='Current ordinary source/build admission; only output/project/app paths changed. Original40assertions and39cycles/120frames/32voices remain.',
        source=str(source),sourceHash=sha(source),currentPathPatch=dict(before=line,after=replacement),
        qualification='NOT_RUN',currentOriginalCase='P85-02-C3')
    write(window/'method.json',method)
    for path in [Path(__file__).resolve(),WORKBENCH,HOST,PRIOR/'prepared.json',source,old/'method.json',probe,window/'method.json',
                 ROOT/'scripts/engine/run-r16-memory-observer-pair.py',ROOT/'scripts/engine/evaluate-r16-memory-lifecycle.py',
                 ROOT/'scripts/engine/lifecycle-record-writes.ts',ROOT/'scripts/engine/suspended-owned-process.py']:
        bindings[str(path)]=sha(path)
    bindings.update(fixture)
    contract=dict(identity='r16-current-audio-lifecycle/1',status='FROZEN_BEFORE_EXECUTION',originalCase='P85-02-C3',
        prior=str(PRIOR/'prepared.json'),changedProductionAndToolBindings=drift,
        reason='Current audio inventory and pending UI initialization retirement, native scene/worker/render paths changed. Reuse current private binaries/build, rerun one required lifecycle workload; do not rerun the six-parent memory matrix.',
        studio=dict(parents=1,warmupCycles=9,measuredCycles=30,framesPerCycle=120,voices=32,originalAssertions=40,fixtureFiles=77),
        runner='Reuse original run_window off-arm implementation including owned-process/birth, deadline, original errors, resource evaluator and cleanup. This is one current lifecycle execution, not an observer-pair or memory qualification.',
        native='Separate original30cycle ordinary Player refresh required; not established by Studio execution.',
        secondPhysicalEndpoint='DEFERRED_NOT_RUN',qualification='NOT_RUN',formalAdmission=False,productSourceChanged=False)
    write(out/'contract.json',contract);bindings[str(out/'contract.json')]=sha(out/'contract.json')
    cfg=dict(identity=contract['identity'],status='PREPARED_NOT_EXECUTED',
        windows=[dict(repetition=1,mode='off',directory=str(window),entry=str(probe))],
        electron=previous['electron'],node=previous['node'],hashes=bindings,qualification='NOT_RUN')
    write(out/'prepared.json',cfg)
    print(json.dumps(dict(prepared=str(out/'prepared.json'),changedBindings=len(drift),fixtureFiles=len(fixture))))

if __name__=='__main__':main()
