"""N11-11 source-bound acceptance; preserve all original failures and case multiplicity."""
import argparse,json,re,zipfile
from pathlib import Path
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args();b='artifacts/engine-product/N11/';out=ROOT/(b+'application-acceptance-'+a.attempt);out.mkdir(exist_ok=False);inputs={}
def read(path):
 q=ROOT/path;inputs[path]=sha(q);return json.loads(q.read_bytes())
def hashes(values):
 for path,h in values.items():assert sha(ROOT/path)==h,path
def logs(result,directory=None):
 lines=[]
 for r in result['runs']:
  q=ROOT/r['log'] if 'log'in r else ROOT/directory/(r['package']+'.log')
  if 'logSha256'in r:assert sha(q)==r['logSha256']
  inputs[q.relative_to(ROOT).as_posix()]=sha(q);lines.append(q.read_text(encoding='utf8').replace('\r\n','\n'))
 return '\n'.join(lines)
current=native_sources();host=host_sources();gates=read(b+'application-gate-paths-01.json');prior=read(b+'views-gate-paths-01.json')
f=read(b+'application-before-02/freeze.json');assert sha(ROOT/b/'application-before-02/source.zip')==f['sourceZipSha256'];inputs[b+'application-before-02/source.zip']=f['sourceZipSha256'];z=zipfile.ZipFile(ROOT/b/'application-before-02/source.zip')
assert read(b+'application-before-02/native.json')==read(b+'build-ordinary-views-final-01/binding.json')['sources'];assert read(b+'application-before-02/host.json')==host
scope=read(b+'application-native-scope-01.json');assert scope['status']=='PASS' and scope['native']==current and scope['host']==host and scope['externalDependenciesUnchanged'];assert len(scope['removed'])==31 and all(not (ROOT/p).exists() for p in scope['removed'])
assert all(p.startswith(('crates/player/','crates/engine-application/')) or p in ['Cargo.toml','Cargo.lock'] for p in scope['added']+scope['changed'])
buildpath=b+'build-ordinary-application-final-01/';build=read(buildpath+'binding.json');assert build['sources']==current and build['terminal']==dict(exit=0,sourcesUnchanged=True,mismatches=[]);assert sha(ROOT/buildpath/build['executable'])==build['sha256']
compiled=[]
for line in (ROOT/buildpath/'build.log').read_text(encoding='utf8').splitlines():
 try:r=json.loads(line)
 except ValueError:continue
 if r.get('reason')=='compiler-artifact' and r['target']['name'] in ['ai_game_application','ai_game_presentation','ai_game_rendering']:
  assert 'inspection' not in r['features'];compiled.append(dict(name=r['target']['name'],features=r['features']))
assert len(compiled)==3
au=b+'application-audit-final-01/';audit=read(au+'sources-result.json');mapping=read(au+'tests-result.json');case_map=read(au+'test-mapping.json')
assert audit['status']==mapping['status']=='PASS' and audit['originalAssertions']==14481 and audit['actualAssertions']==14499
assert read(au+'sources.json')==current and mapping['originalCases']==1506 and mapping['actualCases']==1508 and len(mapping['addedCases'])==2
assert not mapping['missingCases'] and not mapping['statusChanges'] and mapping['duplicatedOriginalContainerExecutions']==0
added={c['name'] for c in mapping['addedCases']};assert added=={'session::tests::cancellation_is_idempotent_and_retirement_joins_after_prior_domain_failure','session::tests::missing_worker_and_failed_join_do_not_reopen_terminal_application'}
scoped=read(b+'tests-application-final-01/result.json');assert scoped['sourcesUnchanged'] and read(b+'tests-application-final-01/sources.json')==current
assert sum(c['status']=='FAILED' for r in scoped['runs'] for c in r['cases'])==3
signatures=read(b+'storage-failure-signatures-01.json')['rows'];oldlogs=logs(read(b+'tests-application-before-01/result.json'),b+'tests-application-before-01');newlogs=logs(scoped,b+'tests-application-final-01')
for row in signatures:assert row['signature'] in oldlogs and row['signature'] in newlogs
# Preserve every original full-Rust execution, including cases migrated to Application.
rust=read(gates['rust']);oldrust=read(prior['rust']);assert not rust['changedInputs'] and len(rust['runs'])==12 and all(r['exit'] in (0,101) and not r.get('error') for r in rust['runs']);hashes(rust['hashes'])
remaining={(i,c['name']):c for i,r in enumerate(rust['runs']) for c in r['cases']};assert len(remaining)==sum(len(r['cases']) for r in rust['runs'])
renames={r['before']['name']:r['after'] for r in case_map if r['before']['package']=='ai-game-player' and 'src\\main.rs'in r['before']['target']};fullmap=[]
for i,r in enumerate(oldrust['runs']):
 for c in r['cases']:
  index=i;name=c['name']
  if i==1:
   row=renames[name];name=row['name'];index=11 if row['package']=='ai-game-application' else 1
  n=remaining.pop((index,name));assert n['status']==c['status'],(c,n);fullmap.append(dict(beforeRun=i,afterRun=index,before=c,after=n,sameStatus=True))
