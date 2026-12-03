"""Reconcile report projections separately from native SDK admission."""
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
    'baseline':'artifacts/engine-functional/R17/P88-02-trace-return/run-ls1izs/result.json',
    'projection':'artifacts/engine-functional/R17/P88-02-trace-return/run-Ubn3V1/result.json',
    'archive':'artifacts/engine-functional/R17/P88-02-trace-archive-pages/run-m40Qql/result.json',
    'testMcp':'artifacts/engine-functional/R17/P88-02-test-report-mcp/run-Xh9337/result.json',
    'nativeMcp':'artifacts/engine-functional/R17/P88-02-native-trace-mcp/run-CbBJeT/result.json',
    'verification':'artifacts/engine-functional/r17-trace-return-verification/run-ij69d6fs/result.json',
    'nativeVerification':'artifacts/engine-functional/r17-trace-return-verification/native-6xj1o152/result.json',
}
reports={key:read(path) for key,path in paths.items()}
contract_path='docs/design/R17-TRACE-RETURN-CONTRACT-v2.json';contract=read(contract_path)
assert contract['runtimeTraceBytes']==1048576 and contract['testResultBytes']==2097152
for key,report in reports.items():
    for path,digest in report['hashes'].items():
        if key=='baseline':path=Path(paths[key]).parent/report['sourceSnapshots'][path]
        assert sha(path)==digest,str(path)
    for path,digest in report.get('artifactHashes',{}).items():assert sha(path)==digest,path


def audit(data):
    for key,count in [('projection',10),('archive',2),('testMcp',3),('nativeMcp',1)]:
        report=data[key]
        assert report['status']=='PASS' and not report['failures']
        assert not report['skips'] and not report['changedInputs']
        assert len(report['cases'])==count and len({c['id'] for c in report['cases']})==count
        assert all(c['status']=='PASS' for c in report['cases'])
    before=data['baseline'];assert before['status']=='FAIL' and not before['changedInputs'] and not before['skips']
    assert [c['id'] for c in before['cases']]==contract['cases']
    assert [c['id'] for c in data['projection']['cases']]==contract['cases']
    assert [c['id'] for c in before['failures']]==['trace-all-plus-one','trace-auto-summary','trace-paged-reconstruction','trace-large-item','trace-summary-identity','test-summary-identity']
    cases=data['projection']['cases']
    assert cases[0]['details']['components']==160 and cases[0]['details']['smallComponents']==1
    assert cases[0]['details']['unchangedSession'] and cases[0]['details']['tick']==1
    assert cases[1]['details']['bytes']==1048576
    assert cases[2]['details']['code']=='RUNTIME_TRACE_RESPONSE_LIMIT'
    assert cases[3]['details']['view']=='summary' and cases[3]['details']['bytes']<=1048576
    assert cases[4]['details']['rows']==24 and cases[4]['details']['pages']==3
    assert cases[5]['details']['code']=='RUNTIME_TRACE_ITEM_LIMIT'
    assert cases[6]['details']['code']=='RUNTIME_TRACE_RESPONSE_LIMIT'
    assert cases[7]['details']['code']=='TEST_RESULT_RESPONSE_LIMIT'
    assert cases[8]['details']['bytes']==2097152
    assert cases[9]['details']['code']=='RUNTIME_TRACE_CHANGED'
    assert data['archive']['cases'][0]['details']['rows']==24
    assert all(c['details']['storageUnchanged'] for c in data['archive']['cases'])
    assert all(c['details']['durableReportUnchanged'] for c in data['testMcp']['cases'])
    native=data['nativeMcp']['cases'][0]['details']
    assert native['sessionUnchanged'] and native['tick']==1 and native['reads']==2
    assert native['traceBytes']<=1048576 and native['hostPid']>0
    for key in ['verification','nativeVerification']:assert all(c['exitCode']==0 for c in data[key]['checks'])


