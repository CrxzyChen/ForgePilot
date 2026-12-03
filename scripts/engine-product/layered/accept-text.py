"""Accept only the source-bound N11-06 migration; preserve all prior failures."""
from pathlib import Path
import argparse,json,re,collections
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--rust',required=True);p.add_argument('--guard',required=True);p.add_argument('--composition',required=True);p.add_argument('--world',required=True);p.add_argument('--ui-host',required=True);p.add_argument('--layers',required=True);a=p.parse_args()
out=ROOT/('artifacts/engine-product/N11/text-acceptance-'+a.attempt);out.mkdir(exist_ok=False);inputs={}
def read(path):
 path=Path(path);path=path if path.is_absolute() else ROOT/path;inputs[str(path.relative_to(ROOT)).replace('\\','/')]=sha(path);return json.loads(path.read_bytes())
base='artifacts/engine-product/N11/'
current=native_sources();frozen=read(base+'text-before-01/native.json');assert frozen==read(base+'build-ordinary-rendering-owner-02/binding.json')['sources']
assert host_sources()==read(base+'text-before-01/host.json')
build=read(base+'build-ordinary-text-02/binding.json');assert build['sources']==current and build['terminal']=={'exit':0,'sourcesUnchanged':True,'mismatches':[]}
audit=read(base+'text-audit-05/sources-result.json');testmap=read(base+'text-audit-05/tests-result.json');assert audit['status']==testmap['status']=='PASS';assert audit['originalAssertions']==14399 and testmap['originalCases']==1169
assert read(base+'text-audit-05/sources.json')==current
assert all(not (ROOT/path).exists() for path in audit['retiredPaths'])
assert read(base+'text-player-failure-signature-02.json')['status']=='PASS'
scoped=read(base+'tests-text-after-03/result.json');assert scoped['sourcesUnchanged'];assert read(base+'tests-text-after-03/sources.json')==current
assert len(testmap['addedCases'])==2 and all(c['status']=='ok' for c in testmap['addedCases'])
layer=read(a.layers);assert layer['status']=='PASS';assert len(layer['cases'][1]['details'])==52 and layer['cases'][0]['details']['registeredPackages']==25
host=read(a.ui_host);assert host['status']=='PASS' and not host['changedInputs'];assert all(sha(ROOT/f)==h for f,h in host['hashes'].items())
wire1=read(base+'text-ui-wire-before-01/result.json');wire2=read(base+'text-ui-wire-after-02/result.json');assert wire2['executableSha256']==host['cases'][0]['details']['processBinary']['sha256'];assert wire1['status']==wire2['status']=='PASS' and wire1['commands']==wire2['commands']==131
assert read(base+'text-ui-wire-before-01/responses.json')==read(base+'text-ui-wire-after-02/responses.json')
pixels=[]
for name in ['text-raster','text-integration-gpu']:
 old=read(base+name+'-before-01/result.json');new=read(base+name+'-after-02/result.json');assert new['sourcesUnchanged']
 if name=='text-raster':
  assert old['status']==new['status']=='PASS';assert old['pixels']==new['pixels'];assert old['fixturesUnchanged'] and new['fixturesUnchanged'];pixels.extend([name+'/'+n for n in old['pixels']])
  for x,y in zip(old['report']['modes'],new['report']['modes'],strict=True):
   assert {k:v for k,v in x.items() if k not in ['cold','warm']}=={k:v for k,v in y.items() if k not in ['cold','warm']}
 else:
  assert old['originalFixturesUnchanged'] and new['originalFixturesUnchanged']
  for i,(x,y) in enumerate(zip(old['runs'],new['runs'],strict=True)):
   assert x['name']==y['name'] and x['status']==y['status'];assert x['pixels']==y['pixels'];pixels.extend([name+'/'+str(i)+'/'+n for n in x['pixels']])
   failure=lambda r: [re.sub(r"thread '[^']+'(?: \(\d+\))?",'thread',f) for f in r['failureSignatures']]
   assert failure(x)==failure(y),(x['failureSignatures'],y['failureSignatures'])
