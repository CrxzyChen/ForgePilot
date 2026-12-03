"""Freeze seven unchanged original morph assertions and their neutral input bytes."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-original-player-morph-math-tests';BASE.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=BASE));read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def write(path,value):
    with Path(path).open('x',encoding='utf8') as stream:json.dump(value,stream,indent=2)


binding_path=ROOT/'artifacts/engine-functional/r16-model-read-diagnostic/fix-9a1hbcbd/test-binding.json'
binding=read(binding_path);inputs=dict(binding['sourceHashes']);assert len(inputs)==1682
for p,h in inputs.items():assert digest(p)==h,p


def bind(path):
    p=str(Path(path).resolve());h=digest(p);assert p not in inputs or inputs[p]==h;inputs[p]=h


cases=[];copies=[];projections=[]
entries=[
 ('animation_morph::tests::morph_corner_gpu_parity','animation_morph.rs','morph_corner_gpu_parity','AIGAME_MORPH_GPU_FIXTURE','p51-morph-gpu-ntyNZR/fixture.json','source-asserted'),
 ('animation_morph::tests::morph_part_transform_parity','animation_morph.rs','morph_part_transform_parity','AIGAME_MORPH_PART_FIXTURE','p51-morph-part-transform-3AO9fR/fixture.json','none'),
 ('animation_morph_resource::tests::captures_shared_morph_resources','animation_morph_resource.rs','captures_shared_morph_resources','AIGAME_MORPH_RUNTIME_FIXTURE','p51-morph-runtime-ijlGkM/native-fixture.json','none'),
 ('animation_morph_resource::tests::matches_morph_layers','animation_morph_resource.rs','matches_morph_layers','AIGAME_MORPH_LAYERS_FIXTURE','p51-morph-layers-Nt2zMH/fixture.json','none'),
 ('animation_morph_resource::tests::matches_morph_machine','animation_morph_resource.rs','matches_morph_machine','AIGAME_MORPH_MACHINE_FIXTURE','p51-morph-machine-FcNhwQ/fixture.json','none'),
 ('animation_morph_resource::tests::matches_shared_morph_sampling','animation_morph_resource.rs','matches_shared_morph_sampling','AIGAME_MORPH_SAMPLE_FIXTURE','p51-morph-core-jnN7dB/native-fixture.json','none'),
 ('animation_morph_retarget::tests::expression_retarget_parity','animation_morph_retarget.rs','expression_retarget_parity','AIGAME_MORPH_RETARGET_FIXTURE','p51-morph-retarget-UAqJRb/fixture.json','none'),
]


def copied(index,source,destination):
    assert not source.is_symlink();destination.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(source,destination);bind(source);bind(destination)
    assert digest(source)==digest(destination);copies.append(dict(case=index,source=str(source),copy=str(destination),sha256=digest(source)))


for index,(name,source,leaf,env,relative,gpu) in enumerate(entries):
    folder=out/f'case-{index}';folder.mkdir();original=ROOT/'artifacts'/relative;data=read(original);moves=[]
    fixture=folder/'fixture.json'
    if index==2:
        old_root=Path(data['root']);resource_root=folder/'resources';resource_root.mkdir()
        for prefix in ('assets','animations','models'):
            for p in sorted((old_root/prefix).rglob('*')):
                if p.is_file():copied(index,p,resource_root/p.relative_to(old_root))
        moves.append(dict(tokens=['root'],before=data['root'],after=str(resource_root)));data['root']=str(resource_root)
        write(fixture,data);bind(original);bind(fixture)
    else:copied(index,original,fixture)
    projections.append(dict(case=index,source=str(original),copy=str(fixture),relocations=moves,bytesExact=not moves))
    cases.append(dict(id=name,target='player',fixture=str(fixture),originalAssertionId=f'crates/player/src/{source}::{leaf}::1',
        gpuEvidence=gpu,environment={env:str(fixture),'AIGAME_ANIMATION_PROFILE':'1','WGPU_BACKEND':'vulkan'}))
runner=ROOT/'scripts/engine/run-r16-original-morph-math.py';auditor=ROOT/'scripts/engine/check-r16-original-morph-math.py'
reference=ROOT/'scripts/engine/reference-r16-original-morph-math.mjs';pending=[reference,ROOT/'scripts/engine/rust-preservation.ts'];visited=set()
while pending:
    source=pending.pop().resolve()
    if source in visited:continue
    visited.add(source);bind(source)
    if source.suffix not in ('.ts','.mjs','.js'):continue
    for spec in re.findall(r'(?:from\s*|import\s*\(\s*|import\s*)[\'\"](\.[^\'\"]+)[\'\"]',source.read_text(encoding='utf8')):
        path=source.parent/spec;candidates=[path,path.with_suffix('.ts')] if path.suffix=='.js' else [path]
        found=next((p for p in candidates if p.is_file()),None);assert found is not None,(source,spec);pending.append(found)
for directory in ('schemas','sdk/game-sdk'):
    for p in sorted((ROOT/directory).rglob('*')):
        if p.is_file():bind(p)
for p in (Path(__file__),runner,auditor,binding_path,Path(binding['snapshot']),Path(sys.executable),ROOT/'docs/testing/ROUND-16-CRITERIA.md',
    ROOT/'lib/roadmap.ts',ROOT/'docs/design/ENGINE-FUNCTIONAL-PLAN.json'):bind(p)
failure_paths=[BASE/'prepared-hp002yrq/preparation-v1-failure.json',BASE/'prepared-b8ry79nl/preparation-v2-failure.json']
for failure_path in failure_paths:
    failure=read(failure_path);bind(failure_path)
    for p,h in failure['hashes'].items():assert digest(p)==h,p;bind(p)
node=Path(shutil.which('node')).resolve();bind(node)
ledger=ROOT/'artifacts/engine-functional/R16/P86-02/run-bu0j6lpg/result.json';bind(ledger)
projection=out/'fixture-projection.json';write(projection,dict(copies=copies,projections=projections,historicalProjectSdkAdmission=False));bind(projection)
scope='Seven unchanged original private morph identities, exact neutral fixture/resource bytes and one root relocation only. Current1682-input opt3 debug binary reused, original 2e-6 part-frame/1e-6 input/2e-5 GPU readback/1e-10 sampling thresholds and hashes/limits retained. Original corner GPU non-CPU assertion reached; direct helper adapter/readback arrays not separately exported. CPU sampler/layer/machine/capture/retarget/reference and original rejection evidence only. No historical project/public SDK/current WebGL/Studio GPU/RSS/two-host/default whole-suite/formal acceptance.'
preparation=out/'preparation-contract.json';write(preparation,dict(identity='r16-original-morph-math-preparation/1',cases=cases,inputs=inputs,referenceOutput=str(out/'current-ts-reference.json'),scope=scope));bind(preparation)
with (out/'reference-stdout.txt').open('xb') as stdout,(out/'reference-stderr.txt').open('xb') as stderr:
    completed=subprocess.run([str(node),str(reference),str(preparation)],cwd=ROOT,stdout=stdout,stderr=stderr,timeout=60)
write(out/'reference-outcome.json',dict(exitCode=completed.returncode,command=[str(node),str(reference),str(preparation)]))
assert completed.returncode==0,str(out/'reference-stderr.txt')
for p in out.glob('reference-*'):bind(p)
bind(out/'current-ts-reference.json')
for p,h in inputs.items():assert digest(p)==h,p
contract=out/'contract.json';write(contract,dict(identity='r16-original-player-morph-math-tests/1',cases=cases,inputs=inputs,testExecutable=binding['snapshot'],
    testExecutableSha256=binding['sha256'],testBuildBinding=str(binding_path),originalLedger=str(ledger),runner=str(runner),reference=str(out/'current-ts-reference.json'),scope=scope,
    preservedPreparationFailures=[str(p) for p in failure_paths],
    removedEnvironment=['VK_DRIVER_FILES','VK_ICD_FILENAMES','VK_ADD_DRIVER_FILES','VK_LOADER_DRIVERS_SELECT','VK_LOADER_DRIVERS_DISABLE']))
write(out/'audit-contract.json',dict(identity='r16-original-morph-math-audit/1',inputs={**inputs,str(contract):digest(contract)},receipt=str(out/'result.json'),runner=str(runner),output=str(out/'audit-result.json')))
print(json.dumps(dict(root=str(out),cases=len(cases),copies=len(copies),inputs=len(inputs))))
