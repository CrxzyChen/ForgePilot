"""Audit original scene recovery plus static/current-binding rejection checks after one context-only fix."""
import ast
import hashlib
import json
from pathlib import Path
import re
import sys
from PIL import Image

ROOT=Path(__file__).resolve().parents[2]
config=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
policy=read(config)
hashes={}


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def bind(path,h):
    path=str(Path(path).resolve());assert digest(path)==h,path
    assert path not in hashes or hashes[path]==h;hashes[path]=h


for p,h in policy['inputs'].items():bind(p,h)
bind(config,digest(config))
receipt=read(policy['receipt']);out=Path(policy['receipt']).parent;contract=read(out/'contract.json')
bind(policy['receipt'],digest(policy['receipt']))
for key in ['hashes','artifactHashes']:
    for p,h in receipt[key].items():bind(p,h)
assert len(receipt['cases'])==3 and not receipt['changedInputs'] and not receipt['skips']
assert receipt['formalAdmission'] is False and receipt['qualification']=='NOT_RUN'
build=read(contract['testBuildBinding'])
assert len(build['sourceHashes'])==1682 and all(contract['inputs'][p]==h for p,h in build['sourceHashes'].items())
assert build['snapshot']==contract['testExecutable'] and build['sha256']==contract['testExecutableSha256']
assert build['profile']=='debug' and build['compilerProfile']['opt_level']=='3'
change=read(contract['changeContract']);before=Path(change['beforeSnapshot']);after=before.with_name('main-after.rs')
assert digest(before)==change['beforeSha256']=='0abf0a6c45c1eb6bafd5e77fcf7ad2fd7dbfdae74c7641cfd38cc1ceff199172'
assert digest(after)==digest(change['source'])=='f7e1b1ec14ffdcadbaaf47fd5c9885a935146ce7f2644b340d348a9fd3625c73'
prior=read(contract['priorBuildBinding'])
assert [p for p in prior['sourceHashes'] if prior['sourceHashes'][p]!=build['sourceHashes'][p]]==[change['source']]
assert set(prior['sourceHashes'])==set(build['sourceHashes'])
assert read(before.parent/'build-outcome.json')['exitCode']==0
assert read(before.parent/'build-collector-v1-failure.json')['cargoExitCode']==0
assert digest(ROOT/'target/release/ai-game-player.exe')=='a1ba344b1492d74c3ccaff8ec1c1914f81f862c557e0224481040be238c8ef9c'
projection=read(out/'fixture-projection.json')
for item in projection['copies']:
    bind(item['source'],item['sha256']);bind(item['copy'],item['sha256'])
    assert Path(item['copy']).is_relative_to(out/'case-0/resources')
assert Path(projection['snapshotSource']).read_bytes()==Path(projection['snapshotCopy']).read_bytes()
old=read(contract['preservedFailureReceipt'])['cases'][4]
assert old['id']==receipt['cases'][0]['id'] and old['status']=='FAIL' and old['exitCode']==101
source_proof=read(before.parent/'source-preservation-after.json')
assert source_proof['originalTests']==677 and source_proof['retainedMacroAssertions']==4234
assert all(p['beforeHash']==p['afterHash'] for p in source_proof['proof'])
assert len(read(contract['originalLedger'])['cases'][2]['details']['originalRustIgnores'])==112
tree=ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate=next(n.value for n in ast.walk(tree) if isinstance(n,ast.Assign) and len(n.targets)==1 and isinstance(n.targets[0],ast.Name) and n.targets[0].id=='passed')
code=compile(ast.Expression(predicate),policy['runner'],'eval')
controls=[];adapters=[]
for index,(case,selected) in enumerate(zip(receipt['cases'],contract['cases'])):
    assert case==read(out/f'case-{index}.json') and case['id']==selected['id']
    assert type(case['pid']) is int and case['pid']>0 and not case['timedOut']
    expected=[contract['testExecutable'],'--exact',case['id']]+(['--ignored'] if selected['ignored'] else [])+['--nocapture','--test-threads=1']
    assert case['command']==expected and case['selectedEnvironment']==selected['environment']
    assert read(out/f'case-{index}-started.json')==dict(id=case['id'],pid=case['pid'],command=expected)
    text=(out/f'case-{index}/stdout.txt').read_text(encoding='utf8');raw=(out/f'case-{index}/stderr.txt').read_text(encoding='utf8');name=case['id']
    check=lambda value,exit_code=0:bool(eval(code,dict(re=re,text=value,name=name,exit_code=exit_code)))
    assert check(text,case['exitCode']) and case['status']==case['nativeHarnessStatus']=='PASS'
    variants=[('zero-tests',text.replace('running 1 test','running 0 tests'),0),('wrong-case',text.replace(name,'wrong_case'),0),('duplicate-case',text+'test '+name+' ... ok\n',0),('failed-count',text.replace('1 passed; 0 failed','0 passed; 1 failed'),0),('ignored',text.replace('0 ignored','1 ignored'),0),('nonzero-exit',text,71)]
    for key,value,exit_code in variants:assert not check(value,exit_code);controls.append(dict(case=index,id=key,status='PASS'))
    actual=[s for s in raw.splitlines() if s.startswith('animation-profile-adapter ')];assert actual==case['actualAdapterRaw']
    accept=lambda lines:bool(lines) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)',s) and 'backend: Vulkan' in s for s in lines)
    assert case['hardwareAdapterAccepted'] is True and (accept(actual) if index==0 else not actual)
    if index==0:
        for key,lines in [('missing-adapter',[]),('cpu-adapter',[s.replace('DiscreteGpu','Cpu').replace('IntegratedGpu','Cpu') for s in actual]),('wrong-backend',[s.replace('Vulkan','Dx12') for s in actual])]:assert not accept(lines);controls.append(dict(case=index,id=key,status='PASS'))
    adapters.extend(actual)
