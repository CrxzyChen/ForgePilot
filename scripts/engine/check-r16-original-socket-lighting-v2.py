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
assert len(receipt['cases'])==5 and not receipt['changedInputs'] and not receipt['skips']
recovery=read(policy['outputRecovery']);prior=read(recovery['originalReceipt']);failure=read(receipt['preservedOutputCollectionAuditFailure'])
assert recovery['nativeExecutions']==receipt['additionalNativeExecutions']==0 and recovery['originalNativeOutcomesUnchanged'] is True
assert recovery['productFixtureThresholdOracleBudgetsChanged'] is False and failure['nativeReruns']==0 and failure['auditExitCode']==1
assert digest(recovery['originalReceipt'])==recovery['originalReceiptSha256'] and digest(recovery['stdout'])==recovery['stdoutSha256']
assert receipt['caseOutcomeOverrides']=={'1':str(out/'case-1-v2.json')}
for index,(old,new) in enumerate(zip(prior['cases'],receipt['cases'])):
    if index!=1:assert old==new
    else:
        restored=copy.deepcopy(new)
        restored['originalGeneratedOutput']=None;restored['outputCopies']=[]
        restored.pop('outputMetadataRecoveredFromOriginalTerminalStdout');restored.pop('outputRecoveryNativeExecutions')
        assert restored==old and new['pid']==recovery['pid'] and new['exitCode']==0

assert receipt['formalAdmission'] is False and receipt['qualification']=='NOT_RUN'
build=read(contract['testBuildBinding'])
assert len(build['sourceHashes'])==1682 and all(contract['inputs'][p]==h for p,h in build['sourceHashes'].items())
assert build['sha256']==contract['testExecutableSha256'] and build['snapshot']==contract['testExecutable']
assert build['profile']=='debug' and build['compilerProfile']['opt_level']=='3'
assert len(read(contract['originalLedger'])['cases'][2]['details']['originalRustIgnores'])==112
reference=read(contract['reference']);proof=reference['proof'];assert len(proof)==4 and all(p['beforeHash']==p['afterHash'] for p in proof)
assert reference['originalTestIdentities']==677 and reference['retainedMacroAssertions']==4234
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
            assert move['tokens']==['root'] or (len(move['tokens'])==3 and move['tokens'][0]=='cases' and move['tokens'][1] in range(4) and move['tokens'][2]=='root')
            assert Path(move['after']).is_relative_to(out/f"case-{item['case']}")
        assert expected==actual
tree=ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate=next(n.value for n in ast.walk(tree) if isinstance(n,ast.Assign) and len(n.targets)==1 and isinstance(n.targets[0],ast.Name) and n.targets[0].id=='passed')
code=compile(ast.Expression(predicate),policy['runner'],'eval');controls=[];adapters=[]
for index,(case,selected) in enumerate(zip(receipt['cases'],contract['cases'])):
    assert case==read(receipt.get('caseOutcomeOverrides',{}).get(str(index),str(out/f'case-{index}.json'))) and case['id']==selected['id']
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
    if index in [0,1]:
        assert accept(actual) and case['gpuEvidenceAccepted'] is True
        for key,lines in [('missing-adapter',[]),('cpu-adapter',[s.replace('DiscreteGpu','Cpu').replace('IntegratedGpu','Cpu') for s in actual]),
            ('wrong-backend',[s.replace('Vulkan','Dx12') for s in actual])]:
            assert not accept(lines);controls.append(dict(case=index,id=key,status='PASS'))
    else:assert not actual and case['gpuEvidenceAccepted'] is True
    assert case['nonCpuOriginalAssertionReached'] is False
    adapters.extend(actual)
