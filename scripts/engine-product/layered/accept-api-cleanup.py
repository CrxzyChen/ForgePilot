"""Verify both implementation slices, original assertions and ordinary paths."""
from pathlib import Path
import json,re,sys,zipfile
from sources import ROOT,sha,write_new,native_sources,host_sources

assert len(sys.argv)==2
base=ROOT/'artifacts/engine-product/N11'
out=base/('api-cleanup-acceptance-'+sys.argv[1]);out.mkdir(exist_ok=False)
pins={}
def read(path):
 p=Path(path);p=p if p.is_absolute() else ROOT/p
 pins[p.relative_to(ROOT).as_posix()]=sha(p)
 return json.loads(p.read_bytes())
def verify(mapping):
 for path,digest in mapping.items():assert sha(ROOT/path)==digest,path
def log_json(path):
 pins[path]=sha(ROOT/path)
 return json.loads(next(l for l in (ROOT/path).read_text(encoding='utf8').splitlines() if l.startswith('{')))
def gate_path(log):
 pins[log]=sha(ROOT/log)
 matches=re.findall(r'D:\\game-creator\\artifacts\\[^\r\n]+',(ROOT/log).read_text(encoding='utf8'))
 assert matches,log
 return Path(matches[-1])/'result.json'
def identities(report):
 return {(i,c['name']):c['status'] for i,r in enumerate(report['runs']) for c in r['cases']}

native=native_sources();host=host_sources()
assert host==read(base/'api-cleanup-before-01/host.json')
diagnostics=read(base/'api-cleanup-diagnostic-bodies-01.json')
assert diagnostics['status']=='PASS_MOVED_DIAGNOSTIC_BODIES' and len(diagnostics['cases'])==7
verify(diagnostics['inputs'])
old=read('artifacts/r10-architecture/rust-regression/run-Jm5chw/result.json')
prior=identities(old);assert len(prior)==1888
oldgates=read(base/'rust-repair-acceptance-01/gates.json')
old_layer=log_json('artifacts/engine-product/N11/rust-repair-validation-01/layers.log')
original_controls=old_layer['cases'][1]['details'];assert len(original_controls)==93
slices=[];ordinary=[];gates={}
for slice,attempt in [('slice1','02'),('slice2','01')]:
 prefix='artifacts/engine-product/N11/api-cleanup-'+slice+'-validation-'+attempt+'/'
 runs=read(prefix+'runs.json')
 assert len(runs)==(17 if slice=='slice2' else 16) and all(r['exit']==0 for r in runs)
 binding_path=base/('build-ordinary-api-cleanup-'+slice+'-01/binding.json')
 binding=read(binding_path);bound=binding['sources']
 assert binding['buildProfile']=='release' and binding['terminal']['sourcesUnchanged']
 assert sha(binding_path.parent/binding['executable'])==binding['sha256']
 audit=read(base/('api-cleanup-audit-'+slice+'-'+('02' if slice=='slice1' else '01')+'/result.json'))
 assert audit['status']=='PASS_ORIGINAL_ASSERTIONS_AND_IGNORES_PRESERVED'
 assert audit['testDeclarations']==2815 and audit['assertions']==16614 and audit['native']==bound
 verify(audit['inputs'])
 rust_path=log_json(prefix+'rust.log')['output']+'/result.json';rust=read(rust_path)
 assert rust['status']=='PASS' and not rust['changedInputs'] and identities(rust)==prior
 assert len(rust['baselineCoverage'])==261 and all(c['status']=='PASS' for c in rust['baselineCoverage'])
 for r in rust['runs']:
  assert r['exit']==0 and not r.get('error') and all(s['filtered']==0 for s in r['summaries'])
  assert sum(s['passed']+s['failed']+s['ignored'] for s in r['summaries'])==len(r['cases'])
 for p,digest in bound.items():
  if p in rust['hashes']:assert rust['hashes'][p]==digest,p
 if slice=='slice2':
  assert bound==native;verify(rust['hashes']);verify(rust['binaries'])
  assert audit['moves']=={'crates/player/src/animation_socket_resource.rs':'crates/player/src/test_support/animation_socket_resource.rs'}
 gates[slice]={}
 for name,previous in oldgates.items():
  path=gate_path(prefix+name+'.log');g=read(path);oldg=read(previous['path'])
  assert g['status']=='PASS' and not g['changedInputs'] and not g['skips']
  assert [c['id'] for c in g['cases']]==[c['id'] for c in oldg['cases']]
  assert all(c['status']=='PASS' for c in g['cases'])
  if slice=='slice2':
   verify(g['hashes'])
   if name=='composition':verify(g['cases'][3]['details']['result']['inputHashes'])
  gates[slice][name]={'path':path.relative_to(ROOT).as_posix(),'cases':len(g['cases']),'status':'PASS'}
 assert sum(g['cases'] for g in gates[slice].values())==28
 layer=log_json(prefix+'layers.log');assert layer['status']=='PASS'
 layer_result=read(layer['out']+'/result.json');assert layer_result['status']=='PASS'
 actual=layer_result['cases'][0]['details'];controls=layer_result['cases'][1]['details']
 assert actual['registeredPackages']==29 and actual['legacyModuleDebts']==0 and len(controls)>=98
 assert set(original_controls).issubset(controls)
 if slice=='slice2':
  assert len(controls)==102 and actual['renderingApi']['surfaces']==145
  verify(actual['renderingApi']['hashes'])
  assert actual['testOnlyFixtures'][0]['module']=='animation_socket_resource'
 privacy_path=base/('api-privacy-'+slice+'-01/result.json');privacy=read(privacy_path)
 assert privacy['status']=='PASS' and len(privacy['cases'])==35 and privacy['ordinaryFeatures']==[] and privacy['sourcesUnchanged']
 assert all(c['status']=='PASS' for c in privacy['cases'])
 assert privacy['buildBindingSha256']==sha(binding_path)
 policy_path=ROOT/prefix/'rendering-public-api.json' if slice=='slice1' else ROOT/'docs/development/contracts/N11-RENDERING-PUBLIC-API.json'
 assert privacy['policySha256']==sha(policy_path)
 assert read(privacy_path.parent/'sources.json')==bound
 for c in privacy['cases']:
  assert sha(privacy_path.parent/(c['name']+'.rs'))==c['sourceSha256']
  assert sha(privacy_path.parent/(c['name']+'.log'))==c['logSha256']
 for mode in ['player','studio']:
  label='api-cleanup-'+slice+'-'+mode+'-01';report=read(prefix+mode+'-analysis.json')
  assert report['status']=='PASS' and len(report['rows'])==1
  row=report['rows'][0];assert len(row['checks'])==51 and all(row['checks'].values()) and row['residentAfterBytes']==0
  terminal=read(base/'ordinary'/('run-'+label+'-terminal.json'))
  sources=read(base/'ordinary'/('run-'+label+'-sources.json'))
  assert terminal['exit']==0 and terminal['sourcesUnchanged'] and terminal['processesRetired'] and not terminal['timedOut']
  assert terminal['nativeAfter']==sources['nativeBefore']==bound
  assert terminal['hostAfter']==sources['hostBefore']==host
  verify(sources['fixedInputs'])
  ordinary.append(dict(slice=slice,mode=mode,label=label,checks=51,trackedPayloadAfterBytes=0,processesRetired=True))
 slices.append(dict(slice=slice,rust=rust_path,ordinaryCompilerControls=35,boundaryNegativeControls=len(controls),sourceAudit=2815,assertions=16614))