assert len(pixels)==15
device=read(base+'text-device-probe-04/result.json');assert device['status']=='PASS' and device['sourcesUnchanged'];old_sources=read(base+'text-device-probe-04/sources.json')
assert old_sources==current
assert device['log'].count('PASS dpi=')==3
ordinary=read(base+'ordinary/text-analysis-02.json');assert ordinary['status']=='PASS' and len(ordinary['rows'])==2
prior=read(base+'ordinary/rendering-owner-analysis-01.json');cost=[]
for before,after in zip(prior['rows'],ordinary['rows'],strict=True):
 assert len(after['checks'])==51 and all(after['checks'].values());assert after['residentAfterBytes']==0
 cost.append({'mode':after['method'],'before':{k:before[k] for k in ['activeIntervalMs','acceptedToAppliedMs','matchedReplayAcceptedToAppliedMs','load']},'after':{k:after[k] for k in ['activeIntervalMs','acceptedToAppliedMs','matchedReplayAcceptedToAppliedMs','load']}})
rust=read(a.rust);old_rust=read('artifacts/r10-architecture/rust-regression/run-DdEAGj/result.json');assert not rust['changedInputs'];assert len(rust['runs'])==8
failures=lambda d:sorted(c['name'] for r in d['runs'] for c in r['cases'] if c['status']=='FAILED')
assert failures(rust)==failures(old_rust) and len(failures(rust))==4
assert all(r['exit'] in (0,101) and not r.get('error') for r in rust['runs'])
assert all(sha(ROOT/path)==value for path,value in rust['hashes'].items())
markers=read(base+'text-failure-baselines-01.json');failure_audit=[]
for key,old_path in [('guard','artifacts/r10-architecture/P68-01/run-OE3mk6/result.json'),('composition','artifacts/r10-architecture/P67-03/run-6w1Pj7/result.json'),('world','artifacts/r10-architecture/P67-01/run-C6mhQY/result.json')]:
 old=read(old_path);new=read(getattr(a,key));assert not new['changedInputs'];assert [(c['id'],c['status']) for c in old['cases']]==[(c['id'],c['status']) for c in new['cases']]
 rules=next(r['preservedFailureMarkers'] for r in markers['gates'] if r['gate']==key)
 for case_id,values in rules.items():
  before=next(c for c in old['cases'] if c['id']==case_id);after=next(c for c in new['cases'] if c['id']==case_id)
  assert all(v in json.dumps(before,ensure_ascii=False) and v in json.dumps(after,ensure_ascii=False) for v in values)
 failure_audit.append({'gate':key,'before':old_path,'after':getattr(a,key),'sameCaseStatuses':True,'preservedFailureMarkers':rules})
write_new(out/'failure-baselines.json',{'status':'PASS_BASELINE_PRESERVED','gates':failure_audit,'rust':a.rust,'qualification':'Full gates remain FAIL; no assertion or original failure waived.'})
write_new(out/'inputs.json',inputs);write_new(out/'cost.json',{'scope':'One ordinary sample per mode. No isolated performance causality or N08-09 qualification.','rows':cost});write_new(out/'pixels.json',pixels)
write_new(out/'acceptance.json',{'task':'N11-06','status':'PASS_MIGRATION_WITH_EXISTING_FAILURES','originalAssertions':audit['originalAssertions'],'actualAssertions':audit['actualAssertions'],'originalTestsPreserved':testmap['originalCases'],'addedTests':testmap['addedCases'],'retiredPaths':audit['retiredPaths'],'boundaryNegativeControls':52,'uiProtocolRepliesIdentical':131,'pairedPngs':len(pixels),'deviceRecreationScales':[1,1.5,2],'ordinaryChecksPerMode':51,'originalRustFailures':failures(rust),'fullGates':'Existing failures retained; not complete PASS','scope':'Text font selection/CPU glyph ownership and injected UI measurement; no shaping/bidi/fallback-chain/atlas-packing/physical-192-DPI or performance/delivery qualification.','inputsSha256':sha(out/'inputs.json')})
print(out,'PASS_MIGRATION_WITH_EXISTING_FAILURES')
