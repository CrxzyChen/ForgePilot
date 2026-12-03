import copy
import hashlib
import json
from pathlib import Path
import tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads((ROOT/Path(p)).read_text(encoding='utf-8-sig'))
bindings={}
def bind(path,expected=None):
    p=(ROOT/Path(path)).resolve()
    with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
    assert expected is None or h==expected,str(p)
    assert str(p) not in bindings or bindings[str(p)]==h
    bindings[str(p)]=h;return h
def many(items):
    with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(lambda x:bind(*x),items))
base=ROOT/'artifacts/engine-functional/r17-control-continuation';out=Path(tempfile.mkdtemp(prefix='record-',dir=base))
executions_path=base/'executions.json';executions=read(executions_path);bind(executions_path)
current=executions['currentContinuation'];report=read(current['report']);bind(current['report'])
adaptation=read(current['adaptation']);bind(current['adaptation']);many(adaptation['hashes'].items())
original=(ROOT/adaptation['originalActor']).read_bytes().decode('utf-8')
transformed=original
for replacement in adaptation['replacements']:
    assert transformed.count(replacement['before'])==1
    transformed=transformed.replace(replacement['before'],replacement['after'])
assert transformed==Path(adaptation['transformedPath']).read_bytes().decode('utf-8')
bind(adaptation['originalActor'],adaptation['originalSha256']);bind(adaptation['transformedPath'],adaptation['transformedSha256'])
assert len(adaptation['replacements'])==4 and adaptation['assertionsReplaced'] is False
historical=adaptation['replacements'][0]
assert historical['before'] in historical['after'] and original.count(historical['before'])==1
assert "conflict.actual?.code, 'TEST_SUITE_EMPTY'" in historical['after']
assert "conflict.expected?.code, 'NATIVE_STUDIO_COMMAND_UNSUPPORTED'" in historical['after']
assert 'acceptedAsCurrentPass: false' in historical['after']
assertions=read(current['assertionTextCheck']);bind(current['assertionTextCheck'])
bind(assertions['actor'],assertions['actorSha256'])
assert assertions['status']=='STATIC_ASSERTION_TEXT_PRESERVATION_ONLY'
assert assertions['originalAssertionCalls']==43 and assertions['transformedAssertionCalls']==47
assert len(assertions['mapping'])==len(assertions['originalAssertions'])==43
for mapping,call in zip(assertions['mapping'],assertions['originalAssertions']):
    assert mapping['sha256']==call['sha256']==hashlib.sha256(call['text'].encode('utf-8')).hexdigest()
    assert original[call['start']:call['end']]==call['text']
# All characters before assertion source ranges are ASCII in this actor, so
# TypeScript UTF-16 offsets above are also Python string offsets.
assert [x['transformedLine'] for x in assertions['mapping']]==sorted(x['transformedLine'] for x in assertions['mapping'])

def validate_report(value):
    assert value['identity']=='r17-control-continuation/1'
    assert value['status']=='SCOPED_CONTROL_CONTINUATION_PASS_WITH_HISTORICAL_FAIL' and value['originalActorStatus']=='FAIL'
    assert value['historicalAssertion']==dict(status='FAIL',operation='test.run',actualCode='TEST_SUITE_EMPTY',expectedCode='NATIVE_STUDIO_COMMAND_UNSUPPORTED',originalAssertionExecuted=True,acceptedAsCurrentPass=False)
    assert value['qualification']=='NOT_RUN' and value['formalAdmission'] is False and value['hashesVerified'] is True
    assert len(value['pids'])==4 and all(isinstance(p,int) and p>0 for p in value['pids'])
validate_report(report);many(report['hashes'].items())
assert report['hashes'][adaptation['originalActor']]==adaptation['originalSha256']

failure=read(executions['firstContinuation']['failure']);bind(executions['firstContinuation']['failure'])
assert failure['status']=='FAIL' and failure['code']=='ENOENT'
failed_adaptation=read(failure['adaptation']);bind(failure['adaptation'])
old_adapter_path=next(p for p in failed_adaptation['hashes'] if p.replace('\\','/').endswith('/scripts/engine/check-r17-control-continuation.mjs'))
bind(failure['adapterSnapshot'],failed_adaptation['hashes'][old_adapter_path])
for p,h in failed_adaptation['hashes'].items():
    if p!=old_adapter_path:bind(p,h)