assert not receipt['failures'] and all(c['status']=='PASS' for c in receipt['cases'])
assert receipt['status']=='PASS_FIVE_ORIGINAL_SOCKET_LIGHTING_HARNESSES_ONLY'
assert len(adapters)==3
assert len(projection['projections'])==3 and sum(len(item['relocations']) for item in projection['projections'])==6
assert sum(p['assertions'] for p in proof)==23
full=reference['currentFullSourceCases'];assert len(full)==1 and full[0]['id']==contract['cases'][1]['id']
assert full[0]['historical677Proof'] is False and full[0]['currentCompiledSourceBinding'] is True
source=str((ROOT/full[0]['source']).resolve());assert build['sourceHashes'][source]==full[0]['sha256']==digest(source)
point=receipt['cases'][1];original_output=Path(point['originalGeneratedOutput'])
assert original_output.parent==ROOT/'artifacts/engine-functional/r15-point-light-gpu' and str(original_output) not in point['preexistingPointOutputs']
assert len(point['outputCopies'])==11
for item in point['outputCopies']:
    assert Path(item['source']).parent==original_output and Path(item['copy']).parent==out/'case-1/point-output'
    bind(item['source'],item['sha256']);bind(item['copy'],item['sha256'])
report=read(out/'case-1/point-output/result.json')
assert report['scope']=='INTERNAL_PIPELINE_PARTIAL_NOT_ACCEPTED' and report['status']=='PASS'
assert report['sourceAdmission']=='NOT_IMPLEMENTED' and report['complete600FrameQualification']=='NOT_RUN' and report['renderedFrames']==10
assert len(report['samples'])==6 and 'DiscreteGpu' in report['adapter'] and 'Vulkan' in report['adapter']
for sample in report['samples']:
    assert Path(sample['path']).parent==original_output
    path=out/'case-1/point-output'/Path(sample['path']).name
    with Image.open(path) as img:
        assert img.size==(128,128) and list(img.convert('RGBA').getpixel((64,64)))==sample['center']
    channel=0 if sample['color']=='red' else 1
    assert sample['center'][channel]>80 and all(sample['center'][i]<8 for i in range(3) if i!=channel)
comparisons=[];centers=[]
actual_ambient=list((out/'case-0/temporary').glob('forgepilot-ao-*'))
assert len(actual_ambient)==1;ambient=actual_ambient[0]
assert re.fullmatch(r'forgepilot-ao-'+str(receipt['cases'][0]['pid'])+r'-[0-9]+',ambient.name)
assert len(list(ambient.glob('*.png')))==27
for mode in ['diffuse','toon','pbr']:
    for label,rgba,strength in [('off',[0,255,0,0],0),('black',[0,255,255,0],1),('half',[128,0,0,255],1),('half-other',[128,255,255,0],1),('strength-half',[0,255,255,0],0.5)]:
        with Image.open(ambient/f'{mode}-{label}.png') as img:
            assert img.size==(128,128);center=img.convert('RGBA').getpixel((64,64))
        factor=(1-strength)+strength*rgba[0]/255;metal=0.8 if mode=='pbr' else 1
        for i,color in enumerate([0.6,0.4,0.3]):
            linear=color*factor*metal;srgb=linear*12.92 if linear<=0.0031308 else 1.055*linear**(1/2.4)-0.055
            assert abs(center[i]-srgb*255)<2
        centers.append(dict(mode=mode,label=label,center=list(center)))
    for a,b in [('half','half-other'),('direct-off','direct-on'),('emission-off','emission-on')]:
        first,second=ambient/f'{mode}-{a}.png',ambient/f'{mode}-{b}.png'
        with Image.open(first) as x,Image.open(second) as y:assert x.size==y.size==(128,128) and x.convert('RGBA').tobytes()==y.convert('RGBA').tobytes()
        comparisons.append(dict(first=str(first),second=str(second),size=[128,128],differingRgbaChannels=0))
