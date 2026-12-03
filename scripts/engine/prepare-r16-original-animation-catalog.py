"""Freeze complete neutral inputs for seven original animation catalog/resource assertions."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-original-player-animation-catalog-tests';BASE.mkdir(exist_ok=True)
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
snapshot_relative='models/imports/animation-b2374285bce6330a879b432d14654a69/animation.import.json'
entries=[
 ('animation_morph_retarget_resource::tests::resource_and_native_draw','animation_morph_retarget_resource.rs','resource_and_native_draw','AIGAME_MORPH_RETARGET_RESOURCE_FIXTURE','p51-morph-retarget-resource-QIrNzt/fixture.json','root','logged-renderer'),
 ('animation_node_capture::tests::shared_catalog','animation_node_capture.rs','shared_catalog','AIGAME_NODE_CAPTURE_FIXTURE','p51-node-capture-DtTTwZ/native-fixture.json','root','none'),
 ('animation_node_mesh::tests::shared_unskinned_source','animation_node_mesh.rs','shared_unskinned_source','AIGAME_UNSKINNED_SOURCE_FIXTURE','p51-unskinned-source-FvSpSc/fixture.json','direct','none'),
 ('animation_resource::tests::attaches_layer_script_resources','animation_resource.rs','attaches_layer_script_resources','AIGAME_LAYER_SCRIPT_RESOURCES','p49-layer-script-resources-Pu9Yaq/fixture.json','root','none'),
 ('animation_resource::tests::batch_matches_shared_samples','animation_resource.rs','batch_matches_shared_samples','AIGAME_ANIMATION_BATCH_FIXTURE','p52-animation-batch-fTjRlg/native-fixture.json','direct','none'),
 ('animation_skinning::tests::gpu_skin_consumes_source_packet','animation_skinning.rs','gpu_skin_consumes_source_packet','AIGAME_SKIN_BRIDGE_FIXTURE','p48-gpu-packet-L0QY1Q/packet.json','direct','source-asserted'),
 ('animation_snapshot::tests::verifies_persisted_snapshot','animation_snapshot.rs','verifies_persisted_snapshot','AIGAME_SNAPSHOT_PATH','p48-native-snapshot-5bE04h/'+snapshot_relative,'snapshot','none'),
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
    folder=out/f'case-{index}';folder.mkdir();original=ROOT/'artifacts'/relative;data=read(original);moves=[];environment={}
    fixture=folder/'fixture.json'
    if mode=='root':
        prior=data['root'];resource_root=folder/'resources';resources(index,Path(prior),resource_root)
        data['root']=str(resource_root);moves.append(dict(tokens=['root'],before=prior,after=str(resource_root)))
        write(fixture,data);bind(original);bind(fixture);environment[env]=str(fixture)
    elif mode=='snapshot':
        resource_root=folder/'resources';resources(index,ROOT/'artifacts/p48-native-snapshot-5bE04h',resource_root)
        fixture=resource_root/snapshot_relative
        environment.update(AIGAME_SNAPSHOT_ROOT=str(resource_root),AIGAME_SNAPSHOT_PATH=snapshot_relative)
    else:copied(index,original,fixture);environment[env]=str(fixture)
    if index==0:
        base=ROOT/'artifacts/p51-morph-viewport-5ZXOmY/native-fixture.json';base_copy=folder/'draw-base.json'
        copied(index,base,base_copy);environment['AIGAME_MORPH_RETARGET_DRAW_BASE']=str(base_copy)
        asset=read(resource_root/'assets/asset-manifest.json')['assets'][0];draw=read(base_copy)['snapshot']['payload']['drawables'][0]
        assert draw['asset']['id']==asset['id'] and draw['asset']['derivedHash']==asset['sha256'] and draw['asset']['projectPath']==asset['path']
    projections.append(dict(case=index,source=str(original),copy=str(fixture),relocations=moves,bytesExact=not moves))
    cases.append(dict(id=name,target='player',fixture=str(fixture),originalAssertionId=f'crates/player/src/{source}::{leaf}::1',
        gpuEvidence=gpu,environment={**environment,'AIGAME_ANIMATION_PROFILE':'1','WGPU_BACKEND':'vulkan'}))
runner=ROOT/'scripts/engine/run-r16-original-animation-catalog.py';auditor=ROOT/'scripts/engine/check-r16-original-animation-catalog.py'
reference=ROOT/'scripts/engine/reference-r16-original-animation-catalog.mjs';pending=[reference,ROOT/'scripts/engine/rust-preservation.ts'];visited=set()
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
    ROOT/'lib/roadmap.ts',ROOT/'docs/design/ENGINE-FUNCTIONAL-PLAN.json',ROOT/'tests/fixtures/animation/deformation-strip.animation.json',
    ROOT/'tests/fixtures/animation/deformation-strip.model.json'):bind(p)
node=Path(shutil.which('node')).resolve();bind(node)
ledger=ROOT/'artifacts/engine-functional/R16/P86-02/run-bu0j6lpg/result.json';bind(ledger)
projection=out/'fixture-projection.json';write(projection,dict(copies=copies,projections=projections,historicalProjectSdkAdmission=False));bind(projection)
scope='Seven unchanged original private animation catalog/resource identities: expression retarget native draw, node catalog/unskinned mesh, layer catalog,256-instance batch,source GPU packet and imported snapshot verification. Exact complete neutral resource/fixture bytes, root-only relocation; retarget base asset/hash matches original resource. Current1682-input opt3 debug binary reused; original thresholds and mutation/hash/path/budget assertions retained. Logged native retarget Vulkan contexts separate from source packet direct non-CPU assertion without exported adapter/readback stream. No historical project/public SDK admission, current TS import rebuild, WebGL/Studio GPU/RSS/two-host/default whole-suite/formal qualification.'
preparation=out/'preparation-contract.json';write(preparation,dict(identity='r16-original-animation-catalog-preparation/1',cases=cases,inputs=inputs,referenceOutput=str(out/'current-ts-reference.json'),scope=scope));bind(preparation)
with (out/'reference-stdout.txt').open('xb') as stdout,(out/'reference-stderr.txt').open('xb') as stderr:
    completed=subprocess.run([str(node),str(reference),str(preparation)],cwd=ROOT,stdout=stdout,stderr=stderr,timeout=60)
write(out/'reference-outcome.json',dict(exitCode=completed.returncode,command=[str(node),str(reference),str(preparation)]))
assert completed.returncode==0,str(out/'reference-stderr.txt')
for p in out.glob('reference-*'):bind(p)
bind(out/'current-ts-reference.json')
for p,h in inputs.items():assert digest(p)==h,p
contract=out/'contract.json';write(contract,dict(identity='r16-original-player-animation-catalog-tests/1',cases=cases,inputs=inputs,testExecutable=binding['snapshot'],
    testExecutableSha256=binding['sha256'],testBuildBinding=str(binding_path),originalLedger=str(ledger),runner=str(runner),reference=str(out/'current-ts-reference.json'),scope=scope,
    removedEnvironment=['VK_DRIVER_FILES','VK_ICD_FILENAMES','VK_ADD_DRIVER_FILES','VK_LOADER_DRIVERS_SELECT','VK_LOADER_DRIVERS_DISABLE']))
write(out/'audit-contract.json',dict(identity='r16-original-animation-catalog-audit/1',inputs={**inputs,str(contract):digest(contract)},receipt=str(out/'result.json'),runner=str(runner),output=str(out/'audit-result.json')))
print(json.dumps(dict(root=str(out),cases=len(cases),copies=len(copies),inputs=len(inputs))))