restore_profile=read('docs/testing/R17-CONTROL-CONTINUATION-RESTORE-v1.json');bind('docs/testing/R17-CONTROL-CONTINUATION-RESTORE-v1.json')
assert not (ROOT/restore_profile['missingHistoricalPath']).exists()
bind(restore_profile['currentPath'])
assert "cpSync(join(repo, 'fixtures/r10/native-project'), project.root" in original
assert original.count("'"+restore_profile['missingHistoricalPath']+"'")==1
assert transformed.count("'"+restore_profile['currentPath']+"'")==1
original_failure=read(executions['originalControlFailure']['path']);bind(executions['originalControlFailure']['path'])
assert original_failure['status']=='FAIL' and original_failure['actualCode']=='TEST_SUITE_EMPTY'

test_path=executions['currentNativeTestExecution']['report'];test=read(test_path);bind(test_path);many(test['hashes'].items())
assert test['status']=='PASS' and test['capabilityStatus']=='IMPLEMENTED_SELECTED_PROTOCOL' and test['qualification']=='NOT_RUN'
record=test['record'];assert record['liveWorldPreserved'] is True
assert record['human']['status']=='completed' and record['human']['tick']==2 and record['human']['assertions'][0]['status']=='passed'
assert record['ai']['result']['assertions']==record['human']['assertions']
assert record['ai']['result']['executionRevision']==record['human']['executionRevision']
cases={c['name']:c for c in record['cases']};assert len(cases)==17
for name in ['initial/final/compare/existence','reset-numeric-input','default-empty-2d','default-empty-3d','default-empty']:
    assert cases[name]['result']['status']=='completed'
    assert all(a['status']=='passed' for a in cases[name]['result']['assertions'])
for name in ['empty','legacy','ignored-field','out-of-range','too-many-ticks','invalid-input']:assert cases[name]['code']=='NATIVE_TEST_DEFINITION_INVALID'
assert cases['concurrent-admission']['code']=='NATIVE_TEST_BUSY'
assert cases['native-script-failure']['result']['status']=='failed'
assert any(a['status']=='unavailable' for a in cases['native-script-failure']['result']['assertions'])

controls=[]
for name,mutate in [
    ('hide-original-failure',lambda x:x.update(originalActorStatus='PASS')),
    ('accept-conflict-as-pass',lambda x:x['historicalAssertion'].update(acceptedAsCurrentPass=True)),
    ('wrong-actual-error',lambda x:x['historicalAssertion'].update(actualCode='UNKNOWN')),
    ('assertion-not-executed',lambda x:x['historicalAssertion'].update(originalAssertionExecuted=False)),
    ('false-full-qualification',lambda x:x.update(qualification='PASS')),
]:
    corrupt=copy.deepcopy(report);mutate(corrupt)
    try:validate_report(corrupt)
    except AssertionError:controls.append(name)
    else:raise AssertionError('Accepted corrupt evidence: '+name)
bind(__file__)
result=dict(identity='r17-control-continuation-record/1',status='SCOPED_CONTROL_COVERAGE_AND_CONTRACT_CONFLICT_RECONCILED',executions=str(executions_path),currentControl=current['report'],adaptation=current['adaptation'],assertionTextCheck=current['assertionTextCheck'],originalAssertionCallsPreserved=43,additionalConflictGuards=4,historicalAssertionStatus='FAIL',fixtureRestoreFailure=executions['firstContinuation']['failure'],nativeTestExecution=test_path,nativeTestScenarioRecords=17,productModified=False,bindings=bindings,corruptionControls=controls,scope='Current selected native test execution is independently verified by the unchanged original executor actor. Original Studio control assertion text is retained and the historical test.run-unavailable assertion still executes and fails. A narrowly checked catch permits subsequent original control assertions to run; only the stale fixture restore path is rebound to the exact initialization fixture. Current scope is control coverage, not an original R10 suite PASS.',limitations=['The historical original suite remains FAIL for its unavailable-test expectation; it is not silently rewritten, skipped or readmitted as passing.', 'The 43 assertion calls are a static text-preservation count, not 43 independently instrumented test results. Execution is evidenced by the scoped continuation report and fatal remaining assertions.', 'Original source MCP control actor checks real replies but does not retain full wire transcripts. No packaged MCP or GUI control journey is claimed.', 'No runtime feature change, installation/publication, performance/memory or full-round qualification.'],qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
path=out/'record.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),bindings=len(bindings),controls=len(controls))))