first,second=out/'case-1/point-output/slot-four.png',out/'case-1/point-output/device-recreated.png'
with Image.open(first) as x,Image.open(second) as y:
    assert x.size==y.size==(128,128) and list(x.convert('RGBA').getpixel((64,64)))==list(y.convert('RGBA').getpixel((64,64)))==report['slotFour']
    difference=sum(a!=b for a,b in zip(x.convert('RGBA').tobytes(),y.convert('RGBA').tobytes()))
point_recreation=dict(first=str(first),second=str(second),centerExact=True,differingRgbaChannels=difference)
if difference==0:comparisons.append(dict(first=str(first),second=str(second),size=[128,128],differingRgbaChannels=0))
assert report['slotFour'][2]>80 and report['slotFour'][0]<8 and report['slotFour'][1]<8
assert all(c<8 for c in report['outsideRadius'][:3]+report['removed'][:3])
ik=read(contract['cases'][2]['fixture']);saved=read(contract['cases'][3]['fixture'])
assert len(ik['cases'])==4 and saved['rootLayerArgs'] and saved['rootLayerRemote']
for p,h in hashes.items():assert digest(p)==h,p
result=dict(identity=policy['identity'],status='PASS_ORIGINAL_SOCKET_IK_AMBIENT_AND_POINT_PIPELINE_EVIDENCE_ONLY',
    cases=[dict(id=s,status='PASS') for s in ['five-current-source-ledger-identities-and-four-historical-test-bodies','complete-neutral-root-projections-and-current-socket-reference',
        'five-durable-terminal-native-harnesses','actual-ambient-point-pixels-resource-lifecycle-and-full-socket-branches','false-execution-and-adapter-controls']],
    nativeOutcomes=receipt['cases'],originalIgnoredNativeOutcomes=receipt['cases'],nativeFailures=[],receipt=policy['receipt'],
    originalHistoricalTestBodyMacroAssertions=23,originalHistoricalTestBodyCount=4,additionalCurrentSourceBoundPointTest=full[0],
    originalSourceTestIdentitiesPreserved=677,allOriginalSourceMacroAssertionsPreserved=4234,
    actualAdapterRaw=adapters,actualLoggedHardwareGpuContexts=3,directGpuHelpersWithoutExportedAdapterIdentity=0,
    currentTsReference=contract['reference'],ambientFrames=27,ambientAnalyticCenters=centers,pointFrames=10,pointReport=str(out/'case-1/point-output/result.json'),
    independentExactRgbaComparisons=comparisons,pointRecreation=point_recreation,ikCombinations=4,savedSocketRootLayerBranchExecuted=True,
    originalAmbientSrgbChannelTolerance=2,originalSocketMatrixTolerance=1e-12,originalRootSocketMatrixTolerance=1e-8,
    sourceLightingAdmission='NOT_IMPLEMENTED',completeLighting600FrameQualification='NOT_RUN',
    originalResourceMutations='ORIGINAL_SOCKET_PATH_HASH_CLOCK_ROOT_SOURCE_HASH_RELOAD_AND_POINT_RADIUS_CACHE_NO_PARTIAL_UPLOAD_RECREATION_ASSERTIONS_REACHED_ALL_NEUTRAL_INPUTS_UNCHANGED',
    controls=controls,hashes=hashes,changedInputs=[],failures=[],skips=[],formalAdmission=False,qualification='NOT_RUN',historicalProjectSdkAdmission=False,
    outputRecovery=policy['outputRecovery'],preservedOutputCollectionAuditFailure=receipt['preservedOutputCollectionAuditFailure'],additionalNativeExecutions=0,
    productReleaseRebuilt=False,default112IgnoresUnchanged=True,StudioMemoryLeakRootCause='UNRESOLVED',scope=contract['scope'])
with Path(policy['output']).open('x',encoding='utf8') as stream:json.dump(result,stream,indent=2)
print(json.dumps(dict(status=result['status'],nativePasses=5,controls=len(controls),loggedContexts=3,exactRgbaPairs=len(comparisons),pointRecreationRgbaChannels=difference,bodyMacros=23)))
