"""Audit actual build/read capacity evidence without formal admission."""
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
    'baseline': 'artifacts/engine-functional/R17/P88-02-build-return/run-ykKJhB/result.json',
    'build': 'artifacts/engine-functional/R17/P88-02-build-return/run-Q9zVvR/result.json',
    'mcp': 'artifacts/engine-functional/R17/P88-02-build-report-mcp/run-cPcANj/result.json',
    'finalHash': 'artifacts/engine-functional/R17/P88-02-build-final-hash/run-gw3Gkj/result.json',
    'descriptor': 'artifacts/engine-functional/R17/P88-02-descriptor-return/run-S4YbKG/result.json',
    'accounting': 'artifacts/engine-functional/R17/P88-02-descriptor-accounting/run-J8Kily/result.json',
    'descriptorMcp': 'artifacts/engine-functional/R17/P88-02-descriptor-mcp/run-oB4kjS/result.json',
    'guard': 'artifacts/r10-architecture/P68-01/run-RO0UbE/result.json',
    'contracts': 'artifacts/r10-architecture/P65-02/run-w6KbXM/result.json',
    'verification': 'artifacts/engine-functional/r17-build-return-verification/run-oc_dh9uh/result.json',
    'boundaryVerification': 'artifacts/engine-functional/r17-build-return-verification/boundary-66ygj7bm/result.json',
}
reports={key:read(path) for key,path in paths.items()}
contract_path='docs/design/R17-BUILD-RETURN-CONTRACT-v1.json'
contract=read(contract_path)
assert contract['maxReturnedJsonBytes']==262144
for key,report in reports.items():
    for path,digest in report['hashes'].items():
        if key=='baseline':
            path=Path(paths[key]).parent/report['sourceSnapshots'][path]
        assert sha(path)==digest,str(path)
    for path,digest in report.get('artifactHashes',{}).items():
        assert sha(path)==digest,path


def observations(report):
    path=next(p for p in report['artifactHashes'] if p.endswith('observations.json'))
    return read(path)['observations']


old=observations(reports['baseline']);current=observations(reports['build'])
assert old[-1]['bytes']==303249 and old[-1]['fileCount']==1611
assert old[-1]['zipExists'] and not old[-1]['priorReportUnchanged']
assert len(reports['baseline']['changedInputs'])==1
assert reports['baseline']['changedInputs'][0][0].endswith('large\\.aigame\\local\\builds\\development.json')
assert current[-1]['code']=='BUILD_REPORT_BUDGET_EXCEEDED'
assert current[-1]['priorReportUnchanged'] and not current[-1]['archiveFiles']
assert current[-1]['details']['maxReturnedBytes']==262144


def audit(data):
    for key,count in [('build',8),('mcp',3),('finalHash',2),('descriptor',9),('accounting',12),('descriptorMcp',3),('guard',4)]:
        report=data[key]
        assert report['status']=='PASS' and not report['failures']
        assert not report['skips'] and not report['changedInputs']
        assert len(report['cases'])==count and len({c['id'] for c in report['cases']})==count
        assert all(c['status']=='PASS' for c in report['cases'])
    assert [c['id'] for c in data['build']['cases']]==contract['cases']
    assert [c['id'] for c in data['baseline']['cases']]==contract['cases']
    assert [c['id'] for c in data['baseline']['failures']]==['read-boundary-plus-one','read-escaped-utf8','build-development-inventory-over-budget']
    assert data['baseline']['status']=='FAIL'
    for i in range(3):
        details=data['build']['cases'][i]['details'];assert details['entries']==2
        assert details['rejected']==(i!=0)
    assert data['build']['cases'][0]['details']['compactBytes']==262144
    assert data['build']['cases'][1]['details']['compactBytes']==262145
    for c in data['build']['cases'][4:7]:
        assert c['details']['zipHashVerified'] and c['details']['sourceWrites']==0
    last=data['build']['cases'][-1]['details']
    assert last['rejected'] and last['priorReportUnchanged'] and last['archivesPublished']==0
    assert last['diagnosticFiles']==1600
    exact,over=[c['details'] for c in data['finalHash']['cases']]
    assert exact['finalBytes']==262144 and exact['realZipHashVerified'] and exact['archivePublished']
    assert over['finalBytes']==262145 and over['nullHashWouldFit'] and not over['archivePublished']
    for key in ['verification','boundaryVerification']:
        assert all(c['exitCode']==0 for c in data[key]['checks'])
    assert data['contracts']['status']=='FAIL'
    assert [c['id'] for c in data['contracts']['failures']]==['P65-02-C1','P65-02-C3']