assert len(fullmap)==1632 and len(remaining)==2 and all(c['status']=='ok' and name in added for (i,name),c in remaining.items())
failed=lambda d:sorted(c['name'] for r in d['runs'] for c in r['cases'] if c['status']=='FAILED')
assert len(failed(oldrust))==len(failed(rust))==4
oldfull=logs(oldrust);newfull=logs(rust)
for row in signatures:assert row['signature'] in oldfull and row['signature'] in newfull
static='crates/servers/rendering/src/gpu_wgpu/tests/static_resource_tests.rs';sig='panicked at '+static.replace('/','\\')+':282:80:\ncalled `Result::unwrap()` on an `Err` value: NotPresent';assert sig in oldfull and sig in newfull and oldrust['hashes'][static]==sha(ROOT/static)
gate_rows=[]
for key in ['guard','composition','world','guest','compiler','host','contracts','presentation']:
 old=read(prior[key]);new=read(gates[key]);assert not new['changedInputs'];hashes(new['hashes'])
 assert [(c['id'],c['status']) for c in old['cases']]==[(c['id'],c['status']) for c in new['cases']],key
 for before,after in zip(old['cases'],new['cases'],strict=True):
  if before['status']=='FAIL':
   payload=lambda error:re.sub(r'(r10-native-immutable-projection-v1[\\/])run-[A-Za-z0-9_-]+',r'\1run-<evidence>',re.split(r'\n\s+at ',error)[0])
   assert payload(before['error'])==payload(after['error']),(key,before['error'],after['error'])
 gate_rows.append(dict(gate=key,before=prior[key],after=gates[key],sameCaseStatuses=True,sameAssertionMessages=True,actualStatuses=[c['status'] for c in new['cases']]))
layer=read(gates['layers']);oldlayer=read(prior['layers']);assert layer['status']=='PASS';d=layer['cases'][0]['details'];assert d['registeredPackages']==29 and d['legacyModuleDebts']==0 and len(layer['cases'][1]['details'])>=92;hashes(d['serverAndSystemSources'])
for row in oldlayer['cases'][1]['details']:assert row in layer['cases'][1]['details'],row
# Every implementation slice uses actual release Player and Studio; terminal sources
# match that slice's binary and all original 51 business checks remain unchanged.
for name,label,expected in [('application-slice1-analysis-01','application-slice1-01',None),('application-final-analysis-01','application-final-01',current)]:
 ordinary=read(b+'ordinary/'+name+'.json');phasebuild=read(b+'build-ordinary-'+label+'/binding.json');assert ordinary['status']=='PASS' and len(ordinary['rows'])==2
 if expected is not None:assert phasebuild['sources']==expected
 for row in ordinary['rows']:
  assert len(row['checks'])==51 and all(row['checks'].values()) and row['residentAfterBytes']==0
  t=read(b+'ordinary/run-'+row['label']+'-terminal.json');assert t['nativeAfter']==phasebuild['sources'] and t['hostAfter']==host and t['sourcesUnchanged'] and t['processesRetired'] and not t['timedOut'] and t['exit']==0
