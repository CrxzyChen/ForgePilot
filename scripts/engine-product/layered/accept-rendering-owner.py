"""Complete N11-05 owner migration acceptance with explicit existing failure baselines."""
import argparse,json,re
from pathlib import Path
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--rust',required=True);p.add_argument('--world',required=True);p.add_argument('--composition',required=True);a=p.parse_args();assert re.fullmatch('[a-z0-9-]+',a.attempt)
out=ROOT/('artifacts/engine-product/N11/rendering-owner-acceptance-'+a.attempt);out.mkdir(exist_ok=False)
B='artifacts/engine-product/N11/'
paths={
 'sourceAudit':B+'rendering-owner-audit-05/sources-result.json','testAudit':B+'rendering-owner-audit-05/tests-result.json','dependencies':B+'rendering-owner-audit-05/dependencies.json',
 'tests':B+'tests-rendering-owner-04/result.json','ordinaryBuild':B+'build-ordinary-rendering-owner-02/binding.json','serverTests':B+'build-rendering-owner-tests-02/server-binding.json','playerTests':B+'build-rendering-owner-tests-02/player-binding.json',
 'gpuBefore':B+'rendering-gpu-after-01/result.json','gpuAfter':B+'rendering-owner-gpu-after-02/result.json',
 'integrationBefore':B+'rendering-owner-integration-gpu-before-02/result.json','integrationAfter':B+'rendering-owner-integration-gpu-after-02/result.json',
 'numericPolicy':B+'rendering-owner-numeric-feature-02/release-identity.json',
 'retainedNumericMismatch':B+'rendering-owner-gpu-after-01/result.json',
 'ordinary':B+'ordinary/rendering-owner-analysis-01.json','ordinaryBefore':B+'ordinary/rendering-analysis-02.json',
 'layers':B+'boundaries-GVN8eK/result.json','privacy':B+'rendering-owner-privacy-02/result.json',
 'guard':'artifacts/r10-architecture/P68-01/run-OE3mk6/result.json','rustBefore':'artifacts/r10-architecture/rust-regression/run-K2prdm/result.json','rust':a.rust,'world':a.world,'composition':a.composition,
}
data={k:json.loads((ROOT/v).read_bytes()) for k,v in paths.items()};current=native_sources();before=json.loads((ROOT/(B+'rendering-owner-before-01/native-sources.json')).read_bytes())
assert host_sources()==json.loads((ROOT/(B+'rendering-owner-before-01/host-sources.json')).read_bytes())
for n in ['ordinaryBuild','serverTests','playerTests']:assert data[n]['sources']==current,n
for n in ['sourceAudit','tests','gpuAfter','integrationAfter']:assert json.loads((ROOT/paths[n]).with_name('sources.json').read_bytes())==current,n
assert json.loads((ROOT/paths['gpuBefore']).with_name('sources.json').read_bytes())==before
assert data['sourceAudit']['status']=='PASS' and data['sourceAudit']['originalAssertions']==data['sourceAudit']['actualAssertions']==14399
assert data['testAudit']['status']=='PASS' and data['testAudit']['originalCases']==data['testAudit']['actualCases']==1080
assert data['testAudit']['totals']=={'ok':862,'FAILED':1,'ignored':217} and all(r['unchanged'] for r in data['testAudit']['failureSignatures'])
assert data['numericPolicy']['status']=='PASS' and data['numericPolicy']['originalRelease']==data['numericPolicy']['explicitNumericPolicyRelease']
assert data['dependencies']['status']=='PASS' and data['dependencies']['externalPackagesUnchanged']
assert data['layers']['status']=='PASS' and len(data['layers']['cases'][1]['details'])==42
assert data['privacy']['status']=='PASS' and data['privacy']['sourcesUnchanged'] and len(data['privacy']['cases'])==4 and 'inspection' not in data['privacy']['ordinaryFeatures']
def signature(row):
 origin=row.get('originalName',row['name']);names=row['name']
 return [re.sub(r"' \(\d+\) panicked", "' (<thread>) panicked",re.sub(r'panicked at [^\n]+','panicked at <mapped source>',s.replace(names,origin))) for s in row['failureSignatures']]
pairs=[];gpu_failures=[];groups=[]
for l,r,count in [('gpuBefore','gpuAfter',21),('integrationBefore','integrationAfter',9)]:
 left=data[l];right=data[r];assert len(left['runs'])==len(right['runs'])==count
 for old,new in zip(left['runs'],right['runs']):
  origin=new['originalName'];assert old.get('originalName',old['name'])==origin
  assert old['status']==new['status'],(origin,old['status'],new['status'])
  assert len(old['executed'])==len(new['executed'])==1,(origin,old['executed'],new['executed'])
  assert old['executed'][0]['status']==new['executed'][0]['status']
  if new['status']=='FAIL':
   assert signature(old)==signature(new),(origin,signature(old),signature(new));gpu_failures.append({'name':origin,'signature':signature(new)})
  assert old['pixels'].keys()==new['pixels'].keys(),(origin,old['pixels'].keys(),new['pixels'].keys())
  for name in old['pixels']:
   pairs.append({'case':origin,'path':name,'before':old['pixels'][name],'after':new['pixels'][name],'equal':old['pixels'][name]==new['pixels'][name]})
  if 'fixtureRestored' in new:assert old['fixtureRestored'] and new['fixtureRestored']
 assert left['sourcesUnchanged'] and right['sourcesUnchanged'] and left['originalFixturesUnchanged'] and right['originalFixturesUnchanged']
 for row in [left,right]:assert row.get('executableUnchanged',row.get('executablesUnchanged'))
 groups.append({'group':r,'cases':count,'passes':sum(x['status']=='PASS' for x in right['runs'])})
