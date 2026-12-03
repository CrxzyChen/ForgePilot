"""Source-bound N11-04 acceptance; existing failures remain explicit failures."""
import argparse,json,re
from pathlib import Path
from sources import ROOT,native_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--rust-report',required=True);p.add_argument('--layers',required=True);p.add_argument('--guard',required=True);p.add_argument('--composition',required=True);a=p.parse_args()
assert re.fullmatch('[a-z0-9-]+',a.attempt)
out=ROOT/('artifacts/engine-product/N11/resources-acceptance-'+a.attempt);out.mkdir(exist_ok=False)
paths={
 'sourceAudit':'artifacts/engine-product/N11/resources-source-audit-04/result.json',
 'testAudit':'artifacts/engine-product/N11/resources-test-audit-02/result.json',
 'tests':'artifacts/engine-product/N11/tests-resources-04/result.json',
 'deviceBefore':'artifacts/engine-product/N11/resources-device-before-01/result.json',
 'deviceAfter':'artifacts/engine-product/N11/resources-device-after-02/result.json',
 'devicePixels':'artifacts/engine-product/N11/resources-device-pixels-01.json',
 'dependencies':'artifacts/engine-product/N11/resources-dependencies-01.json',
 'ordinary':'artifacts/engine-product/N11/ordinary/resources-analysis-01.json',
 'ordinaryBuild':'artifacts/engine-product/N11/build-ordinary-resources-02/binding.json',
 'testBuild':'artifacts/engine-product/N11/build-resource-tests-02/binding.json',
 'rust':a.rust_report,'layers':a.layers,'guard':a.guard,'composition':a.composition,
 'rustBefore':'artifacts/r10-architecture/rust-regression/run-58Eksj/result.json',
}
data={k:json.loads((ROOT/v).read_bytes()) for k,v in paths.items()}
current=native_sources()
for name in ['ordinaryBuild','testBuild']:assert data[name]['sources']==current,name
for name in ['sourceAudit','tests']:
    assert json.loads((ROOT/paths[name]).with_name('sources.json').read_bytes())==current,name
assert data['sourceAudit']['status']=='PASS' and data['sourceAudit']['originalAssertions']==14370
assert data['dependencies']['status']=='PASS' and data['dependencies']['existingExternalVersionsAndDependenciesUnchanged']
assert data['devicePixels']['status']=='PASS' and len(data['devicePixels']['pairs'])==13 and all(r['equal'] for r in data['devicePixels']['pairs'])
assert data['testAudit']['status']=='PASS' and data['testAudit']['originalCases']==1078
assert data['tests']['sourcesUnchanged'] and not data['tests']['mismatches']
assert data['layers']['status']=='PASS' and all(c['status']=='PASS' for c in data['layers']['cases'])
assert len(data['layers']['cases'][1]['details'])==30
before=data['deviceBefore']['runs'];after=data['deviceAfter']['runs']
assert len(before)==7 and len(after)==8 and data['deviceAfter']['sourcesUnchanged']
assert [r['status'] for r in before]==['PASS','PASS','FAIL','FAIL','PASS','PASS','PASS']
assert [r['status'] for r in after]==[r['status'] for r in before]+['PASS']
assert all(r['fixtureRestored'] for r in after)
def signature(path):
    text=path.read_text(encoding='utf8')
    text=re.sub(r"panicked at [^\n]+",'panicked at <mapped source>',text)
    start=text.index('panicked at <mapped source>');end=text.index('note: run with',start)
    return text[start:end].strip()
for index in [2,3]:
    left=ROOT/f'artifacts/engine-product/N11/resources-device-before-01/case-{index}/run.log'
    right=ROOT/f'artifacts/engine-product/N11/resources-device-after-02/case-{index}/run.log'
    assert signature(left)==signature(right),index
def failed(r):return sorted(c['name'] for run in r['runs'] for c in run['cases'] if c['status']=='FAILED')
assert data['rust']['status']=='FAIL' and not data['rust']['changedInputs']
assert failed(data['rust'])==failed(data['rustBefore'])
assert all(not run.get('error') for run in data['rust']['runs'])
assert len(data['rust']['runs'][-1]['cases'])==10 and all(c['status']=='ok' for c in data['rust']['runs'][-1]['cases'])
assert data['guard']['status']=='FAIL' and data['composition']['status']=='FAIL'
assert not data['guard']['changedInputs'] and not data['composition']['changedInputs']
assert [c['status'] for c in data['guard']['cases']]==['FAIL','PASS','PASS','PASS']
assert 'process-profile.ts' in data['guard']['cases'][0]['error']
assert [c['status'] for c in data['composition']['cases']]==['FAIL']*4
assert '+   streaming:' in data['composition']['cases'][0]['error']
assert all('verifiedRustRegression' in data['composition']['cases'][i]['error'] for i in [1,2])
assert 'process-profile' in data['composition']['cases'][3]['error']
# Ordinary analyzer preserves the original 51 assertions; inspect the actual rows below.
ordinary=data['ordinary']
assert ordinary['status']=='PASS' and not ordinary['failures'] and len(ordinary['rows'])==2
assert {r['method'] for r in ordinary['rows']}=={'player','studio'}
for row in ordinary['rows']:
    assert row['status']=='PASS' and len(row['checks'])==51 and all(row['checks'].values())
    assert row['residentBeforeBytes']>0 and row['residentAfterBytes']==0
    assert row['executable']==data['ordinaryBuild']['sha256']
