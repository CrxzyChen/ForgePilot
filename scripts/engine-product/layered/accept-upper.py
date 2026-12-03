"""Source-bound N11-08 migration acceptance, preserving original gate failures."""
import argparse, collections, json, re, zipfile, hashlib
from sources import ROOT, native_sources, host_sources, sha, write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--gates',required=True);a=p.parse_args()
base='artifacts/engine-product/N11/';out=ROOT/(base+'upper-acceptance-'+a.attempt);out.mkdir(exist_ok=False);inputs={}
def read(path):
 path=ROOT/path;inputs[path.relative_to(ROOT).as_posix()]=sha(path);return json.loads(path.read_bytes())
def check_hashes(hashes):
 for path,value in hashes.items():assert sha(ROOT/path)==value,path
current=native_sources();host=host_sources();gates=read(a.gates)
freeze=read(base+'upper-before-01/freeze.json')
assert sha(ROOT/base/'upper-before-01/source.zip')==freeze['sourceZipSha256']
inputs[base+'upper-before-01/source.zip']=freeze['sourceZipSha256']
assert read(base+'upper-before-01/native.json')==read(freeze['priorRelease'])['sources']
scope=read(base+'upper-native-scope-01.json');assert scope['status']=='PASS' and scope['native']==current and scope['host']==host and scope['dependenciesUnchanged']
check_hashes(scope['templateHashes'])
assert len(scope['removed'])==46 and all(not (ROOT/path).exists() for path in scope['removed'])
assert len(scope['playerBodiesOnlyMechanicalNames'])==51
build=read(base+'build-ordinary-upper-final-01/binding.json')
assert build['sources']==current and build['terminal']==dict(exit=0,sourcesUnchanged=True,mismatches=[])
assert sha(ROOT/base/'build-ordinary-upper-final-01'/build['executable'])==build['sha256']
runtime=read(base+'build-runtime-upper-final-01/binding.json');assert runtime['sources']==current
assert sha(ROOT/base/'build-runtime-upper-final-01'/runtime['executable'])==runtime['sha256']
audit=read(base+'upper-audit-after-02/sources-result.json');mapping=read(base+'upper-audit-after-02/tests-result.json')
assert audit['status']==mapping['status']=='PASS' and audit['originalAssertions']==14421 and audit['actualAssertions']==14455
assert read(base+'upper-audit-after-02/sources.json')==current
assert mapping['originalCases']==1027 and mapping['actualCases']==1035 and len(mapping['addedCases'])==8
assert not mapping['missingCases'] and not mapping['statusChanges'] and mapping['duplicatedOriginalContainerExecutions']==0
assert all(c['status']=='ok' and c['name'].startswith('scene::tests::') for c in mapping['addedCases'])
scoped=read(base+'tests-upper-after-01/result.json');assert scoped['sourcesUnchanged'] and read(base+'tests-upper-after-01/sources.json')==current
oldscoped=read(base+'tests-upper-before-01/result.json')
signatures=read(base+'storage-failure-signatures-01.json')['rows'];signature_rows=[]
def log_text(result,directory=None):
 texts=[]
 for r in result['runs']:
  path=ROOT/r['log'] if 'log' in r else ROOT/directory/(r['package']+'.log')
  if 'logSha256' in r:assert sha(path)==r['logSha256']
  texts.append(path.read_text(encoding='utf8').replace('\r\n','\n'))
 return '\n'.join(texts)
oldlogs=log_text(oldscoped,base+'tests-upper-before-01');newlogs=log_text(scoped,base+'tests-upper-after-01')
for row in signatures:
 assert row['signature'] in oldlogs and row['signature'] in newlogs,row
 signature_rows.append(dict(case=row['case'],sameFailureSignature=True,signature=row['signature']))
layer=read(gates['layers']);assert layer['status']=='PASS'
details=layer['cases'][0]['details'];assert details['registeredPackages']==27 and details['legacyModuleDebts']==0 and len(layer['cases'][1]['details'])==72
check_hashes(details['serverAndSystemSources'])
ordinary=read(base+'ordinary/upper-analysis-01.json');prior=read(base+'ordinary/storage-analysis-01.json');cost=[]
assert ordinary['status']=='PASS' and len(ordinary['rows'])==2
for before,after in zip(prior['rows'],ordinary['rows'],strict=True):
 assert before['method']==after['method'] and len(after['checks'])==51 and all(after['checks'].values()) and after['residentAfterBytes']==0
 terminal=read(base+'ordinary/run-'+after['label']+'-terminal.json')
 assert terminal['nativeAfter']==current and terminal['hostAfter']==host and terminal['sourcesUnchanged'] and terminal['processesRetired'] and not terminal['timedOut']
 cost.append(dict(mode=after['method'],before={k:before[k] for k in ['activeIntervalMs','acceptedToAppliedMs','matchedReplayAcceptedToAppliedMs','load']},after={k:after[k] for k in ['activeIntervalMs','acceptedToAppliedMs','matchedReplayAcceptedToAppliedMs','load']}))
