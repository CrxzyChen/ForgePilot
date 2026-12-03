"""Reconcile scoped return admission; never promote a formal round/task."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


paths = {
    'baseline': 'artifacts/engine-functional/R17/P88-02-descriptor-return/run-0JDpCt/result.json',
    'functional': 'artifacts/engine-functional/R17/P88-02-descriptor-return/run-N0jT8n/result.json',
    'accounting': 'artifacts/engine-functional/R17/P88-02-descriptor-accounting/run-bNwhHL/result.json',
    'mcp': 'artifacts/engine-functional/R17/P88-02-descriptor-mcp/run-IK0JQU/result.json',
    'verification': 'artifacts/engine-functional/r17-descriptor-verification/run-ebeg1d4y/result.json',
}
reports = {key: read(path) for key, path in paths.items()}
contract_path = 'docs/design/R17-DESCRIPTOR-RETURN-CONTRACT-v1.json'
contract = read(contract_path)
assert contract['maxReturnedJsonBytes'] == 1048576
for key, report in reports.items():
    for path, digest in report['hashes'].items():
        if key == 'baseline':
            path = Path(paths[key]).parent / report['sourceSnapshots'][path]
        assert sha(path) == digest, str(path)
    for path, digest in report.get('artifactHashes', {}).items():
        assert sha(path) == digest, path


def audit(data):
    baseline, functional = data['baseline'], data['functional']
    for key, count in [('baseline',9),('functional',9),('accounting',12),('mcp',3)]:
        report=data[key]
        assert len(report['cases']) == count
        assert not report['skips'] and not report['changedInputs']
        assert len({c['id'] for c in report['cases']}) == count
        if key != 'baseline':
            assert report['status'] == 'PASS' and not report['failures']
            assert all(c['status'] == 'PASS' for c in report['cases'])
    assert baseline['status'] == 'FAIL'
    assert [c['id'] for c in baseline['cases']] == contract['cases']
    assert [c['id'] for c in functional['cases']] == contract['cases']
    assert [c['id'] for c in baseline['failures']] == [
        'component-boundary-plus-one','component-escaped-utf8-aggregate',
        'sdk-schema-boundary-plus-one','sdk-source-amplification']
    for index in [0,3]:
        assert functional['cases'][index]['details']['returnedBytes'] == 1048576
    for index in [1,2,4]:
        details=functional['cases'][index]['details']
        assert details['code'] == 'DESCRIPTOR_RETURN_BUDGET_EXCEEDED'
        assert details['details']['maxReturnedBytes'] == 1048576
    assert functional['cases'][5]['details']['entries'] == 2
    for case in functional['cases'][6:]:
        assert case['details']['detached'] and case['details']['sourceInvalidation']
    for case in data['mcp']['cases']:
        assert case['details']['actualReplies'] == 2 and case['details']['sourceWrites'] == 0
    assert all(c['exitCode'] == 0 for c in data['verification']['checks'])


audit(reports)
controls=[]
for label, mutation in [
    ('missing-case', lambda d: d['functional']['cases'].pop()),
    ('skip', lambda d: d['functional']['skips'].append('hidden')),
    ('changed-input', lambda d: d['functional']['changedInputs'].append('drift')),
    ('wrong-exact-byte-count', lambda d: d['functional']['cases'][0]['details'].update(returnedBytes=1048575)),
    ('raised-budget', lambda d: d['functional']['cases'][1]['details']['details'].update(maxReturnedBytes=2097152)),
    ('missing-sdk-entry', lambda d: d['functional']['cases'][5]['details'].update(entries=1)),
    ('missing-mcp-response', lambda d: d['mcp']['cases'][0]['details'].update(actualReplies=1)),
    ('baseline-relabelled', lambda d: d['baseline'].update(status='PASS')),
]:
    changed=copy.deepcopy(reports);mutation(changed)
    try:
        audit(changed)
    except AssertionError:
        controls.append({'id':label,'status':'REJECTED'})
    else:
        raise AssertionError(label)

actor='scripts/engine/check-r17-descriptor-return.ts'
assert reports['baseline']['hashes'][actor] == reports['functional']['hashes'][actor] == sha(actor)
baseline_observations=read(next(iter(reports['baseline']['artifactHashes'])))['observations']
assert [o['returnedBytes'] for o in baseline_observations if o['returnedBytes'] > 1048576] == [1048577,1159256,1048577,1049060,1049060]
for source, added in [
    ('studio/capabilities/game-sdk-description.ts',[
        "import { assertDescriptorReturnBudget } from './descriptor-return-admission.ts';\n",
        "  assertDescriptorReturnBudget(value, 'runtime.sdk.describe');\n"]),
    ('studio/workspace/studio-command-registry.ts',[
        "import { assertDescriptorReturnBudget } from '../capabilities/descriptor-return-admission.ts';\n",
        "        assertDescriptorReturnBudget(data, 'component.types');\n"]),
]:
    prior=Path(paths['baseline']).parent/reports['baseline']['sourceSnapshots'][source]
    current=Path(source).read_text(encoding='utf-8')
    for line in added:
        assert current.count(line) == 1
        current=current.replace(line,'',1)
    assert current == prior.read_text(encoding='utf-8'), source

base=Path('artifacts/engine-functional/r17-descriptor-record');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='record-',dir=base)).resolve()
record={
    'identity':'r17-descriptor-return-record/1',
    'status':'SCOPED_DESCRIPTOR_PAYLOAD_ADMISSION_IMPLEMENTED',
    'contract':{'path':contract_path,'sha256':sha(contract_path)},
    'evidence':{k:{'path':p,'sha256':sha(p)} for k,p in paths.items()},
    'baseline':{'passed':5,'failed':4,'actualOversizedAcceptedResponses':5,'actorByteIdentical':True},
    'current':{'functional':9,'accounting':12,'sourceStdioTransport':3,'skips':0},
    'negativeAuditControls':controls,
    'sourceDelta':'Only import + admission call in two existing producers; new incremental JSON accounting module.',
    'sourceHashes':{p:sha(p) for p in ['studio/capabilities/descriptor-return-admission.ts',actor,__file__]},
    'limitations':contract['scopeLimitations']+[
        'Historical timing matrices retain their original source epochs; no renewed performance qualification.',
        reports['verification']['fullRepositoryTypecheck'],
        'First baseline run-qcoTBj missed the SDK actor because invalid source was written before registry construction. Corrected run-0JDpCt models external source replacement after opening; both entries actually return oversized data before repair.',
    ],
    'formalAdmission':False,'qualification':'NOT_RUN',
    'formalProgress':{'accepted':33,'total':48,'R16':'3/6','R17':'0/6'},
}
target=out/'record.json';target.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
status_path=Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json');status=read(status_path)
assert status['formalProgress'] == record['formalProgress']
status['currentDescriptorReturnAdmission']={'path':str(target),'sha256':sha(target)}
status['limitations']=[s.replace('Descriptor/schema returns, build/replay/test error details, complete command/MCP envelopes and control/child RSS qualification remain unimplemented or unmeasured.','Descriptor data payloads now have scoped 1 MiB admission; arbitrary schema error details, build/replay/test error details, complete command/MCP envelopes and control/child RSS qualification remain unimplemented or unmeasured.') for s in status['limitations']]
status['next'][1]='Continue build/replay/test returned data and error admission under frozen contracts and before-change failure baselines. Descriptor data payload admission is recorded separately; full envelopes, source construction RSS and installed-host qualification remain outstanding.'
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(target)