device_root=(ROOT/paths['deviceAfter']).parent
assert json.loads((device_root/'sources.json').read_bytes())==current
gpu=json.loads((device_root/'case-1/device-recovery/result.json').read_bytes())
assert gpu['correctness']=='PASS' and [g['generation'] for g in gpu['generations']]==[1,2,3,4]
assert all(g['reads']==g['decodes']==g['uploads']==1 for g in gpu['generations'])
cpu=json.loads((device_root/'case-7/device/resources-cpu-owner-recovery.json').read_bytes())
assert cpu['status']=='PASS' and cpu['sameParsedLease'] and cpu['sameDecodedLease']
assert cpu['recoveryAdditionalParses']==cpu['recoveryAdditionalDecodes']==cpu['explicitReleaseBytes']==0
assert cpu['gpuReuploads']==4 and cpu['changedBytesNewLease'] and cpu['wrongHashRejected']
write_new(out/'inputs.json',{k:{'path':v,'sha256':sha(ROOT/v)} for k,v in paths.items()})
write_new(out/'preconditions.json',{'status':'PASS','sourceBound':True,'originalAssertions':14370,'originalTests':1078,'newTests':2,'pairedDeviceStatuses':[r['status'] for r in after],'sameOriginalDeviceFailures':True,'sameFullRustFailures':failed(data['rust']),'ordinary':ordinary})
prior=json.loads((ROOT/'artifacts/engine-product/N11/ordinary/simulation-analysis-01.json').read_bytes())
comparison=[]
for row in ordinary['rows']:
    old=next(r for r in prior['rows'] if r['method']==row['method'])
    comparison.append({'method':row['method'],'beforeActiveIntervalMs':old['activeIntervalMs'],'afterActiveIntervalMs':row['activeIntervalMs'],
      'beforeInputMs':old['matchedReplayAcceptedToAppliedMs'],'afterInputMs':row['matchedReplayAcceptedToAppliedMs'],
      'beforeLoad':old['load'],'afterLoad':row['load'],'beforeReleaseBytes':[old['residentBeforeBytes'],old['residentAfterBytes']],
      'afterReleaseBytes':[row['residentBeforeBytes'],row['residentAfterBytes']]})
report={'version':'n11-resources-acceptance/1','status':'PASS_MIGRATION_SLICE_WITH_EXISTING_FAILURES',
 'criteria':[{'id':'N11-04-A1','status':'PASS','evidence':['testAudit','deviceBefore','deviceAfter','ordinary'],'scope':'Original warm/cache hash/capacity/last-lease assertions; actual GPU rebuild retains parsed/decoded Arc identities; explicit release and ordinary lifecycle.'},
 {'id':'N11-04-A2','status':'PASS','evidence':['testAudit','tests','deviceAfter','ordinary'],'scope':'All original bounded queue/cancel/path/error cases; added cancelled in-flight lane accounting; original 4-generation device/capture assertions pass after restoring consumer read policy.'},
 {'id':'N11-04-A3','status':'PASS','evidence':['sourceAudit','layers','ordinary'],'scope':'Real Resources crate, typed parser/context injection, separate CPU/GPU state owners, guarded recovery ordering and retired original paths. Rendering domain adapters remain explicitly staged for N11-05.'}],
 'testCounts':data['testAudit']['totals'],'originalAssertions':14370,'originalTestIdentities':1078,'deviceCases':{'passed':6,'existingFailures':2},'exactCrossBuildPngPairs':13,
 'ordinaryChecks':{r['method']:len(r['checks']) for r in ordinary['rows']},'costComparison':comparison,
 'failuresPreserved':{'rust':failed(data['rust']),'sourceGuard':'Missing process-profile dependency (3/4 pass)',
 'composition':'Original streaming observation difference; C2/C3 depend on full Rust PASS; C4 missing process-profile (0/4 pass)',
 'ignoredDevice':[before[i]['original'] for i in [2,3]]},
 'correctedIntermediateRegression':'resources-correction-01.json; previous source-bound failure retained. Original offscreen sync capture now passes all four generations.',
 'qualification':{'fullGates':'FAIL_EXISTING_BASELINE','performance':'NOT_QUALIFIED; same-load observations only, no causal speedup claim','deviceMatrix':'NOT_QUALIFIED beyond explicit local device cases','delivery':'C11-A1 independent'},
 'inputs':'inputs.json','scriptSha256':sha(__file__)}
write_new(out/'acceptance.json',report);print(json.dumps({'status':report['status'],'criteria':report['criteria'],'ordinaryChecks':report['ordinaryChecks']},ensure_ascii=False),flush=True)