assert pairs and all(p['equal'] for p in pairs)
def failed(r):return sorted(c['name'] for run in r['runs'] for c in run['cases'] if c['status']=='FAILED')
assert data['rust']['status']=='FAIL' and not data['rust']['changedInputs'] and all(not r.get('error') for r in data['rust']['runs'])
assert failed(data['rust'])==failed(data['rustBefore']) and len(failed(data['rust']))==4
assert len(data['rust']['runs'][5]['cases'])==444
assert [c['status'] for c in data['guard']['cases']]==['FAIL','PASS','PASS','PASS'] and not data['guard']['changedInputs']
assert 'process-profile.ts' in data['guard']['cases'][0]['error']
assert [c['status'] for c in data['composition']['cases']]==['FAIL']*4 and not data['composition']['changedInputs']
assert '+   streaming:' in data['composition']['cases'][0]['error']
assert all('verifiedRustRegression' in data['composition']['cases'][i]['error'] for i in [1,2])
assert 'process-profile' in data['composition']['cases'][3]['error']
assert [c['status'] for c in data['world']['cases']]==['FAIL','FAIL','PASS'] and not data['world']['changedInputs']
assert all('verifiedRustRegression' in c['error'] for c in data['world']['cases'][:2])
ordinary=data['ordinary'];assert ordinary['status']=='PASS' and not ordinary['failures'] and len(ordinary['rows'])==2
cost=[]
for row in ordinary['rows']:
 assert row['status']=='PASS' and len(row['checks'])==51 and all(row['checks'].values())
 assert row['residentBeforeBytes']>0 and row['residentAfterBytes']==0 and row['executable']==data['ordinaryBuild']['sha256']
 old=next(x for x in data['ordinaryBefore']['rows'] if x['method']==row['method'])
 cost.append({'method':row['method'],'beforeActiveIntervalMs':old['activeIntervalMs'],'afterActiveIntervalMs':row['activeIntervalMs'],'beforeInputMs':old['matchedReplayAcceptedToAppliedMs'],'afterInputMs':row['matchedReplayAcceptedToAppliedMs'],'beforeLoad':old['load'],'afterLoad':row['load'],'retainedBeforeBytes':row['residentBeforeBytes'],'retainedAfterBytes':row['residentAfterBytes']})
write_new(out/'inputs.json',{k:{'path':v,'sha256':sha(ROOT/v)} for k,v in paths.items()})
write_new(out/'pixels.json',{'status':'PASS','pairs':pairs})
write_new(out/'cost.json',{'status':'OBSERVED_NOT_PERFORMANCE_QUALIFIED','ordinary':cost,'gpuEvidence':{k:paths[k] for k in ['gpuAfter','integrationAfter']},'scope':'Original finite upload/cache/retirement counters and exact output assertions retained. One ordinary replay per entry at original release flags, quality and budgets; no speedup, stable-rate or whole-device-matrix claim. No added threads, owner queues or ordinary full-input serialization.'})
write_new(out/'acceptance.json',{'status':'PASS_MIGRATION_WITH_EXISTING_FAILURES','task':'N11-05','taskStatus':'DONE','sourceBound':True,'originalAssertions':14399,'originalTests':1080,'totals':data['testAudit']['totals'],'gpuGroups':groups,'gpuExistingFailures':gpu_failures,'identicalGeneratedPixels':len(pairs),'fullRustExistingFailures':failed(data['rust']),'ordinaryChecksPerEntry':51,'retiredPaths':data['sourceAudit']['retiredPaths'],'owner':'RenderingServer owns RenderScene/ScenePipeline/domain CPU leases and device-generation allocation/retirement. Presentation invokes typed operations; Platform provides device execution/completion and Resources generic CPU services.','dependencyControls':42,'ordinaryCompilerPrivacyControls':4,'worldGate':'C1/C2 blocked by existing full-Rust failure; C3 actual World dependency checks PASS. No World behavior change or new failing World test.','remainingN11_05':[],'deferred':['N11-06 Text/UI CPU ownership (NOT_STARTED)','N11-07 remaining Player audio platform modules','N11-09 broader Presentation/Interaction organization','N08-09 performance qualification','C11-A1 delivery qualification'],'qualification':'Complete N11-05 ownership/ordinary behavior migration with original failures and ignores preserved; does not qualify performance, unexecuted GPU ignores or installation/delivery.'})
print(str(out))