verticals=[]
for attempt in ['slice1-02','final-01']:
 path=b+'application-lifecycle-'+attempt+'/result.json';v=read(path);assert v['status']=='PASS_ORDINARY_LIFECYCLE' and v['sourcesUnchanged'] and v['binaryUnchanged'] and v['processRetired'] and not v['forcedCleanup'];assert v['headless']['exit']==0 and v['headless']['backend']=='game-runtime' and v['headless']['tick']==3;hashes(v['hashes']);assert any(e['op']=='step' for e in v['events']) and v['events'][-1]['op']=='close';verticals.append(path)
# Retain the intermediate test-feature and ordinary-fixture admission failures.
initial=read(b+'tests-application-slice1-01/result.json');assert initial['sourcesUnchanged'] and initial['runs'][0]['cases']==[] and initial['runs'][0]['exit']==101
first=read(b+'application-lifecycle-slice1-01/result.json');assert first['status']=='FAIL' and 'NATIVE_PLAYER_BUDGET_UNSUPPORTED'in first['error'];assert not first['forcedCleanup']
cost=[];priorordinary=read(b+'ordinary/views-final-analysis-01.json');ordinary=read(b+'ordinary/application-final-analysis-01.json')
for before,after in zip(priorordinary['rows'],ordinary['rows'],strict=True):
 assert before['method']==after['method'];keys=['adapter','geometry','activeIntervalMs','acceptedToAppliedMs','load'];cost.append(dict(mode=after['method'],sameDeviceGeometry=all(before[k]==after[k] for k in ['adapter','geometry']),before={k:before[k] for k in keys},after={k:after[k] for k in keys}))
write_new(out/'full-rust-test-mapping.json',fullmap)
write_new(out/'failure-baselines.json',dict(status='PASS_BASELINE_PRESERVED',gates=gate_rows,originalFailures=failed(oldrust),actualFailures=failed(rust),sameFailurePayloads=True,resolvedMigrationAttempts=[b+'tests-application-slice1-01/result.json',b+'application-lifecycle-slice1-01/result.json'],qualification='Original Rust/architecture gates remain FAIL. No assertion, ignore or existing failure was weakened.'))
write_new(out/'cost.json',dict(scope='One ordinary sample per host; no causal speedup or stable-frame-rate qualification.',rows=cost,structural=['GameSession contains no WorldRuntime/RenderScene/mixer or ordinary Tick payload forwarding','ExecutionOwner retains one Runtime and existing domain projections','Storage Context and control ports use static dispatch; BoundWork adds only PhantomData','No new thread, queue, JSON encoding or full-world copy on the ordinary Tick path','Cold replacement may retain one already-budgeted deferred repair DTO until install or retirement'],allocatorCalls='Not sampled; existing budget/cache/conversion tests and ordinary resource retirement retained.'))
critical={'N11-11-A1':verticals+[b+'ordinary/application-final-analysis-01.json','shared source-bound Application for Player, Studio and explicit headless observation'], 'N11-11-A2':sorted(added)+['replacement::tests::local_install_failure_and_retirement_discard_repair_and_reject_late_result','original prepare cancellation, real worker join and terminal output-failure tests preserved'], 'N11-11-A3':[b+'application-native-scope-01.json',gates['layers'],au+'assertions.json','31 retired paths, no old NativePlayer implementation or lifecycle fields in GameHost']}
inputs['scripts/engine-product/layered/accept-application.py']=sha(__file__);write_new(out/'inputs.json',inputs)
write_new(out/'acceptance.json',dict(task='N11-11',status='PASS_MIGRATION_WITH_EXISTING_FAILURES',originalAssertions=14481,actualAssertions=14499,originalTestIdentities=1506,actualScopedCases=1508,addedCases=mapping['addedCases'],fullRustOriginalCases=1632,fullRustActualCases=1634,criticalCriteria=critical,retiredPaths=scope['removed'],registeredPackages=29,boundaryControls=len(layer['cases'][1]['details']),ordinaryChecksPerMode=51,phasesWithOrdinaryTwoHostChecks=2,ordinaryFeatures=compiled,ordinaryLifecycle=verticals,N11_12='NOT_STARTED',N08_09='UNCHANGED',C11_A1='UNCHANGED'))
print('PASS_MIGRATION_WITH_EXISTING_FAILURES',out)
