"""Freeze five unchanged original socket/ambient/point-light tests with owned output boundaries."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-original-player-socket-lighting-tests';BASE.mkdir(exist_ok=True)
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
 ('material_data_binding::tests::native_occlusion_affects_only_ambient','material_data_binding.rs','native_occlusion_affects_only_ambient',None,None,'ambient','logged-renderer'),
 ('native_render_lighting_gpu_test::actual_point_light_pixels_changes_cache_shadow_resize_and_device_recreation','native_render_lighting_gpu_test.rs','actual_point_light_pixels_changes_cache_shadow_resize_and_device_recreation',None,None,'point','logged-renderer'),
 ('animation_socket_resource::tests::ik_combinations','animation_socket_resource.rs','ik_combinations','AIGAME_IK_COMBINATIONS','p51-ik-combinations-Yffzrs/result.json','nested','none'),
 ('animation_socket_resource::tests::loads_saved_socket_project','animation_socket_resource.rs','loads_saved_socket_project','AIGAME_SOCKET_PROJECT_FIXTURE','p49-layer-root-socket-f0Fgqx/result.json','root','none'),
 ('animation_socket_resource::tests::machine_root_socket_matches_mcp','animation_socket_resource.rs','machine_root_socket_matches_mcp','AIGAME_MACHINE_ROOT_SOCKET_FIXTURE','p49-machine-root-socket-MtMBLM/result.json','root','none'),
]


def copied(index,source,destination):
    assert not source.is_symlink();destination.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(source,destination);bind(source);bind(destination)
    assert digest(source)==digest(destination);copies.append(dict(case=index,source=str(source),copy=str(destination),sha256=digest(source)))


def resources(index,old_root,new_root):
    new_root.mkdir()
    for prefix in ('assets','animations','models'):
        for source in sorted((old_root/prefix).rglob('*')):
            if source.is_file():copied(index,source,new_root/source.relative_to(old_root))


for index,(name,source,leaf,env,relative,mode,gpu) in enumerate(entries):
    folder=out/f'case-{index}';folder.mkdir();environment={};fixture=None
    if relative:
        original=ROOT/'artifacts'/relative;data=read(original);moves=[];fixture=folder/'fixture.json'
        if mode=='nested':
            for n,case in enumerate(data['cases']):
                prior=case['root'];resource_root=folder/f'resources-{n}';resources(index,Path(prior),resource_root)
                case['root']=str(resource_root);moves.append(dict(tokens=['cases',n,'root'],before=prior,after=str(resource_root)))
        else:
            prior=data['root'];resource_root=folder/'resources';resources(index,Path(prior),resource_root)
            data['root']=str(resource_root);moves.append(dict(tokens=['root'],before=prior,after=str(resource_root)))
        write(fixture,data);bind(original);bind(fixture);environment[env]=str(fixture)
        projections.append(dict(case=index,source=str(original),copy=str(fixture),relocations=moves,bytesExact=False))
    cases.append(dict(id=name,target='player',fixture=str(fixture) if fixture else None,originalAssertionId=f'crates/player/src/{source}::{leaf}::1',
        gpuEvidence=gpu,outputMode=mode,environment={**environment,'AIGAME_ANIMATION_PROFILE':'1','WGPU_BACKEND':'vulkan'}))
runner=ROOT/'scripts/engine/run-r16-original-socket-lighting.py';auditor=ROOT/'scripts/engine/check-r16-original-socket-lighting.py'
reference=ROOT/'scripts/engine/reference-r16-original-socket-lighting.mjs';pending=[reference,ROOT/'scripts/engine/rust-preservation.ts'];visited=set()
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
node=Path(shutil.which('node')).resolve();bind(node)
ledger=ROOT/'artifacts/engine-functional/R16/P86-02/run-bu0j6lpg/result.json';bind(ledger)
projection=out/'fixture-projection.json';write(projection,dict(copies=copies,projections=projections,historicalProjectSdkAdmission=False));bind(projection)
scope='Five unchanged original identities:27 ambient occlusion pixel cases,10 point-light frames/cache/removal/radius/shadow/device-recreation internal pipeline cases, four machine/layer IK combinations with/without root motion, full saved socket clip/layer/root-layer and machine-root sockets. Current1682-input opt3 debug test binary, exact neutral resource bytes/root-only relocations, original pixel/matrix/hash/clock/path/budget assertions. Ambient outputs stay under owned TEMP; point-light original output includes producer nanosecond identity and is discovered only from this child stdout, copied exactly and hashed. Private pipeline/CPU/reference evidence only, no public source admission, complete lighting/600frames, StudioGPU/RSS/two-host/default whole-suite/SDK/formal qualification.'
preparation=out/'preparation-contract.json';write(preparation,dict(identity='r16-original-socket-lighting-preparation/1',cases=cases,inputs=inputs,referenceOutput=str(out/'current-ts-reference.json'),scope=scope));bind(preparation)
with (out/'reference-stdout.txt').open('xb') as stdout,(out/'reference-stderr.txt').open('xb') as stderr:
    completed=subprocess.run([str(node),str(reference),str(preparation)],cwd=ROOT,stdout=stdout,stderr=stderr,timeout=60)
write(out/'reference-outcome.json',dict(exitCode=completed.returncode,command=[str(node),str(reference),str(preparation)]))
assert completed.returncode==0,str(out/'reference-stderr.txt')
for p in out.glob('reference-*'):bind(p)
bind(out/'current-ts-reference.json')
for p,h in inputs.items():assert digest(p)==h,p
contract=out/'contract.json';write(contract,dict(identity='r16-original-player-socket-lighting-tests/1',cases=cases,inputs=inputs,testExecutable=binding['snapshot'],
    testExecutableSha256=binding['sha256'],testBuildBinding=str(binding_path),originalLedger=str(ledger),runner=str(runner),reference=str(out/'current-ts-reference.json'),scope=scope,
    removedEnvironment=['VK_DRIVER_FILES','VK_ICD_FILENAMES','VK_ADD_DRIVER_FILES','VK_LOADER_DRIVERS_SELECT','VK_LOADER_DRIVERS_DISABLE']))
write(out/'audit-contract.json',dict(identity='r16-original-socket-lighting-audit/1',inputs={**inputs,str(contract):digest(contract)},receipt=str(out/'result.json'),runner=str(runner),output=str(out/'audit-result.json')))
print(json.dumps(dict(root=str(out),cases=len(cases),copies=len(copies),inputs=len(inputs))))
