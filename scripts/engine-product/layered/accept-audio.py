"""N11-07 source-bound migration acceptance, retaining original failures and observed nondeterminism."""
from pathlib import Path
import argparse,json,collections
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--rust',required=True);p.add_argument('--guard',required=True);p.add_argument('--composition',required=True);p.add_argument('--world',required=True);p.add_argument('--layers',required=True);a=p.parse_args()
out=ROOT/('artifacts/engine-product/N11/audio-acceptance-'+a.attempt);out.mkdir(exist_ok=False);inputs={}
def read(path):
 path=ROOT/path;inputs[str(path.relative_to(ROOT)).replace('\\','/')]=sha(path);return json.loads(path.read_bytes())
base='artifacts/engine-product/N11/';current=native_sources();frozen=read(base+'audio-before-01/native.json')
assert frozen==read(base+'build-ordinary-text-02/binding.json')['sources']
assert host_sources()==read(base+'audio-before-01/host.json')
build=read(base+'build-ordinary-audio-01/binding.json');assert build['sources']==current and build['terminal']==dict(exit=0,sourcesUnchanged=True,mismatches=[])
assert sha(ROOT/base/'build-ordinary-audio-01'/build['executable'])==build['sha256']
audit=read(base+'audio-audit-02/sources-result.json');mapping=read(base+'audio-audit-02/tests-result.json')
assert audit['status']==mapping['status']=='PASS' and audit['originalAssertions']==14409 and mapping['originalCases']==1092
assert read(base+'audio-audit-02/sources.json')==current
assert len(mapping['addedCases'])==3 and all(c['status']=='ok' for c in mapping['addedCases'])
assert all(not (ROOT/path).exists() for path in audit['retiredPaths'])
scoped=read(base+'tests-audio-after-01/result.json');assert scoped['sourcesUnchanged'] and read(base+'tests-audio-after-01/sources.json')==current
variance=read(base+'audio-existing-nondeterminism-01.json');assert variance['status']=='PASS_PREEXISTING_NONDETERMINISM_CONFIRMED' and not variance['assertionChanged']
for row in variance['proof']:assert sha(ROOT/row['path'])==row['sha256']
assert len(mapping['primaryStatusDifferences'])==1 and mapping['primaryStatusDifferences'][0]['after']['name'].split('::')[-1]==variance['case']
assert read(base+'audio-player-failure-signature-01.json')['status']=='PASS'
layer=read(a.layers);assert layer['status']=='PASS';assert layer['cases'][0]['details']['registeredPackages']==26 and layer['cases'][0]['details']['legacyModuleDebts']==0 and len(layer['cases'][1]['details'])==62
old=read(base+'audio-device-before-01/result.json');new=read(base+'audio-device-after-01/result.json');assert old['status']==new['status']=='PASS_SCOPED' and new['sourcesUnchanged'];assert read(base+'audio-device-after-01/sources.json')==current
for before,after in zip(old['runs'],new['runs'],strict=True):
 assert before['mode']==after['mode'] and before['status']==after['status']=='PASS'
 for k in ['beforeClose','afterCloseResidentBytes','loopbackSampleRate','loopbackChannels','distinctEndpointSwitch']:assert before['report'][k]==after['report'][k]
for phase in ['before','after']:
 d=read(base+f'audio-legacy-{phase}-01/result.json');assert d['status']=='PASS_SCOPED' and d['listening']=='NOT_RUN'
legacy_old=read(base+'audio-legacy-before-01/result.json');legacy_new=read(base+'audio-legacy-after-01/result.json');assert legacy_old['probe']==legacy_new['probe']
ordinary=read(base+'ordinary/audio-analysis-01.json');assert ordinary['status']=='PASS' and len(ordinary['rows'])==2
prior=read(base+'ordinary/text-analysis-02.json');cost=[]
for before,after in zip(prior['rows'],ordinary['rows'],strict=True):
 assert len(after['checks'])==51 and all(after['checks'].values()) and after['residentAfterBytes']==0
 cost.append({'mode':after['method'],'before':{k:before[k] for k in ['activeIntervalMs','acceptedToAppliedMs','matchedReplayAcceptedToAppliedMs','load']},'after':{k:after[k] for k in ['activeIntervalMs','acceptedToAppliedMs','matchedReplayAcceptedToAppliedMs','load']}})
rust=read(a.rust);oldrust=read('artifacts/r10-architecture/rust-regression/run-QmZ9wF/result.json');assert not rust['changedInputs'] and len(rust['runs'])==9
failed=lambda d:sorted(c['name'].split('::')[-1] for r in d['runs'] for c in r['cases'] if c['status']=='FAILED')
known=failed(oldrust);actual=failed(rust);assert len(known)==4
assert set(known).issubset(actual) and not (set(actual)-set(known)-{variance['case']})
assert all(r['exit'] in (0,101) and not r.get('error') for r in rust['runs'])
assert all(sha(ROOT/path)==value for path,value in rust['hashes'].items())
markers=read(base+'text-failure-baselines-01.json');gates=[]
for key,oldpath in [('guard','artifacts/r10-architecture/P68-01/run-o5Vfyw/result.json'),('composition','artifacts/r10-architecture/P67-03/run-8UfNhq/result.json'),('world','artifacts/r10-architecture/P67-01/run-NsSk9Z/result.json')]:
 old=read(oldpath);new=read(getattr(a,key));assert not new['changedInputs']
 assert [(c['id'],c['status']) for c in old['cases']]==[(c['id'],c['status']) for c in new['cases']]
 rules=next(r['preservedFailureMarkers'] for r in markers['gates'] if r['gate']==key)
 for case,values in rules.items():
  before=next(c for c in old['cases'] if c['id']==case);after=next(c for c in new['cases'] if c['id']==case)
  assert all(v in json.dumps(before,ensure_ascii=False) and v in json.dumps(after,ensure_ascii=False) for v in values)
 gates.append(dict(gate=key,before=oldpath,after=getattr(a,key),sameCaseStatuses=True,preservedFailureMarkers=rules))
write_new(out/'inputs.json',inputs);write_new(out/'cost.json',dict(scope='One ordinary sample per mode; no causal performance or N08 qualification.',rows=cost))
write_new(out/'failure-baselines.json',dict(status='PASS_BASELINE_PRESERVED',gates=gates,rust=a.rust,originalFailures=known,actualFailures=actual,observedOriginalNondeterminism=variance,qualification='Full gates remain FAIL; original assertions/ignored unchanged.'))
write_new(out/'acceptance.json',dict(task='N11-07',status='PASS_MIGRATION_WITH_EXISTING_FAILURES',originalAssertions=audit['originalAssertions'],actualAssertions=audit['actualAssertions'],originalTestsPreserved=mapping['originalCases'],addedTests=mapping['addedCases'],primaryStatusDifferences=mapping['primaryStatusDifferences'],retiredPaths=audit['retiredPaths'],registeredPackages=26,boundaryControls=62,remainingPlayerPlatformDebt=0,ordinaryChecksPerMode=51,deviceModes=['direct','port','host'],legacyDeviceProbe='PASS',physicalDistinctDevice='NOT_RUN',listening='NOT_RUN',N08_09='UNCHANGED',C11_A1='UNCHANGED'))
print(out)