audit(reports)
controls=[]
for label,mutation in [
    ('missing-case',lambda d:d['build']['cases'].pop()),
    ('hidden-skip',lambda d:d['build']['skips'].append('hidden')),
    ('changed-source',lambda d:d['build']['changedInputs'].append('drift')),
    ('wrong-boundary',lambda d:d['build']['cases'][0]['details'].update(compactBytes=262143)),
    ('archive-on-rejection',lambda d:d['build']['cases'][-1]['details'].update(archivesPublished=1)),
    ('overwritten-prior-report',lambda d:d['build']['cases'][-1]['details'].update(priorReportUnchanged=False)),
    ('missing-final-hash-budget',lambda d:d['finalHash']['cases'][1]['details'].update(archivePublished=True)),
    ('fake-zip-hash',lambda d:d['finalHash']['cases'][0]['details'].update(realZipHashVerified=False)),
    ('contracts-failure-relabelled',lambda d:d['contracts'].update(status='PASS')),
]:
    changed=copy.deepcopy(reports);mutation(changed)
    try:audit(changed)
    except AssertionError:controls.append({'id':label,'status':'REJECTED'})
    else:raise AssertionError(label)

actor='scripts/engine/check-r17-build-return.ts'
assert reports['baseline']['hashes'][actor]==reports['build']['hashes'][actor]==sha(actor)
# The extraction must preserve the prior descriptor actors, including assertions.
prior=read('artifacts/engine-functional/r17-descriptor-record/record-9r70dsl7/record.json')
for key,prior_key in [('descriptor','functional'),('accounting','accounting'),('descriptorMcp','mcp')]:
    previous=read(prior['evidence'][prior_key]['path'])
    script={'descriptor':'check-r17-descriptor-return.ts','accounting':'check-r17-descriptor-accounting.ts','descriptorMcp':'check-r17-descriptor-mcp.ts'}[key]
    path='scripts/engine/'+script
    def source_hash(report, source_path):
        matches={digest for name,digest in report['hashes'].items() if Path(name).resolve()==Path(source_path).resolve()}
        assert len(matches)==1
        return matches.pop()
    assert source_hash(previous,path)==source_hash(reports[key],path)==sha(path)

base=Path('artifacts/engine-functional/r17-build-return-record');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='record-',dir=base)).resolve()
record={
    'identity':'r17-build-return-record/1','status':'SCOPED_BUILD_REPORT_ADMISSION_IMPLEMENTED',
    'contract':{'path':contract_path,'sha256':sha(contract_path)},
    'evidence':{k:{'path':p,'sha256':sha(p)} for k,p in paths.items()},
    'baseline':{'passed':5,'failed':3,'realOverBudgetBuildBytes':303249,'realFiles':1611,'priorLocalReportWasOverwritten':True,'changedInputsExplanation':'Exactly the owned prior derived report, overwritten by the unbounded baseline build. Frozen source snapshots remain intact.'},
    'current':{'buildAndRead':8,'mcpRead':3,'finalHashBoundary':2,'descriptorRegression':24,'sourceAndCargoGuard':4,'skips':0},
    'unchangedActors':True,'negativeAuditControls':controls,
    'limitations':contract['limitations']+[
        'Historical architecture contracts gate remains 1 PASS / 2 FAIL: AbortSignal missing from its ES-only type environment and stale SDK-description schema evolution hash. No waived checks or historical baseline rewriting.',
        'Final-hash boundary uses synthetic host engineVersion padding with real compile/copy/hash/archive operations, not installed version metadata or a portable Player execution claim.',
        'Historical timing matrices retain their exact prior source epochs; no current performance qualification inferred.',
    ],
    'sourceHashes':{p:sha(p) for p in ['studio/contracts/json-return-budget.ts','studio/capabilities/descriptor-return-admission.ts','studio/workspace/studio-game-build-service.ts',__file__]},
    'formalAdmission':False,'qualification':'NOT_RUN','formalProgress':{'accepted':33,'total':48,'R16':'3/6','R17':'0/6'},
}
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
status_path=Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json');status=read(status_path);assert status['formalProgress']==record['formalProgress']
pointer={'path':str(path),'sha256':sha(path)}
status['currentBuildReportReturnAdmission']=pointer
status['currentDescriptorReturnSharedAccounting']=pointer
status['next'][1]='Continue replay/test returned data and exception-detail admission under frozen contracts and real failure baselines. Descriptor data and build report payloads now have scoped admission; full envelopes, source construction RSS and installed-host qualification remain outstanding.'
status['limitations'].append('Build report data now has scoped 256 KiB admission, including exact final ZIP hash width before archive/receipt publication. Historical report files are read before compact JSON admission; no file-read RSS bound, exception-detail bound or complete MCP envelope qualification is implied. See currentBuildReportReturnAdmission; descriptor extraction regressions remain byte-identical actors.')
status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(path)
