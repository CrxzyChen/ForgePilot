"""Freeze six original mesh/event bindings and exact neutral bytes before native execution."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-original-player-mesh-binding-tests'
BASE.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=BASE))
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def write(path,value):
    with Path(path).open('x',encoding='utf8') as stream:json.dump(value,stream,indent=2)


binding_path=ROOT/'artifacts/engine-functional/r16-model-read-diagnostic/fix-9a1hbcbd/test-binding.json'
binding=read(binding_path);inputs=dict(binding['sourceHashes'])
assert len(inputs)==1682
for p,h in inputs.items():assert digest(p)==h,p


def bind(path):
    p=str(Path(path).resolve());h=digest(p)
    assert p not in inputs or inputs[p]==h;inputs[p]=h


copies=[];projections=[];cases=[]
entries=[
 ('animation_elbow_test::continuous_elbow','animation_elbow_test.rs','continuous_elbow','AIGAME_ELBOW_FIXTURE','p51-elbow-native-sFWCBZ/fixture.json','elbow','logged-and-source-asserted'),
 ('animation_event_resource::tests::saved_project_matches_mcp','animation_event_resource.rs','saved_project_matches_mcp','AIGAME_EVENT_PROJECT_FIXTURE','p49-events-mcp-FiGikH/native-project.json','root','none'),
 ('animation_layer_resource::tests::binds_published_layer_mesh','animation_layer_resource.rs','binds_published_layer_mesh','AIGAME_LAYER_MESH_FIXTURE','p50-layer-edited-native-ML9ugH/fixture.json','root','source-asserted'),
 ('animation_machine_resource::tests::binds_published_machine_mesh','animation_machine_resource.rs','binds_published_machine_mesh','AIGAME_MACHINE_MESH_FIXTURE','p50-machine-edited-native-NuzPLZ/fixture.json','root','none'),
 ('animation_mesh::tests::binds_current_model_weights','animation_mesh.rs','binds_current_model_weights','AIGAME_BOUND_MESH_FIXTURE','p48-edited-model-gpu-OOvaSL/weights.json','mesh','source-asserted'),
 ('static_glb::tests::reads_semantic_vertex_mapping','static_glb.rs','reads_semantic_vertex_mapping','AIGAME_VERTEX_MAPPING','p48-edited-model-gpu-OOvaSL/mapping.json','mapping','none'),
]


def copied(index,source,destination):
    assert not source.is_symlink()
    destination.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(source,destination);bind(source);bind(destination)
    assert digest(source)==digest(destination)
    copies.append(dict(case=index,source=str(source),copy=str(destination),sha256=digest(source)))


def resources(index,old_root,new_root):
    new_root.mkdir()
    for prefix in ('assets','animations','models'):
        for source in sorted((old_root/prefix).rglob('*')):
            if source.is_file():copied(index,source,new_root/source.relative_to(old_root))


for index,(name,source,name_leaf,env,relative,mode,gpu) in enumerate(entries):
    folder=out/f'case-{index}';folder.mkdir()
    original=ROOT/'artifacts'/relative;data=read(original);bind(original);moves=[]
    resource_root=folder/'resources'
    environment={}
    if mode=='elbow':
        prior=data['output'];data['output']=str(folder);moves.append(dict(tokens=['output'],before=prior,after=str(folder)))
        for n,scenario in enumerate(data['scenarios']):
            new_root=folder/scenario['kind'];prior=scenario['root']
            resources(index,Path(prior),new_root)
            scenario['root']=str(new_root);moves.append(dict(tokens=['scenarios',n,'root'],before=prior,after=str(new_root)))
        fixture=folder/'fixture.json';write(fixture,data);bind(fixture)
    elif mode=='root':
        prior=data['root'];resources(index,Path(prior),resource_root)
        data['root']=str(resource_root);moves.append(dict(tokens=['root'],before=prior,after=str(resource_root)))
        fixture=folder/'fixture.json';write(fixture,data);bind(fixture)
    else:
        resources(index,original.parent,resource_root)
        fixture=folder/original.name;copied(index,original,fixture)
        copied(index,original.parent/'mapped.glb',folder/'mapped.glb')
        environment['AIGAME_MAPPED_GLB']=str(folder/'mapped.glb')
        if mode=='mesh':environment['AIGAME_ANIMATION_ROOT']=str(resource_root)
    environment.update({env:str(fixture),'AIGAME_ANIMATION_PROFILE':'1','WGPU_BACKEND':'vulkan'})
    cases.append(dict(id=name,target='player',fixture=str(fixture),environment=environment,gpuEvidence=gpu,
      originalAssertionId=f'crates/player/src/{source}::{name_leaf}::1'))
    projections.append(dict(case=index,source=str(original),copy=str(fixture),relocations=moves,bytesExact=not moves))

runner=ROOT/'scripts/engine/run-r16-original-mesh-binding.py'
auditor=ROOT/'scripts/engine/check-r16-original-mesh-binding.py'
reference=ROOT/'scripts/engine/reference-r16-original-mesh-binding.mjs'
pending=[reference,ROOT/'scripts/engine/rust-preservation.ts'];visited=set()
while pending:
    source=pending.pop().resolve()
    if source in visited:continue
    visited.add(source);bind(source)
    if source.suffix not in ('.ts','.mjs','.js'):continue
    for spec in re.findall(r'(?:from\s*|import\s*\(\s*|import\s*)[\'\"](\.[^\'\"]+)[\'\"]',source.read_text(encoding='utf8')):
        path=source.parent/spec;candidates=[path,path.with_suffix('.ts')] if path.suffix=='.js' else [path]
        found=next((p for p in candidates if p.is_file()),None);assert found is not None,(source,spec);pending.append(found)
for directory in ('schemas','sdk/game-sdk'):
    for source in sorted((ROOT/directory).rglob('*')):
        if source.is_file():bind(source)
for path in (Path(__file__),runner,auditor,binding_path,Path(binding['snapshot']),Path(sys.executable),
    ROOT/'docs/testing/ROUND-16-CRITERIA.md',ROOT/'lib/roadmap.ts',ROOT/'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
    ROOT/'tests/fixtures/animation/deformation-strip.model.json',ROOT/'scripts/check-p48-animation-model-gpu.ts',
    ROOT/'scripts/check-p51-elbow-native.ts',ROOT/'scripts/check-p50-layer-edited-native.ts',ROOT/'scripts/check-p50-machine-edited-native.ts'):
    bind(path)
node=Path(shutil.which('node')).resolve();bind(node)
ledger=ROOT/'artifacts/engine-functional/R16/P86-02/run-bu0j6lpg/result.json';bind(ledger)
projection=out/'fixture-projection.json';write(projection,dict(copies=copies,projections=projections,
    allowedResourcePrefixes=['assets','animations','models'],historicalProjectSdkAdmission=False));bind(projection)
scope='Six unchanged original ignored identities, independent copies of complete neutral elbow/event/edited-layer/edited-machine/mapped-weight/GLB-mapping fixtures. Only root/output relocations; no manifest/SDK/project admission. Current1682-input debug opt3 test binding reused; original assertions, pixel/math thresholds, hashes and resource budgets unchanged. Full original GPU readbacks/source non-CPU assertions, CPU references and rejection/reconstruction evidence only. Direct GPU helpers do not log adapter identity; logged renderer adapter evidence is separately limited. No Studio GPU/RSS/two-host/public SDK/default whole-suite/formal acceptance or tolerance change.'
preparation=out/'preparation-contract.json';write(preparation,dict(identity='r16-original-mesh-binding-preparation/1',cases=cases,inputs=inputs,
    referenceOutput=str(out/'current-ts-reference.json'),scope=scope));bind(preparation)
with (out/'reference-stdout.txt').open('xb') as stdout,(out/'reference-stderr.txt').open('xb') as stderr:
    completed=subprocess.run([str(node),str(reference),str(preparation)],cwd=ROOT,stdout=stdout,stderr=stderr,timeout=60)
write(out/'reference-outcome.json',dict(exitCode=completed.returncode,command=[str(node),str(reference),str(preparation)]))
assert completed.returncode==0,str(out/'reference-stderr.txt')
for p in out.glob('reference-*'):bind(p)
bind(out/'current-ts-reference.json')
for p,h in inputs.items():assert digest(p)==h,p
contract=out/'contract.json';write(contract,dict(identity='r16-original-player-mesh-binding-tests/1',cases=cases,inputs=inputs,
    testExecutable=binding['snapshot'],testExecutableSha256=binding['sha256'],testBuildBinding=str(binding_path),originalLedger=str(ledger),
    runner=str(runner),reference=str(out/'current-ts-reference.json'),scope=scope,
    removedEnvironment=['VK_DRIVER_FILES','VK_ICD_FILENAMES','VK_ADD_DRIVER_FILES','VK_LOADER_DRIVERS_SELECT','VK_LOADER_DRIVERS_DISABLE']))
write(out/'audit-contract.json',dict(identity='r16-original-mesh-binding-audit/1',inputs={**inputs,str(contract):digest(contract)},
    receipt=str(out/'result.json'),runner=str(runner),output=str(out/'audit-result.json')))
print(json.dumps(dict(root=str(out),cases=len(cases),copies=len(copies),inputs=len(inputs))))
