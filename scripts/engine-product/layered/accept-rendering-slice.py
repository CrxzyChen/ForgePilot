"""Source-bound acceptance of the first N11-05 slice, never whole-task acceptance."""
import argparse,json,re
from sources import ROOT,native_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--audit',required=True);p.add_argument('--rust-report',required=True);p.add_argument('--composition',required=True);a=p.parse_args()
assert re.fullmatch('[a-z0-9-]+',a.attempt)
out=ROOT/('artifacts/engine-product/N11/rendering-slice-acceptance-'+a.attempt);out.mkdir(exist_ok=False)
paths={
 'sourceAudit':a.audit+'/sources-result.json','testAudit':a.audit+'/tests-result.json',
 'tests':'artifacts/engine-product/N11/tests-rendering-01/result.json',
 'gpuBefore':'artifacts/engine-product/N11/rendering-gpu-before-01/result.json',
 'gpuAfter':'artifacts/engine-product/N11/rendering-gpu-after-01/result.json',
 'ordinary':'artifacts/engine-product/N11/ordinary/rendering-analysis-02.json',
 'failedOrdinary':'artifacts/engine-product/N11/ordinary/rendering-analysis-01.json',
 'recordingFailure':'artifacts/engine-product/N11/rendering-input-contamination-01.json',
 'ordinaryBuild':'artifacts/engine-product/N11/build-ordinary-rendering-01/binding.json',
 'testBuild':'artifacts/engine-product/N11/build-rendering-tests-01/binding.json',
 'dependencies':'artifacts/engine-product/N11/rendering-dependencies-01.json',
 'layers':'artifacts/engine-product/N11/boundaries-JvkZ5F/result.json',
 'guard':'artifacts/r10-architecture/P68-01/run-y22F7D/result.json',
 'rust':a.rust_report,'composition':a.composition,
 'rustBefore':'artifacts/r10-architecture/rust-regression/run-YEVGmY/result.json',
}
data={k:json.loads((ROOT/v).read_bytes()) for k,v in paths.items()};current=native_sources()
for name in ['ordinaryBuild','testBuild']:assert data[name]['sources']==current,name
for name in ['sourceAudit','tests','gpuAfter']:
 assert json.loads((ROOT/paths[name]).with_name('sources.json').read_bytes())==current,name
assert data['sourceAudit']['status']=='PASS' and data['sourceAudit']['originalAssertions']==14399
assert data['testAudit']['status']=='PASS' and data['testAudit']['originalCases']==data['testAudit']['actualCases']==1080
assert data['testAudit']['totals']=={'ok':862,'FAILED':1,'ignored':217}
assert data['dependencies']['status']=='PASS' and data['dependencies']['externalPackagesUnchanged']
assert data['layers']['status']=='PASS' and len(data['layers']['cases'][1]['details'])==37
def signature(row):
 return [re.sub(r"' \(\d+\) panicked", "' (<thread>) panicked", re.sub(r'panicked at [^\n]+','panicked at <mapped source>',s)) for s in row['failureSignatures']]
left=data['gpuBefore'];right=data['gpuAfter'];assert len(left['runs'])==len(right['runs'])==21
pairs=[];failures=[]
for before,after in zip(left['runs'],right['runs']):
 assert before['name']==after['name'] and before['status']==after['status'],(before['name'],before['status'],after['status'])
 assert before['executed']==after['executed'] and len(after['executed'])==1
 assert before['fixtureRestored'] and after['fixtureRestored']
 if after['status']=='FAIL':
  assert signature(before)==signature(after),(before['name'],signature(before),signature(after))
  failures.append({'name':after['name'],'signatures':signature(after)})
 assert before['pixels'].keys()==after['pixels'].keys()
 for name in before['pixels']:
  equal=before['pixels'][name]==after['pixels'][name]
  pairs.append({'case':before['name'],'path':name,'equal':equal,'before':before['pixels'][name],'after':after['pixels'][name]})
