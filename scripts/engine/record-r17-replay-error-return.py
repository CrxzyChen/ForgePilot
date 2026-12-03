"""Reconcile bounded invalid-replay diagnostics and preserved native replay behavior."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


paths={
    'baseline':'artifacts/engine-functional/R17/P88-02-replay-error-return/run-bv64LK/result.json',
    'current':'artifacts/engine-functional/R17/P88-02-replay-error-return/run-na8jRB/result.json',
    'boundary':'artifacts/engine-functional/R17/P88-02-replay-error-boundary/run-bKdbRd/result.json',
    'regression':'artifacts/engine-functional/R17/P88-02-native-source-replay/run-wbdfaR/result.json',
    'regressionProcess':'artifacts/engine-functional/r17-replay-error-regression/run-_55ri4c7/result.json',
    'verification':'artifacts/engine-functional/r17-replay-error-verification/run-ic6qh61l/result.json',
}
reports={key:read(path) for key,path in paths.items()}
contract_path='docs/design/R17-REPLAY-ERROR-CONTRACT-v1.json';contract=read(contract_path);assert contract['maxErrorBytes']==1048576
for key,report in reports.items():
    for path,digest in report.get('hashes',{}).items():
        if key=='baseline':path=Path(paths[key]).parent/report['sourceSnapshots'][path]
        assert sha(path)==digest,str(path)
    for path,digest in report.get('artifactHashes',{}).items():assert sha(path)==digest,path
for key in ['baseline','current']:
    p=next(p for p in reports[key]['artifactHashes'] if p.endswith('observations.json'))
    reports[key]['observations']=read(p)['observations']


def audit(data):
    for key,count in [('current',4),('boundary',2),('regression',3)]:
        report=data[key];assert report['status']=='PASS' and not report['failures']
        assert not report['skips'] and not report['changedInputs']
        assert len(report['cases'])==count and len({c['id'] for c in report['cases']})==count
        assert all(c['status']=='PASS' for c in report['cases'])
    baseline=data['baseline'];assert baseline['status']=='FAIL' and not baseline['skips'] and not baseline['changedInputs']
    assert [c['id'] for c in baseline['cases']]==contract['cases']
    assert [c['id'] for c in data['current']['cases']]==contract['cases']
    assert [c['id'] for c in baseline['failures']]==['many-schema-errors','one-large-schema-parameter']
    for key in ['baseline','current']:
        assert len(data[key]['observations'])==2
        for index,observation in enumerate(data[key]['observations']):
            rows=observation['rows'];assert [r['entry'] for r in rows]==['parser','registry','mcp']
            for row in rows:
                assert row['code']=='NATIVE_REPLAY_DEFINITION_INVALID'
                if key=='baseline':assert row['bytes']==[3075937,1049035][index]
                else:assert row['bytes']==248 and row['detailsStatus']=='OMITTED_OVER_BUDGET'
    parity=data['current']['cases'][2]['details']
    assert parity['exactSchemaParity'] and parity['detachedErrors'] and parity['detachedValidDefinition']
    recovery=data['current']['cases'][3]['details']
    assert recovery['nativeRuns']==2 and recovery['comparedHashes']==4 and recovery['noFalsePassWithoutOracle']
    for c in data['boundary']['cases']:
        assert c['details']['entries']==4 and c['details']['exactBytes']==1048576 and c['details']['oneByteOver']==1048577
    cases=data['regression']['cases']
    assert cases[0]['details']['presets']==3 and cases[0]['details']['matchedHashes']==144 and cases[0]['details']['orderedTicks']==216
    assert cases[1]['details']['failedSessionsRetired']==3 and cases[1]['details']['realMismatchingTicks']==72
    assert cases[2]['details']['cancellations']==3 and cases[2]['details']['sourceConflicts']==3 and cases[2]['details']['externalEditsPreserved']
    assert data['regressionProcess']['exitCode']==0 and data['regressionProcess']['actorUnchanged']
    assert all(c['exitCode']==0 for c in data['verification']['checks'])


audit(reports)
controls=[]
for label,mutate in [
    ('missing-case',lambda d:d['current']['cases'].pop()),
    ('hidden-skip',lambda d:d['current']['skips'].append('hidden')),
    ('changed-source',lambda d:d['current']['changedInputs'].append('drift')),
    ('missing-mcp-entry',lambda d:d['current']['observations'][0]['rows'].pop()),
    ('silent-omission',lambda d:d['current']['observations'][0]['rows'][0].update(detailsStatus='COMPLETE')),
    ('wrong-error-code',lambda d:d['current']['observations'][0]['rows'][0].update(code='SUCCESS')),
    ('lowered-boundary',lambda d:d['boundary']['cases'][0]['details'].update(exactBytes=1048575)),
    ('lost-hash-comparison',lambda d:d['regression']['cases'][0]['details'].update(matchedHashes=0)),
]:
    changed=copy.deepcopy(reports);mutate(changed)
    try:audit(changed)
    except AssertionError:controls.append({'id':label,'status':'REJECTED'})
    else:raise AssertionError(label)
actor='scripts/engine/check-r17-replay-error-return.ts'
assert reports['baseline']['hashes'][actor]==reports['current']['hashes'][actor]==sha(actor)
before=reports['baseline']['hashes'];after=reports['current']['hashes']
assert sorted(p for p in before.keys()&after.keys() if before[p]!=after[p])==['studio/workspace/native-replay-admission.ts']
regression_actor='scripts/engine/check-r17-native-source-replay.ts'
assert reports['regressionProcess']['actorSha256']==sha(regression_actor)
base=Path('artifacts/engine-functional/r17-replay-error-record');base.mkdir(parents=True,exist_ok=True);out=Path(tempfile.mkdtemp(prefix='record-',dir=base)).resolve()
record={
    'identity':'r17-replay-error-record/1','status':'SCOPED_REPLAY_DEFINITION_ERROR_RETURN_BOUNDED',
    'contract':{'path':contract_path,'sha256':sha(contract_path)},
    'evidence':{k:{'path':p,'sha256':sha(p)} for k,p in paths.items()},
    'baseline':{'passed':2,'failed':2,'entriesPerFailure':3,'returnedBytes':[3075937,1049035],'bindings':len(before)},
    'current':{'functional':4,'exactBoundary':2,'originalReplayRegression':3,'fallbackBytes':248,'skips':0},
    'nativeRegression':{'presets':3,'orderedParityTicks':216,'matchedHashes':144,'mismatchingTicksRetained':72,'failedSessionsRetired':3,'cancellations':3,'sourceConflicts':3},
    'negativeAuditControls':controls,
    'sourceHashes':{p:sha(p) for p in ['studio/workspace/native-replay-admission.ts','studio/contracts/json-return-budget.ts',actor,regression_actor,__file__]},
    'limitations':contract['limits']+[
        'Initial baseline run-6KjGg4 omitted newly created recipe paths from its input bindings and remains incomplete identity evidence. Corrected run-bv64LK froze those exact files and loaded installed CommonJS dependency bytes before product edits.',
        'The original replay actor ran unchanged with an explicitly bound host font in its own child environment. No system settings or installed client were modified.',
        'Prior timing matrices retain their original source epochs; no latency or memory qualification inferred.',
    ],
    'formalAdmission':False,'qualification':'NOT_RUN','formalProgress':{'accepted':33,'total':48,'R16':'3/6','R17':'0/6'},
}
target=out/'record.json';target.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
status_path=Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json');status=read(status_path);assert status['formalProgress']==record['formalProgress']
status['currentReplayDefinitionErrorAdmission']={'path':str(target),'sha256':sha(target)}
status['next'][1]='Continue test.run summary and remaining compiler/test/build exception-detail admission from actual failure baselines. Replay definition errors now preserve exact bounded details or explicitly mark omission without changing invalid-definition status. Complete envelopes, raw source construction RSS and installed-host qualification remain outstanding.'
status['limitations'].append('Replay definition errors are admitted at 1 MiB including ok/code/message/details before aggregate cloning. Oversize returns the same invalid-definition code with explicit OMITTED_OVER_BUDGET; AJV still materializes raw schema errors. Other exception families remain unqualified. See currentReplayDefinitionErrorAdmission.')
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(target)
