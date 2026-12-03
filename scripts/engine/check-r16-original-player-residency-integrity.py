"""Audit original terminal outcomes, fresh fixture admission, pixels and mutations."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
policy = json.loads(config.read_text(encoding='utf8'))
hashes = {}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected):
    path = str((ROOT / path).resolve())
    assert digest(path) == expected, path
    assert path not in hashes or hashes[path] == expected
    hashes[path] = expected


def rgba(path):
    with Image.open(path) as image:
        return image.convert('RGBA').copy()


def pixel_pair(first, second):
    a, b = rgba(first), rgba(second)
    assert a.size == b.size
    assert a.tobytes() == b.tobytes(), (first, second)
    return dict(first=str(first), second=str(second), size=list(a.size), differingRgbaPixels=0)


def center_bits(value):
    if isinstance(value, dict):
        return {k: center_bits(v) for k, v in value.items()}
    if isinstance(value, list):
        return [center_bits(v) for v in value]
    assert type(value) in (int, float)
    return struct.unpack('<I', struct.pack('<f', value))[0]


for path, expected in policy['inputs'].items():
    bind(path, expected)
bind(config, digest(config))
receipt_path = Path(policy['receipt'])
receipt = read(receipt_path)
bind(receipt_path, digest(receipt_path))
out = receipt_path.parent
contract = read(out / 'contract.json')
bind(out / 'contract.json', digest(out / 'contract.json'))
assert len(receipt['cases']) == 6 and receipt['skips'] == [] and receipt['changedInputs'] == []
assert receipt['qualification'] == 'NOT_RUN' and receipt['formalAdmission'] is False
assert receipt['productRebuilt'] is False and receipt['currentTestExecutableReused'] is True
for key in ('hashes', 'artifactHashes'):
    for path, expected in receipt[key].items():
        bind(path, expected)
binding = read(contract['testBuildBinding'])
assert binding['snapshot'] == contract['testExecutable'] and binding['sha256'] == contract['testExecutableSha256']
assert len(binding['sourceHashes']) == 1682
assert all(contract['inputs'][p] == h for p,h in binding['sourceHashes'].items())
bind(contract['testExecutable'], contract['testExecutableSha256'])
ledger = read(ROOT / contract['originalLedger'])['cases'][2]['details']['originalRustIgnores']
assert len(ledger) == 112
assert [c['id'] for c in receipt['cases']] == [c['id'] for c in contract['cases']]
assert all(sum(r['target'] == 'player' and r['name'] == c['id'] for r in ledger) == 1 for c in receipt['cases'])
proof = read(policy['assertions'])
selected = [r for r in proof['proof'] if r['originId'] in contract['originalAssertionIds']]
assert len(selected) == 4 and sum(r['assertions'] for r in selected) == 48
assert all(r['beforeHash'] == r['afterHash'] for r in selected)
static = subprocess.run(['node','--input-type=module','-e',
    "import {retainedRustAssertions} from './scripts/engine/rust-preservation.ts'; const ids=JSON.parse(process.argv[1]);console.log(JSON.stringify(retainedRustAssertions().proof.filter(p=>ids.includes(p.originId))));",
    json.dumps(contract['originalAssertionIds'])],cwd=ROOT,capture_output=True,text=True,encoding='utf8',check=True,timeout=30)
assert json.loads(static.stdout) == selected
producer = read(contract['freshSelectedProducer'])
assert producer['status'] == 'PASS_FRESH_CURRENT_PROJECT_BASIC_ANIMATION_FIXTURE_ONLY'
assert producer['ticks'] == 150 and producer['drawables'] == 640 and producer['selectedAnimatedDrawables'] == 128
assert producer['historicalProjectCopied'] is False and producer['nativePidAbsentAfterClose'] is True
assert producer['selections'] == dict(project='game-project/9',rendering='native-scene-render/1',animation='native-scene-animation/2',controller3='NOT_IMPLEMENTED_UNAVAILABLE')
assert producer['currentSdkTemplate'] == read(ROOT / 'templates/sdk/template.json')
assert producer['currentSdkTemplate']['id'] == 'core:game-sdk'
for key in ('inputHashes','generatedFiles'):
    for path, expected in producer[key].items():
        bind(path,expected)
bind(producer['currentInstalledSdkDeclaration']['path'],producer['currentInstalledSdkDeclaration']['sha256'])
provenance = read(out / 'fixture-provenance.json')
assert provenance['historicalProjectSdkAdmission'] is False
assert len(provenance['copies']) == 152 and len(provenance['projections']) == 5
for row in provenance['copies']:
    bind(row['source'],row['sha256'])
    bind(row['copy'],row['sha256'])
for row in provenance['projections']:
    original, relocated = read(row['source']), read(row['copy'])
    reconstructed = copy.deepcopy(relocated)
    for pointer in row['allowedRelocatedFields']:
        parts = pointer.strip('/').split('/')
        a,b = original,reconstructed
        for key in parts[:-1]:
            a=a[int(key)] if isinstance(a,list) else a[key]
            b=b[int(key)] if isinstance(b,list) else b[key]
        leaf=parts[-1]
        if isinstance(b,list): b[int(leaf)]=a[int(leaf)]
        else: b[leaf]=a[leaf]
    assert reconstructed == original
reference = subprocess.run(['node',contract['referenceDriver'],str(out/'contract.json')],cwd=ROOT,capture_output=True,text=True,encoding='utf8',check=True,timeout=60)
assert json.loads(reference.stdout) == contract['expectedReference']
assert json.loads((out/'reference-stdout.txt').read_text()) == contract['expectedReference']
tree=ast.parse(Path(policy['runner']).read_text(encoding='utf8'))
predicate=next(n.value for n in ast.walk(tree) if isinstance(n,ast.Assign) and len(n.targets)==1 and isinstance(n.targets[0],ast.Name) and n.targets[0].id=='passed')
code=compile(ast.Expression(predicate),policy['runner'],'eval')
controls=[]
for index,(case,item) in enumerate(zip(receipt['cases'],contract['cases'])):
    name=case['id']
    started=read(out/f'case-{index}-started.json')
    assert started == dict(id=name,pid=case['pid'],command=case['command']) and read(out/f'case-{index}.json') == case
    assert type(case['pid']) is int and case['pid']>0 and case['timedOut'] is False and case['changedInputs']==[]
    assert case['selectedEnvironment']==item['environment'] and case['processMetadata']=='RECORDED_BY_DURABLE_COLLECTOR'
    assert case['command']==[contract['testExecutable'],'--exact',name,'--ignored','--nocapture','--test-threads=1']
    text=(Path(case['artifactDirectory'])/'stdout.txt').read_text(encoding='utf8')
    check=lambda value,exit_code=0:bool(eval(code,dict(re=re,text=value,name=name,exit_code=exit_code)))
    native_pass=check(text,case['exitCode'])
    assert case['nativeHarnessStatus']==('PASS' if native_pass else 'FAIL')
    if native_pass:
        variants=[('zero-tests',text.replace('running 1 test','running 0 tests'),0),('wrong-identity',text.replace(name,'wrong_original_case'),0),('duplicate-identity',text+'test '+name+' ... ok\n',0),('failed-count',text.replace('1 passed; 0 failed','0 passed; 1 failed'),0),('ignored',text.replace('0 ignored','1 ignored'),0),('nonzero-exit',text,71)]
    else:
        failure_check=lambda value,exit_code=101:bool(exit_code!=0 and value.count('running 1 test')==1 and value.count('test '+name+' ... ')==1 and re.search(r'test result: FAILED\. 0 passed; 1 failed; 0 ignored; 0 measured; \d+ filtered out;',value))
        assert failure_check(text,case['exitCode'])
        assert (Path(case['artifactDirectory'])/'stderr.txt').read_text(encoding='utf8').strip()
        check=failure_check
        variants=[('zero-tests-failure',text.replace('running 1 test','running 0 tests'),101),('wrong-identity-failure',text.replace(name,'wrong_original_case'),101),('duplicate-identity-failure',text+'test '+name+' ... FAILED\n',101),('zero-failed-count',text.replace('0 passed; 1 failed','0 passed; 0 failed'),101),('ignored-failure',text.replace('0 ignored','1 ignored'),101),('zero-exit-failure',text,0)]
    for key,value,exit_code in variants:
        assert not check(value,exit_code)
        controls.append(dict(case=name,id=key,status='PASS'))
    raw=(Path(case['artifactDirectory'])/'stderr.txt').read_text(encoding='utf8')
    adapter=[line for line in raw.splitlines() if line.startswith('animation-profile-adapter ')]
    assert adapter==case['actualAdapterRaw']
    accept=lambda lines:bool(lines) and all(re.search(r'device_type: (DiscreteGpu|IntegratedGpu)',s) for s in lines)
    adapter_ok=accept(adapter) if item['hardwareGpu'] else not adapter
    assert adapter_ok==case['hardwareAdapterAccepted']
    if item['hardwareGpu'] and adapter_ok:
        for key,lines in [('missing-adapter',[]),('cpu-adapter',[s.replace('DiscreteGpu','Cpu').replace('IntegratedGpu','Cpu') for s in adapter]),('virtual-adapter',[s.replace('DiscreteGpu','VirtualGpu').replace('IntegratedGpu','VirtualGpu') for s in adapter])]:
            assert not accept(lines);controls.append(dict(case=name,id=key,status='PASS'))
    elif not item['hardwareGpu']:
        assert not (not ['unexpected GPU context']);controls.append(dict(case=name,id='cpu-test-rejects-unexpected-gpu-context',status='PASS'))
    assert case['status']==('PASS' if native_pass and adapter_ok else 'FAIL')
assert receipt['failures']==[c['id'] for c in receipt['cases'] if c['status']!='PASS']
all_pass=all(c['status']=='PASS' for c in receipt['cases'])
assert receipt['status']==('PASS_SIX_ORIGINAL_RESIDENCY_INTEGRITY_IDENTITIES_ONLY' if all_pass else 'MIXED_OR_FAILED_ORIGINAL_RESIDENCY_INTEGRITY_BATCH')
observations={};pairs=[]
if receipt['cases'][1]['status']=='PASS':
    native=out/'case-1/native';data=read(native/'selected-residency-gpu.json');empty=read(native/'empty-submission-parity.json')
    assert data['status']=='PASS' and data['full600FrameQualification']=='NOT_RUN'
    assert [r['cadence'] for r in data['scenarios'][:3]]==[1,2,4]
    assert len(empty['records'])==4 and empty['status']=='PASS' and empty['pixelsExact'] is True
    for exact in [False,True]:
        forced=next(r for r in empty['records'] if r['exactBounds']==exact and r['forceOriginal'])
        ordinary=next(r for r in empty['records'] if r['exactBounds']==exact and not r['forceOriginal'])
        assert forced['frames']==ordinary['frames']==2 and forced['submitted']>0 and forced['emptySkipped']==0
        assert ordinary['submitted']>0 and ordinary['submitted']+ordinary['emptySkipped']==forced['submitted']
        assert ordinary['emptySkipped']==0 if exact else ordinary['emptySkipped']>0
        for step in range(2):pairs.append(pixel_pair(native/f'submission-{str(exact).lower()}-true-{step}.png',native/f'submission-{str(exact).lower()}-false-{step}.png'))
    observations['selectedResidency']=dict(scenarios=data['scenarios'],actualEmptySubmissionRecords=empty['records'],counterScope='NATIVE_COUNTER_ASSERTIONS_AND_LITERAL_SCENARIO_SUMMARIES_ONLY_EMPTY_SUBMISSION_COUNTERS_SEPARATELY_EXPORTED')
if receipt['cases'][2]['status']=='PASS':
    native=out/'case-2/native';baseline=out/'baseline';rows=read(native/'node.json');old=read(baseline/'node.json')
    assert len(rows)==len(old)==3 and contract['cases'][2]['environment']['AIGAME_NODE_RESIDENCY_BASELINE']==str(baseline)
    for i,row in enumerate(rows):
        assert row['case']==i and row['work']==dict(sourceParses=1,modelDecodes=1,gpuUploads=1) and row['releasePayload']==0
        assert center_bits(row['centers'])==center_bits(old[i]['centers'])
        pairs.append(pixel_pair(native/f'case-{i}.png',baseline/f'case-{i}.png'))
        assert not (native/f'rejected-{i}.png').exists()
    observations['nodeResidency']=rows
if receipt['cases'][3]['status']=='PASS':
    rows=read(out/'case-3/native/dependencies.json');assert len(rows)==34 and all(r['rejected'] and r['error'] for r in rows)
    assert sum(r['fault']=='missing' for r in rows)==sum(r['fault']=='changed' for r in rows)==17
    observations['dependencyBarrier']=rows
if receipt['cases'][4]['status']=='PASS':
    native=out/'case-4/native'
    for materials in [1,4,8]:
        for tick in [0,30]:pairs.append(pixel_pair(native/f'm{materials}-t{tick}-old.png',native/f'm{materials}-t{tick}-new.png'))
    assert not (native/'invalid.png').exists() and not (native/'changed.png').exists()
    observations['bindingIdentity']=dict(pixelPairs=6,malformedBindingCases=24,samePathSourceChangesRejected=6,metrics='ORIGINAL_BOUND_TEST_ASSERTIONS_NO_SEPARATE_ERROR_CODE_EXPORT')
if receipt['cases'][5]['status']=='PASS':
    native=out/'case-5/native';data=read(native/'native-result.json');frames=read(contract['playbackFixture'])['frames']
    assert data['status']=='PASS' and len(data['records'])==24 and data['referencePoseTolerance']==1e-12 and data['pixelsExact'] is True
    visible=[]
    for i,frame in enumerate(frames):
        a,b=data['records'][2*i:2*i+2];m=frame['materials']
        assert a==dict(mode=frame['mode'],tick=frame['tick'],materials=m,cache=False,prepared=2*m,reused=0)
        assert b==dict(mode=frame['mode'],tick=frame['tick'],materials=m,cache=True,prepared=2,reused=2*(m-1))
        first=native/f'frame-{i}-cache-false.png';second=native/f'frame-{i}-cache-true.png';pairs.append(pixel_pair(first,second))
        image=rgba(first);assert image.size==(1280,720)
        counts=[0,0]
        for index,pixel in enumerate(image.getdata()):
            if pixel[2]>80:counts[int(index%1280>=640)]+=1
        assert min(counts)>10000;visible.append(dict(frame=i,bluePixels=counts))
    observations['playback']=dict(records=data['records'],visible=visible,referencePoseTolerance=1e-12)
for path,expected in hashes.items():assert digest(path)==expected,path
result=dict(identity=policy['identity'],status='PASS_SIX_CURRENT_ORIGINAL_RESIDENCY_INTEGRITY_IDENTITIES_ONLY' if all_pass else 'PASS_EVIDENCE_AUDIT_WITH_PRESERVED_NATIVE_FAILURES_ONLY',
    cases=[dict(id=name,status='PASS') for name in ['current-build-ledger-and-preserved-original-body-assertions','fresh-current-basic-sdk-fixture-and-isolated-root-projections','six-terminal-native-outcomes-and-real-adapter-contexts','available-native-results-pixels-counters-and-failure-evidence','false-execution-and-hardware-context-rejections']],
    receipt=policy['receipt'],selectedOriginalIgnoredIdentities=[dict(target='player',name=c['id']) for c in receipt['cases']],
    nativeOutcomes=[dict(id=c['id'],target=c['target'],status=c['status'],nativeHarnessStatus=c['nativeHarnessStatus'],pid=c['pid'],exitCode=c['exitCode']) for c in receipt['cases']],
    nativeFailures=receipt['failures'],originalAssertions=selected,originalHistoricalTestBodyMacroAssertions=48,
    R15AssertionMacroCount='NOT_CLAIMED_FROM_HISTORICAL_677_PROOF_FULL_CURRENT_SOURCE_BOUND',
    freshFixture=dict(receipt=contract['freshSelectedProducer'],ticks=150,drawables=640,selectedAnimatedDrawables=128,selections=producer['selections'],sdkVersion=producer['currentSdkTemplate']['version'],nativePidAbsentAfterClose=True),
    originalReference=contract['expectedReference'],observations=observations,imageComparisons=pairs,
    actualAdapterRaw=[s for c in receipt['cases'] for s in c['actualAdapterRaw']],
    originalDefaultSuiteIgnoredCount=112,historicalIgnoreLedgerPreserved=True,controls=controls,hashes=hashes,
    changedInputs=[],failures=[],skips=[],scope=contract['scope'],formalAdmission=False,qualification='NOT_RUN')
with Path(policy['output']).open('x',encoding='utf8') as stream:stream.write(json.dumps(result,indent=2)+'\n')
print(json.dumps(dict(status=result['status'],originalCases=6,nativePassed=sum(c['status']=='PASS' for c in receipt['cases']),nativeFailed=len(receipt['failures']),cases=5,controls=len(controls),hardwareContexts=len(result['actualAdapterRaw']),pixelPairs=len(pairs))))