phase1=read(base+'ordinary/upper-move-analysis-01.json');assert phase1['status']=='PASS' and all(len(r['checks'])==51 and all(r['checks'].values()) for r in phase1['rows'])
phase1build=read(base+'build-ordinary-upper-move-02/binding.json');assert phase1build['terminal']==dict(exit=0,sourcesUnchanged=True,mismatches=[])
assert read(base+'upper-audit-move-02/sources.json')==phase1build['sources']
for row in phase1['rows']:
 terminal=read(base+'ordinary/run-'+row['label']+'-terminal.json')
 assert terminal['nativeAfter']==phase1build['sources'] and terminal['hostAfter']==read(base+'upper-before-01/host.json') and terminal['sourcesUnchanged'] and terminal['processesRetired'] and not terminal['timedOut']
phase1tests=read(base+'upper-audit-move-02/tests-result.json');assert phase1tests['status']=='PASS' and phase1tests['originalCases']==phase1tests['actualCases']==1027 and not phase1tests['addedCases']
bound=read(base+'upper-vertical-bound-03/terminal.json');assert bound['exit']==0 and bound['sourcesUnchanged']
bound_sources=read(base+'upper-vertical-bound-03/before.json');assert bound_sources==read(base+'upper-vertical-bound-03/after.json')
assert bound_sources['native']==current and bound_sources['host']==host;check_hashes(bound_sources['templates'])
assert bound_sources['script']==sha(ROOT/'scripts/engine-product/layered/upper-vertical.ts')
vertical=read(bound['result']);assert vertical['status']=='PASS' and len(vertical['checks'])==11
assert vertical['binarySha256']==build['sha256'] and vertical['runtimeSha256']==runtime['sha256']
rust=read(gates['rust']);oldrust=read('artifacts/r10-architecture/rust-regression/run-vKmYx1/result.json')
assert not rust['changedInputs'] and len(rust['runs'])==10 and all(r['exit'] in (0,101) and not r.get('error') for r in rust['runs'])
check_hashes(rust['hashes'])
remaining={(i,c['name']):c for i,r in enumerate(rust['runs']) for c in r['cases']};assert len(remaining)==sum(len(r['cases']) for r in rust['runs'])
fullmap=[]
def moved(name):
 for before,after in [('native_execution::plan::','execution::plan::'),('native_execution::system_cost::','behavior::system_cost::'),('session::','execution::'),('native_program::','admission::'),('commit_identity::','commit::')]:
  if name.startswith(before):return after+name[len(before):]
 return name
for i,r in enumerate(oldrust['runs']):
 for c in r['cases']:
  name=moved(c['name']);n=remaining.pop((i,name));assert c['status']==n['status'],(c,n)
  fullmap.append(dict(run=i,before=c,after=n,sameStatus=True))
assert len(fullmap)==1623 and len(remaining)==8 and all(c['status']=='ok' and name.startswith('scene::tests::') for (i,name),c in remaining.items())
failed=lambda d:sorted(c['name'].split('::')[-1] for r in d['runs'] for c in r['cases'] if c['status']=='FAILED')
assert failed(oldrust)==failed(rust) and len(failed(rust))==4
static_path='crates/servers/rendering/src/gpu_wgpu/tests/static_resource_tests.rs'
static_signature='panicked at '+static_path.replace('/','\\')+':282:80:\ncalled `Result::unwrap()` on an `Err` value: NotPresent'
assert static_signature in log_text(oldrust) and static_signature in log_text(rust)
assert oldrust['hashes'][static_path]==sha(ROOT/static_path) and 'AIGAME_STATIC_RESOURCE_ARTIFACTS' in (ROOT/static_path).read_text(encoding='utf8').splitlines()[281]
markers=read(base+'text-failure-baselines-01.json');gate_rows=[]
for key,oldpath in [('guard','artifacts/r10-architecture/P68-01/run-evPU4e/result.json'),('composition','artifacts/r10-architecture/P67-03/run-jonr9P/result.json'),('world','artifacts/r10-architecture/P67-01/run-6xckFv/result.json'),('compiler','artifacts/r10-architecture/P65-03/run-lFKeR0/result.json'),('contracts','artifacts/r10-architecture/P65-02/run-LWamG3/result.json')]:
 old=read(oldpath);new=read(gates[key]);assert not new['changedInputs'];check_hashes(new['hashes'])
 if key=='contracts':
  for path in ['schemas/capability-descriptor.schema.json','studio/contracts/native-game-host.ts','studio/contracts/scene-render-preview.ts','scripts/check-r10-architecture-contracts.ts']:
   assert sha(ROOT/path)==old['hashes'][path],path
 assert [(c['id'],c['status']) for c in old['cases']]==[(c['id'],c['status']) for c in new['cases']]
 for before,after in zip(old['cases'],new['cases'],strict=True):
  if before['status']=='FAIL':assert re.split(r'\n\s+at ',before['error'])[0]==re.split(r'\n\s+at ',after['error'])[0]
 rules=({'P65-02-C1':["Cannot find name 'TextDecoder'","Cannot find name 'TextEncoder'"],'P65-02-C3':['Unregistered schema change: schemas/capability-descriptor.schema.json']} if key=='contracts' else next((r['preservedFailureMarkers'] for r in markers['gates'] if r['gate']==key),{'P65-03-C1':['empty-2d','+   resourceBudget:','+   sceneSource:']}))
 for case,values in rules.items():
  before=next(c for c in old['cases'] if c['id']==case);after=next(c for c in new['cases'] if c['id']==case)
  assert all(v in json.dumps(before,ensure_ascii=False) and v in json.dumps(after,ensure_ascii=False) for v in values)
 gate_rows.append(dict(gate=key,before=oldpath,after=gates[key],sameCaseStatuses=True,sameAssertionMessages=True,preservedFailureMarkers=rules))