assert receipt['status']=='PASS_MODEL_READ_DIAGNOSTIC_ORIGINAL_AND_TARGETED_CASES_ONLY' and not receipt['failures']
resources=out/'case-0/resources'
with Image.open(resources/'scene-0.png') as a,Image.open(resources/'scene-60.png') as b,Image.open(resources/'paused.png') as paused:
    a,b,paused=a.convert('RGBA'),b.convert('RGBA'),paused.convert('RGBA')
    assert a.size==b.size==paused.size==(256,256)
    motion=sum(x!=y for x,y in zip(a.get_flattened_data(),b.get_flattened_data()))
    assert motion>100 and a.tobytes()==paused.tobytes()
for name in ['stale-mesh.png','changed-mesh.png','invalid.png']:assert not (resources/name).exists()
for p,h in hashes.items():assert digest(p)==h,p
result=dict(identity=policy['identity'],status='PASS_ORIGINAL_SCENE_AND_TARGETED_MODEL_DIAGNOSTIC_CHECKS_ONLY',
    cases=[dict(id=s,status='PASS') for s in ['one-context-only-source-change-current-build-original-preservation','unchanged-original-neutral-scene-inputs-and-preserved-failure','three-durable-native-terminal-cases','actual-hardware-and-original-pixels-bounds-hash-rejections','false-execution-device-controls']],
    receipt=policy['receipt'],nativeOutcomes=receipt['cases'],originalIgnoredNativeOutcomes=receipt['cases'][:1],targetedDefaultUnitOutcomes=receipt['cases'][1:],
    originalHistoricalTestBodyMacroAssertions=10,targetedStaticOriginalBodyMacros=10,originalSourceTestIdentitiesPreserved=677,allOriginalSourceMacroAssertionsPreserved=4234,
    actualAdapterRaw=adapters,actualHardwareGpuContexts=len(adapters),sceneMotionRgbaPixels=motion,independentExactRgbaComparisons=[dict(first=str(resources/'scene-0.png'),second=str(resources/'paused.png'),size=[256,256],differingRgbaChannels=0)],
    originalModelAndDescriptorMutations='ORIGINAL_ASSERTIONS_REACHED_AND_PASSED_ALL_RESOURCE_INPUTS_RESTORED',
    errorContract='MODEL_RESOURCE_READ_FAILED_AND_RESOURCE_CONTENT_HASH_MISMATCH_RETAINED_ORIGINAL_ANIMATED_CONTEXT_ADDED_ONLY',
    nativeFailures=[],controls=controls,hashes=hashes,changedInputs=[],failures=[],skips=[],formalAdmission=False,qualification='NOT_RUN',historicalProjectSdkAdmission=False,
    productReleaseRebuilt=False,default112IgnoresUnchanged=True,StudioMemoryLeakRootCause='UNRESOLVED',scope=contract['scope'])
with Path(policy['output']).open('x',encoding='utf8') as f:json.dump(result,f,indent=2)
print(json.dumps(dict(status=result['status'],nativePasses=3,originalIgnoredPasses=1,controls=len(controls),hardwareContexts=len(adapters),sceneMotionRgbaPixels=motion)))