lifecycle=read(base/'application-lifecycle-api-cleanup-01/result.json')
assert lifecycle['status']=='PASS_ORDINARY_LIFECYCLE' and lifecycle['sourcesUnchanged'] and lifecycle['binaryUnchanged'] and lifecycle['processRetired'] and not lifecycle['forcedCleanup']
verify(lifecycle['hashes']);assert lifecycle['headless']['exit']==0 and lifecycle['headless']['tick']==3
retired=read(base/'final-ownership-04/retired.json')
assert len(retired)==500 and all(not (ROOT/p).exists() for p in retired)
socket='crates/player/src/animation_socket_resource.rs';assert not (ROOT/socket).exists()
layer_policy=read('docs/development/contracts/N11-LAYER-BOUNDARIES.json')
assert socket in layer_policy['retiredPaths'] and all(not (ROOT/p).exists() for p in layer_policy['retiredPaths'])
assert layer_policy['testOnlyFixtures'][0]['sha256']==sha(ROOT/'crates/player/src/test_support/animation_socket_resource.rs')
read('docs/development/contracts/N11-RENDERING-PUBLIC-API.json')
socket_tests=[dict(run=k[0],name=k[1],status=v) for k,v in prior.items() if k[1].startswith('animation_socket_resource::')]
assert len(socket_tests)==3 and all(c['status'].startswith('ignored') for c in socket_tests)
failed=read(base/'api-cleanup-slice1-validation-01/runs.json');assert failed[0]['exit']!=0
with zipfile.ZipFile(base/'api-cleanup-before-01/source.zip') as z:
 probe=z.read('crates/player/src/bin/window-gpu-profile-probe.rs').decode('utf8')
 assert '../window_gpu_profile.rs' in probe and 'crates/player/src/window_gpu_profile.rs' not in z.namelist()
failure_logs=[]
for log in sorted((ROOT/'work').glob('n11-15-check*.log')):
 target=out/log.name;target.write_bytes(log.read_bytes())
 failure_logs.append(dict(path=target.relative_to(ROOT).as_posix(),sha256=sha(target)))
write_new(out/'failure-history.json',dict(priorBaseline=read(base/'api-cleanup-before-01/baseline.json'),introducedCompileFailure='artifacts/engine-product/N11/api-cleanup-slice1-validation-01/rust.log',preexistingCapacityProbe='Frozen probe included an absent old Player source; moved unchanged GPU run body to Rendering diagnostics. Actual device run NOT_RUN.',compilationLogs=failure_logs))
contract='docs/development/contracts/N11-15-ARCHITECTURE-API-CLEANUP.md'
(out/'reviewed-contract.md').write_bytes((ROOT/contract).read_bytes())
pins[Path(__file__).resolve().relative_to(ROOT).as_posix()]=sha(__file__)
write_new(out/'sources.json',dict(native=native,host=host));write_new(out/'gates.json',gates)
write_new(out/'rust-preservation.json',dict(before=1888,after=1888,identitiesAndStatusesUnchanged=True,passed=1668,failed=0,ignored=220,socketTests=socket_tests,slices=slices))
write_new(out/'inputs.json',pins)
write_new(out/'acceptance.json',dict(status='PASS_API_AND_FIXTURE_CLEANUP',task='N11-15',findings={'AR01':'CLOSED','AR02':'CLOSED','AR03':'PENDING_DOCUMENT_RECONCILIATION'},rust=dict(total=1888,passed=1668,failed=0,ignored=220),originalTestDeclarations=2815,originalAssertions=16614,retiredPaths=501,slices=slices,ordinary=ordinary,lifecycle='PASS',headless='PASS',originalFailureEvidenceRetained=True,hostUnchanged=True,qualification='Performance/device/listening/N08/N09/C11 NOT_PROMOTED'))
print('PASS_API_AND_FIXTURE_CLEANUP',out)