audit(reports)
controls=[]
for label,mutate in [
    ('missing-case',lambda d:d['projection']['cases'].pop()),
    ('hidden-skip',lambda d:d['projection']['skips'].append('hidden')),
    ('changed-input',lambda d:d['projection']['changedInputs'].append('drift')),
    ('wrong-runtime-boundary',lambda d:d['projection']['cases'][1]['details'].update(bytes=2097152)),
    ('lost-page',lambda d:d['projection']['cases'][4]['details'].update(rows=23)),
    ('test-budget-silently-reduced',lambda d:d['projection']['cases'][8]['details'].update(bytes=1048576)),
    ('native-read-advanced',lambda d:d['nativeMcp']['cases'][0]['details'].update(tick=2)),
    ('durable-evidence-mutated',lambda d:d['testMcp']['cases'][0]['details'].update(durableReportUnchanged=False)),
]:
    changed=copy.deepcopy(reports);mutate(changed)
    try:audit(changed)
    except AssertionError:controls.append({'id':label,'status':'REJECTED'})
    else:raise AssertionError(label)
actor='scripts/engine/check-r17-trace-return.ts'
assert reports['baseline']['hashes'][actor]==reports['projection']['hashes'][actor]==sha(actor)
for key in ['baseline','projection']:
    p=next(p for p in reports[key]['artifactHashes'] if p.endswith('observations.json'))
    native=read(p)['observations'][0]
    assert native['code']=='SDK_OBSERVATION_LIMIT' and native['status']=='REJECTED'
regressions=['artifacts/runtime-report-view-NW2z6N/result.json','artifacts/test-report-view-9wKdox/result.json']
for p in regressions:assert read(p)['passed'] is True
assert read(regressions[0])['unchanged'] is True
assert len(read(regressions[1])['checks'])==6
base=Path('artifacts/engine-functional/r17-trace-return-record');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='record-',dir=base)).resolve()
record={
    'identity':'r17-trace-return-record/2','status':'SCOPED_TRACE_AND_TEST_REPORT_PROJECTIONS_BOUNDED',
    'contract':{'path':contract_path,'sha256':sha(contract_path)},
    'evidence':{k:{'path':p,'sha256':sha(p)} for k,p in paths.items()},
    'originalRegressions':[{'path':p,'sha256':sha(p)} for p in regressions],
    'baseline':{'passed':4,'failed':6,'nativeObservationAlreadyRejectedBySdk':True,'actorByteIdentical':True},
    'current':{'projectionAndNativeGuard':10,'compressedArchive':2,'testMcp':3,'nativeMcp':1,'skips':0},
    'negativeAuditControls':controls,
    'sourceHashes':{p:sha(p) for p in ['studio/workspace/runtime-report-view.ts','studio/workspace/runtime-test-report-view.ts','studio/contracts/json-return-budget.ts','scripts/check-runtime-report-view.ts','scripts/check-runtime-test-report-view.ts',__file__]},
    'scope':'Only the two report projection modules changed. Native observation limits and runtime control source remain unchanged; current byte-bound native host rejection and subsequent small reads are verified.',
    'limitations':contract['limitations']+[
        'Oversized summary identity fixtures are stored DTO admission tests, not actual tests with invalid source paths or current Rust qualification.',
        'Initial per-value and aggregate SDK failure attempts remain preserved and are not missing native trace enforcement evidence.',
        'Prior complete performance matrices remain tied to their original source epochs; no latency, RSS or full round promotion.',
    ],
    'formalAdmission':False,'qualification':'NOT_RUN','formalProgress':{'accepted':33,'total':48,'R16':'3/6','R17':'0/6'},
}
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
status_path=Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json');status=read(status_path);assert status['formalProgress']==record['formalProgress']
status['currentTraceAndTestReportProjection']={'path':str(path),'sha256':sha(path)}
status['next'][1]='Continue remaining exception-detail and test.run summary admission with actual failure baselines; native replay already has a report cap, so verify its actual scope before changing it. Trace/test result projections now have scoped 1 MiB/2 MiB bounds; complete envelopes, source construction RSS and installed-host qualification remain outstanding.'
status['limitations'].append('runtimeReportView enforces 1 MiB including identity; testReportView preserves 2 MiB and now checks summary/page identity fields. Existing SDK_OBSERVATION_LIMIT is verified unchanged, not newly implemented. Raw native control DTO and full transport envelopes are not certified by projection checks. See currentTraceAndTestReportProjection.')
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(path)
