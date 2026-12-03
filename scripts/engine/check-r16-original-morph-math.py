"""Independent evidence/false-execution/pixel audit without upgrading unlogged GPU provenance."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import re
import sys
from PIL import Image

ROOT=Path(__file__).resolve().parents[2]
config=Path(sys.argv[1]).resolve();read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
policy=read(config);hashes={}


def digest(path):
    with Path(path).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def bind(path,h):
    p=str(Path(path).resolve());assert digest(p)==h,p
    assert p not in hashes or hashes[p]==h;hashes[p]=h


for p,h in policy['inputs'].items():bind(p,h)
bind(config,digest(config));receipt=read(policy['receipt']);out=Path(policy['receipt']).parent;contract=read(out/'contract.json')
bind(policy['receipt'],digest(policy['receipt']))
for key in ['hashes','artifactHashes']:
    for p,h in receipt[key].items():bind(p,h)
assert len(receipt['cases'])==7 and not receipt['changedInputs'] and not receipt['skips']
assert receipt['formalAdmission'] is False and receipt['qualification']=='NOT_RUN'
build=read(contract['testBuildBinding'])
assert len(build['sourceHashes'])==1682 and all(contract['inputs'][p]==h for p,h in build['sourceHashes'].items())
assert build['sha256']==contract['testExecutableSha256'] and build['snapshot']==contract['testExecutable']
assert build['profile']=='debug' and build['compilerProfile']['opt_level']=='3'
assert len(read(contract['originalLedger'])['cases'][2]['details']['originalRustIgnores'])==112
reference=read(contract['reference']);proof=reference['proof'];assert len(proof)==7 and all(p['beforeHash']==p['afterHash'] for p in proof)
assert reference['originalTestIdentities']==677 and reference['retainedMacroAssertions']==4234
assert len(contract['preservedPreparationFailures'])==2
for path in contract['preservedPreparationFailures']:
    failure=read(path)
    assert failure['nativeProcesses']==0 and failure['productChange'] is False and failure['fixtureOracleThresholdsChanged'] is False
    assert digest(failure['immutableReferenceSnapshot'])==failure['beforeReferenceSha256']
    for p,h in failure['hashes'].items():bind(p,h)
projection=read(out/'fixture-projection.json')
for item in projection['copies']:
    bind(item['source'],item['sha256']);bind(item['copy'],item['sha256'])
    assert Path(item['copy']).is_relative_to(out/f"case-{item['case']}")
for item in projection['projections']:
    expected=read(item['source']);actual=read(item['copy'])
    if item['bytesExact']:assert Path(item['source']).read_bytes()==Path(item['copy']).read_bytes()
    else:
        expected=copy.deepcopy(expected)
        for move in item['relocations']:
            target=expected
            for token in move['tokens'][:-1]:target=target[token]
            assert target[move['tokens'][-1]]==move['before'];target[move['tokens'][-1]]=move['after']
            assert move['tokens'] in [['root'],['output'],['scenarios',0,'root'],['scenarios',1,'root']]
            assert Path(move['after']).is_relative_to(out/f"case-{item['case']}")
        assert expected==actual
tree=ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate=next(n.value for n in ast.walk(tree) if isinstance(n,ast.Assign) and len(n.targets)==1 and isinstance(n.targets[0],ast.Name) and n.targets[0].id=='passed')
code=compile(ast.Expression(predicate),policy['runner'],'eval');controls=[];adapters=[]
for index,(case,selected) in enumerate(zip(receipt['cases'],contract['cases'])):
    assert case==read(out/f'case-{index}.json') and case['id']==selected['id']
    assert type(case['pid']) is int and case['pid']>0 and not case['timedOut']
    expected=[contract['testExecutable'],'--exact',case['id'],'--ignored','--nocapture','--test-threads=1']
    assert case['command']==expected
    assert case['selectedEnvironment']=={**selected['environment'],'TEMP':str(out/f'case-{index}/temporary'),'TMP':str(out/f'case-{index}/temporary')}
    assert read(out/f'case-{index}-started.json')==dict(id=case['id'],pid=case['pid'],command=expected)
    text=(out/f'case-{index}/stdout.txt').read_text(encoding='utf8');raw=(out/f'case-{index}/stderr.txt').read_text(encoding='utf8');name=case['id']
    check=lambda value,exit_code=0:bool(eval(code,dict(re=re,text=value,name=name,exit_code=exit_code)))
    assert check(text,case['exitCode'])==(case['nativeHarnessStatus']=='PASS')
    variants=[('zero-tests',text.replace('running 1 test','running 0 tests'),0),('wrong-case',text.replace(name,'wrong_case'),0),
        ('duplicate-case',text+'test '+name+' ... ok\n',0),('failed-count',text.replace('1 passed; 0 failed','0 passed; 1 failed'),0),
        ('ignored',text.replace('0 ignored','1 ignored'),0),('nonzero-exit',text,71)]
    if case['nativeHarnessStatus']=='PASS':
        for key,value,exit_code in variants:assert not check(value,exit_code);controls.append(dict(case=index,id=key,status='PASS'))
    else:assert case['exitCode']!=0 and 'FAILED' in text
    actual=[s for s in raw.splitlines() if s.startswith('animation-profile-adapter ')];assert actual==case['actualAdapterRaw']
    accept=lambda lines:bool(lines) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)',s) and 'backend: Vulkan' in s for s in lines)
    assert case['gpuEvidenceMode']==selected['gpuEvidence']
    assert not actual and case['gpuEvidenceAccepted'] is True
    assert case['nonCpuOriginalAssertionReached'] is (index==0)
    adapters.extend(actual)
assert not receipt['failures'] and all(c['status']=='PASS' for c in receipt['cases'])
assert receipt['status']=='PASS_SEVEN_ORIGINAL_MORPH_MATH_HARNESSES_ONLY'
assert not adapters
assert len(projection['projections'][2]['relocations'])==1
assert all(item['bytesExact'] for index,item in enumerate(projection['projections']) if index!=2)
expected_counts=[65,65,None,216,274,1650,67]
for index,count in enumerate(expected_counts):
    data=read(contract['cases'][index]['fixture'])
    if count is not None:assert len(data.get('samples',data.get('cases',[])))==count
sampling=read(contract['cases'][5]['fixture']);retarget=read(contract['cases'][6]['fixture'])
assert len(sampling['invalid'])==10 and len(retarget['invalid'])==7
native_counts={0:'PASS native morph corner/GPU parity: 65 samples',3:'Morph layer parity: 216 cases',4:'Morph machine parity: 274 samples',5:'Morph native parity: 1650 samples, 10 invalid resources',6:'expression retarget: 67 samples and 7 invalid profiles'}
for index,line in native_counts.items():assert line in (out/f'case-{index}/stdout.txt').read_text(encoding='utf8')
for p,h in hashes.items():assert digest(p)==h,p
result=dict(identity=policy['identity'],status='PASS_ORIGINAL_MORPH_GPU_PART_CAPTURE_LAYERS_MACHINE_SAMPLING_RETARGET_EVIDENCE_ONLY',
    cases=[dict(id=s,status='PASS') for s in ['seven-current-source-original-assertions-and-reference-comparisons','exact-neutral-byte-fixtures-and-one-root-projection',
        'seven-durable-terminal-native-harnesses','original-sample-counts-and-rejection-branches','false-execution-controls']],
    nativeOutcomes=receipt['cases'],originalIgnoredNativeOutcomes=receipt['cases'],nativeFailures=[],receipt=policy['receipt'],
    originalHistoricalTestBodyMacroAssertions=sum(p['assertions'] for p in proof),originalSourceTestIdentitiesPreserved=677,allOriginalSourceMacroAssertionsPreserved=4234,
    actualAdapterRaw=[],actualLoggedHardwareGpuContexts=0,directGpuHelpersWithoutExportedAdapterIdentity=1,
    hardwareProvenanceLimitation='Corner GPU original non-CPU assertion reached; helper adapter identity and readback arrays are not separately exported. No current WebGL or Studio GPU qualification.',
    currentTsReference=contract['reference'],sampleCounts=expected_counts,invalidSamplingResources=10,invalidRetargetProfiles=7,
    preservedPreparationFailures=contract['preservedPreparationFailures'],preparationFailureNativeProcesses=0,
    originalGpuThresholds=dict(partFrame=2e-6,inputFields=1e-6,readbackFields=2e-5),originalWeightThreshold=1e-10,
    originalResourceMutations='ORIGINAL_CAPTURE_MODEL_HASH_INVALID_RESOURCE_UNKNOWN_OVERRIDE_INVALID_MACHINE_LAYER_TRANSFORM_RETARGET_AND_NAN_ASSERTIONS_REACHED_ALL_INPUTS_UNCHANGED',
    controls=controls,hashes=hashes,changedInputs=[],failures=[],skips=[],formalAdmission=False,qualification='NOT_RUN',historicalProjectSdkAdmission=False,
    productReleaseRebuilt=False,default112IgnoresUnchanged=True,StudioMemoryLeakRootCause='UNRESOLVED',scope=contract['scope'])
with Path(policy['output']).open('x',encoding='utf8') as stream:json.dump(result,stream,indent=2)
print(json.dumps(dict(status=result['status'],nativePasses=7,controls=len(controls),bodyMacros=result['originalHistoricalTestBodyMacroAssertions'])))