host_gate=read(gates['host']);assert not host_gate['changedInputs'] and [c['status'] for c in host_gate['cases']]==['PASS','PASS','PASS','FAIL'];check_hashes(host_gate['hashes'])
assert 'process-profile.ts' in host_gate['cases'][3]['error'] and 'ERR_MODULE_NOT_FOUND' in host_gate['cases'][3]['error']
frozen_zip=zipfile.ZipFile(ROOT/base/'upper-before-01/source.zip')
missing='studio/workspace/changesets/process-profile.ts';importer='studio/workspace/changesets/preview-task.ts'
assert missing not in frozen_zip.namelist() and not (ROOT/missing).exists()
assert hashlib.sha256(frozen_zip.read(importer)).hexdigest()==sha(ROOT/importer)
gate_rows.append(dict(gate='host',after=gates['host'],actualStatuses=['PASS','PASS','PASS','FAIL'],failure='Pre-existing missing process-profile.ts, already recorded by frozen guard/composition.',unchangedImporter=importer,missingBeforeAndAfter=missing))
discovery=read(base+'upper-discovery-evolution-01.json');assert discovery['status']=='PASS';check_hashes(discovery['hashes'])
assert discovery['result']['evolved'] and discovery['result']['exactCurrentSha256']==sha(ROOT/'schemas/game-sdk-description.schema.json')
guest=read(gates['guest']);assert not guest['changedInputs'];check_hashes(guest['hashes'])
assert [c['status'] for c in guest['cases']]==['FAIL']*4
# The historical gate's fixed SDK digest predates this migration. Preserve the assertion.
expected='17d907c7d7949722f50347d632addec722b5878f88f8c4d8cc2933e427a0dfe1'
z=zipfile.ZipFile(ROOT/base/'upper-before-01/source.zip');frozen_sdk=hashlib.sha256(z.read('sdk/game-sdk/game-sdk.d.ts')).hexdigest()
assert frozen_sdk!=expected and expected in (ROOT/'scripts/check-r10-architecture-guest.ts').read_text(encoding='utf8')
assert expected in guest['cases'][0]['error'] and all("'FAIL' !== 'PASS'" in c['error'] for c in guest['cases'][1:])
critical={'N11-08-A1':[c['name'] for c in mapping['addedCases'] if any(s in c['name'] for s in ['two_instances','scene_member','forged_membership','physical_restore'])],
 'N11-08-A2':[c['name'] for c in mapping['addedCases'] if any(s in c['name'] for s in ['behavior_enabled','failed_tick','binding_grants','dormant_object'])],
 'N11-08-A3':['upper-native-scope-01.json','upper-audit-after-02/sources-result.json',gates['layers'],bound['result']]}
inputs['scripts/engine-product/layered/accept-upper.py']=sha(__file__)
write_new(out/'inputs.json',inputs);write_new(out/'full-rust-test-mapping.json',fullmap)
write_new(out/'cost.json',dict(scope='One ordinary sample per mode; no causal performance or N08 qualification.',rows=cost))
write_new(out/'failure-baselines.json',dict(status='PASS_BASELINE_PRESERVED',gates=gate_rows,rust=gates['rust'],originalFailures=failed(oldrust),actualFailures=failed(rust),scopedSignatures=signature_rows,guest=dict(path=gates['guest'],frozenSdkSha256=frozen_sdk,historicalExpectedSha256=expected,currentSdkSha256=sha(ROOT/'sdk/game-sdk/game-sdk.d.ts'),qualification='Pre-existing stale SDK digest; remaining cases blocked by original full Rust failures.'),qualification='Full gates remain FAIL; original assertions and ignored cases preserved.'))
write_new(out/'acceptance.json',dict(task='N11-08',status='PASS_MIGRATION_WITH_EXISTING_FAILURES',originalAssertions=14421,actualAssertions=14455,originalTestIdentities=1027,actualScopedCases=1035,addedCases=mapping['addedCases'],fullRustOriginalCases=1623,fullRustActualCases=1631,criticalCriteria=critical,retiredPaths=scope['removed'],registeredPackages=27,boundaryControls=72,remainingPlayerPlatformDebt=0,ordinaryChecksPerMode=51,phasesWithOrdinaryTwoHostChecks=2,newCapabilityVertical=bound['result'],N11_09='NOT_STARTED_UNCHANGED',N08_09='UNCHANGED',C11_A1='UNCHANGED'))
print(out)