assert pairs and all(p['equal'] for p in pairs)
assert left['sourcesUnchanged'] and right['sourcesUnchanged']
assert left['originalFixturesUnchanged'] and right['originalFixturesUnchanged']
assert left['executableUnchanged'] and right['executableUnchanged']
def failed(r):return sorted(c['name'] for run in r['runs'] for c in run['cases'] if c['status']=='FAILED')
assert data['rust']['status']=='FAIL' and not data['rust']['changedInputs']
assert failed(data['rust'])==failed(data['rustBefore']) and len(failed(data['rust']))==4
assert all(not r.get('error') for r in data['rust']['runs'])
assert len(data['rust']['runs'][-1]['cases'])==12 and all(c['status']=='ok' for c in data['rust']['runs'][-1]['cases'])
assert [c['status'] for c in data['guard']['cases']]==['FAIL','PASS','PASS','PASS']
assert not data['guard']['changedInputs'] and 'process-profile.ts' in data['guard']['cases'][0]['error']
assert [c['status'] for c in data['composition']['cases']]==['FAIL']*4
assert not data['composition']['changedInputs'] and '+   streaming:' in data['composition']['cases'][0]['error']
assert all('verifiedRustRegression' in data['composition']['cases'][i]['error'] for i in [1,2])
assert 'process-profile' in data['composition']['cases'][3]['error']
assert data['failedOrdinary']['status']=='FAIL' and data['failedOrdinary']['rows'][1]['failedChecks']==['unique_accept_submit_apply']
assert data['recordingFailure']['inputDecisions']==13 and data['recordingFailure']['replayReceipts']==12
ordinary=data['ordinary'];assert ordinary['status']=='PASS' and not ordinary['failures'] and len(ordinary['rows'])==2
assert {r['method'] for r in ordinary['rows']}=={'player','studio'}
for row in ordinary['rows']:
 assert row['status']=='PASS' and len(row['checks'])==51 and all(row['checks'].values())
 assert row['residentBeforeBytes']>0 and row['residentAfterBytes']==0
 assert row['executable']==data['ordinaryBuild']['sha256']
prior=json.loads((ROOT/'artifacts/engine-product/N11/ordinary/resources-analysis-01.json').read_bytes())
cost=[]
for row in ordinary['rows']:
 old=next(r for r in prior['rows'] if r['method']==row['method'])
 cost.append({'method':row['method'],'beforeActiveIntervalMs':old['activeIntervalMs'],'afterActiveIntervalMs':row['activeIntervalMs'],'beforeInputMs':old['matchedReplayAcceptedToAppliedMs'],'afterInputMs':row['matchedReplayAcceptedToAppliedMs'],'beforeLoad':old['load'],'afterLoad':row['load']})
write_new(out/'inputs.json',{k:{'path':v,'sha256':sha(ROOT/v)} for k,v in paths.items()})
write_new(out/'pixels.json',{'status':'PASS','pairs':pairs})
write_new(out/'cost.json',{'status':'OBSERVED_NOT_PERFORMANCE_QUALIFIED','ordinary':cost,'scope':'Same original workload/quality/budget/build flags, one run per ordinary entry; not a causal speedup or stable-rate claim. GPU fixture samples retain their original counters and durations.'})
write_new(out/'acceptance.json',{'status':'PASS_MIGRATION_SLICE_WITH_EXISTING_FAILURES','task':'N11-05','taskStatus':'IMPLEMENTING','sourceBound':True,'originalAssertions':14399,'originalTests':1080,'totals':data['testAudit']['totals'],'gpuCases':21,'gpuPasses':21-len(failures),'gpuExistingFailures':failures,'identicalGeneratedPixels':len(pairs),'fullRustExistingFailures':failed(data['rust']),'ordinaryChecksPerEntry':51,'retiredPaths':data['sourceAudit']['retiredPaths'],'remaining':['Complete RenderScene/ScenePipeline and content/GPU owner migration.','Move remaining character/material/LOD GPU lifetime and retire remaining Player platform domain code.','Replace Presentation access to Renderer internals with typed domain operations.','Finish N11-05 A1–A3 evidence; N11-06 is not started.'],'retainedFailedOrdinary':'rendering-analysis-01.json: extra pre-replay window KeyG; identical-build rerun uses original checks.','qualification':'First concrete migration slice only. No complete Rendering Server, N08 performance, device-matrix or C11 delivery qualification.'})
print(str(out))
