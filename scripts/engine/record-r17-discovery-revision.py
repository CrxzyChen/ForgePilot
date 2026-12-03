"""Verify complete discovery replies and original execution-revision controls."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path('D:/game-creator')
def read(p):return json.loads(Path(p).read_text(encoding='utf-8'))
hashes={}
def bind(p,h=None):
    p=(ROOT/p).resolve();key=str(p)
    if key not in hashes:
        with p.open('rb') as f:hashes[key]=hashlib.file_digest(f,'sha256').hexdigest()
    assert h is None or hashes[key]==h,key
    return hashes[key]

def validate(row):
    assert row['status']=='PASS'
    assert [(c['name'],c['label']) for c in row['calls']]==[
        ('runtime.sdk.describe','initial'),('component.types','components'),
        ('runtime.sdk.describe','same-size-same-mtime-invalid-version'),('runtime.sdk.describe','restored')]
    initial,components,invalid,restored=[c['value'] for c in row['calls']]
    assert initial==restored and initial['state']=='selection-checked'
    assert initial['sdkVersion']=='game-sdk/2' and initial['implementation']=='partial'
    assert initial['qualification']=='NOT_EVALUATED' and initial['evidence']['status']=='NOT_BOUND'
    assert initial['evidence']['executionRevision'] is None
    assert initial['operations'] and all(o['instrumentation']=='NOT_IMPLEMENTED' for o in initial['operations'])
    assert invalid['state']=='invalid-configuration' and invalid['sdkVersion'] is None and invalid['protocol'] is None
    assert invalid['operations']==invalid['evidence']['checks']==[]
    assert invalid['qualification']=='NOT_EVALUATED' and invalid['evidence']['status']=='NOT_BOUND'
    assert set(row['selectedTypes']) <= {c['type'] for c in components}
    assert all(c['runtimeSupport']['qualification']=='NOT_EVALUATED' for c in components)
    m=row['mutation'];assert m['originalSha256']!=m['invalidSha256']
    assert abs(m['originalMtimeMs']-m['changedMtimeMs'])<1

selection = None
if len(sys.argv) > 1:
    assert len(sys.argv) == 2
    selection = read(sys.argv[1]);bind(sys.argv[1])
    assert selection['identity'] == 'r17-discovery-current-runs/1'
profile_path=selection['profile'] if selection else 'docs/testing/R17-DISCOVERY-REVISION-v1.json'
profile=read(ROOT/profile_path);bind(profile_path)
gate_path=ROOT/(selection['gate'] if selection else 'artifacts/engine-functional/R17/discovery-revision/run-4KFy2j/result.json')
gate=read(gate_path);bind(gate_path)
assert gate['status']=='PASS' and len(gate['cases'])==9 and gate['failures']==gate['skips']==gate['changedInputs']==[]
for p,h in (gate['hashes']|gate['artifactHashes']).items():bind(p,h)
raw=ROOT/(selection['observations'] if selection else 'artifacts/engine-functional/r17-discovery-revision/run-3iTQHY/observations.json')
rows=read(raw)
assert [(r['preset'],r['entry']) for r in rows]==[(p,e) for p in profile['presets'] for e in profile['entries']]
references={};wire_replies=0
for row in rows:
    validate(row)
    reference=[c['value'] for c in row['calls']]
    assert references.setdefault(row['preset'],reference)==reference
    root=Path(row['root'])
    for p,h in row['sourceHashes'].items():bind(root/p,h)
    manifest=root/'scripts/runtime.json';source=manifest.read_bytes()
    assert hashlib.sha256(source).hexdigest()==row['mutation']['originalSha256']
    invalid=source.replace(b'game-project/10',b'game-project/99')
    assert len(source)==len(invalid)==row['mutation']['bytes']
    assert hashlib.sha256(invalid).hexdigest()==row['mutation']['invalidSha256']
    if row['entry']!='human-registry':
        lines=(root/'wire.jsonl').read_text(encoding='utf-8').splitlines()
        assert len(lines)==4
        for index,(line,call) in enumerate(zip(lines,row['calls'])):
            message=json.loads(line);assert message['id']==index+1 and not message.get('error') and not message['result'].get('isError')
            assert message['result']['structuredContent']==call['value'];wire_replies+=1
assert wire_replies==24
accept_root=ROOT/(selection['acceptanceRoot'] if selection else 'artifacts/r10-capability-acceptance-execution-v3/run-CMhNFv')
accept=read(accept_root/'result.json');bind(accept_root/'result.json')
assert accept['status']=='PASS' and accept['qualification']=='NOT_RUN'
for p,h in accept['hashes'].items():bind(p,h)
states={'incomplete':'NOT_RUN','missing':'NOT_RUN','backend':'NOT_RUN','pass':'PASS','failed':'FAIL',
        'laterMutation':'FAIL','laterReportMutation':'FAIL','futureMutation':'FAIL','missingFutureInput':'NOT_RUN',
        'escapedInput':'NOT_RUN','missingExecutable':'NOT_RUN','missingEntrypoint':'NOT_RUN','stableLink':'PASS','redirectedLink':'FAIL'}
assert {k:v['state'] for k,v in accept['cases'].items()}==states
for name,case in accept['cases'].items():
    assert case['qualification']=='NOT_EVALUATED'
    assert bool(case['failures'])==(states[name]!='PASS')
    if states[name]=='NOT_RUN':assert case['runs']==[]
    # Negative-case mutable fixture reports are retained as test data, never rebound as current PASS.
    for run in case['runs']:
        execution=run['execution']
        if execution['report']:bind(accept_root/'engine'/execution['report'])
real_path=accept_root/accept['realExecution'];real=read(real_path);bind(real_path)
assert real['state']=='PASS' and real['inputCoverage']=='EXPLICIT_ONLY' and real['qualification']=='NOT_EVALUATED'
assert len(real['runs'])==1
execution=real['runs'][0]['execution'];binding=real['runs'][0]['finalBinding']
assert execution['state']=='EXECUTED' and execution['exitCode']==0 and execution['failures']==[]
assert binding['state']=='MATCHED' and binding['qualification']=='NOT_EVALUATED' and binding['mismatches']==[]
bind(execution['executable'],execution['executableHash'])
for p,h in binding['inputs'].items():bind(p,h)
canonical=json.dumps(sorted(binding['inputs'].items()),separators=(',',':'))
assert hashlib.sha256(canonical.encode()).hexdigest()==binding['inputRevision']
report_path=ROOT/execution['report'];bind(report_path,binding['reportHash']);report=read(report_path)
assert report['status']=='PASS' and report['executionId']==execution['id'] and report['qualification']=='NOT_RUN'
assert report['malformedCases']==11 and len(report['operations'])==46
for field in ['persistenceTypeChecks','mixedTypeAndMcpChecks','animationSelectionAndMcpChecks']:assert report[field]=='PASS'
for p,h in report['hashes'].items():bind(p,h)
policy_root=ROOT/(selection['policyRoot'] if selection else 'artifacts/development-policy-T6jGiQ')
policy_files=list((policy_root/'studio-user/development-policies').glob('*.json'));assert len(policy_files)==1
stored=read(policy_files[0]);bind(policy_files[0])
assert stored['revision']==99 and stored['mode']=='manual' and [e['mode'] for e in stored['events']]==['project-auto','manual']
assert stored['projectRoot']==str(policy_root/'first').lower()
for p in ['scripts/check-development-policy-store.ts','studio/settings/development-policy-service.ts','studio/workspace/goal-change-authorization.ts']:bind(p)
if selection:
    executions=read(selection['executions']);bind(selection['executions'])
    assert executions['status']=='EXECUTED_REQUIRES_RAW_REVIEW' and executions['changedInputs']==[]
    assert [c['command'] for c in executions['checks']]==[
        ['node','scripts/check-r10-capability-acceptance-execution.ts'],
        ['node','scripts/check-development-policy-store.ts']]
    assert all(c['exitCode']==0 for c in executions['checks'])
    for p,h in executions['hashes'].items():bind(p,h)
    policy_output=executions['checks'][1]['stdout'];bind(policy_output)
    policy_receipt=json.loads(Path(policy_output).read_text(encoding='utf8'))
    assert Path(policy_receipt['root']).resolve()==policy_root.resolve() and policy_receipt['passed'] is True
    acceptance_output=executions['checks'][0]['stdout'];bind(acceptance_output)
    assert str(accept_root.resolve()) in Path(acceptance_output).read_text(encoding='utf8')
controls=[]
for name,mutate in [
    ('promoted-description',lambda r:r['calls'][0]['value'].update(qualification='PASS')),
    ('stale-version-cache',lambda r:r['calls'][2]['value'].update(state='selection-checked')),
    ('unrecovered-description',lambda r:r['calls'][3]['value'].update(sdkVersion=None)),
    ('component-missing',lambda r:r['calls'][1].update(value=[])),
    ('mtime-not-restored',lambda r:r['mutation'].update(changedMtimeMs=0)),
    ('fabricated-bound-evidence',lambda r:r['calls'][0]['value']['evidence'].update(status='BOUND')),
]:
    row=copy.deepcopy(rows[0]);mutate(row)
    try:validate(row)
    except AssertionError:controls.append(name)
    else:raise AssertionError('Accepted corrupt evidence: '+name)
bind(__file__)
out=Path(tempfile.mkdtemp(prefix='record-',dir=ROOT/'artifacts/engine-functional/r17-discovery-revision'))
record=dict(identity='r17-discovery-revision-record/1',status='SCOPED_DISCOVERY_AND_EXECUTION_REVISION_VERIFIED',
    discoveryGate=str(gate_path),discoveryCases=9,completeDescriptorResults=36,completeWireReplies=24,
    originalAcceptanceActor=str(accept_root/'result.json'),originalExecutionControlStates=states,
    realSdkExecution=dict(report=str(report_path),executionId=execution['id'],inputRevision=binding['inputRevision'],explicitInputs=len(binding['inputs']),operations=46,malformedCases=11),
    originalPolicyStore=dict(root=str(policy_root),command='node scripts/check-development-policy-store.ts',exitCode=0,observedToolChunk='d8d44a',
        sourceBinding='Post-execution hashes; no pre/post source-stability claim for this standalone original actor. Original assertions and durable malformed authority state inspected.'),
    corruptionControls=controls,bindings=hashes,qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48',
    scope='Current source/5 three presets and human/source MCP/private ordinary packaged MCP discovery; content change at same bytes/mtime rejected, exact restoration and parity. Host-selected actual SDK recipe report binds explicit source/executable revision. Synthetic report controls are not game capability qualification.',
    limitations=['SDK description intentionally remains NOT_BOUND and does not claim execution or performance acceptance.',
        'The real recipe has nine explicit inputs, not a claimed transitive installation attestation. Its twelve report hashes and this discovery actor closure are separately verified.',
        'No GUI permission flow, runtime/GPU/audio execution, observer overhead or full original-case/formal-round admission.'])
if selection:
    record['currentRunSelection']=selection
    record['originalPolicyStore'].pop('observedToolChunk')
    record['originalPolicyStore']['sourceBinding']='Selected policy/authority inputs match before/after execution; actual original durable authority assertions retained.'
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),bindings=len(hashes),controls=len(controls),status=record['status'])))
