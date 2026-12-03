"""N11-09 source-bound ownership migration acceptance. Old gate failures stay failures."""
import argparse,collections,json,re,zipfile,hashlib
from pathlib import Path
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args()
b='artifacts/engine-product/N11/';out=ROOT/(b+'views-acceptance-'+a.attempt);out.mkdir(exist_ok=False);inputs={}
def read(path):
 path=ROOT/path;inputs[path.relative_to(ROOT).as_posix()]=sha(path);return json.loads(path.read_bytes())
def hashes(values):
 for path,h in values.items():assert sha(ROOT/path)==h,path
def logs(result,directory=None):
 parts=[]
 for r in result['runs']:
  path=ROOT/r['log'] if 'log' in r else ROOT/directory/(r['package']+'.log')
  if 'logSha256' in r:assert sha(path)==r['logSha256']
  inputs[path.relative_to(ROOT).as_posix()]=sha(path);parts.append(path.read_text(encoding='utf8').replace('\r\n','\n'))
 return '\n'.join(parts)
current=native_sources();host=host_sources();gates=read(b+'views-gate-paths-01.json')
freeze=read(b+'views-before-01/freeze.json');assert sha(ROOT/b/'views-before-01/source.zip')==freeze['sourceZipSha256'];inputs[b+'views-before-01/source.zip']=freeze['sourceZipSha256']
z=zipfile.ZipFile(ROOT/b/'views-before-01/source.zip')
assert read(b+'views-before-01/native.json')==read(b+'build-ordinary-upper-final-01/binding.json')['sources']
assert read(b+'views-before-01/host.json')==host
scope=read(b+'views-native-scope-01.json');assert scope['status']=='PASS' and scope['native']==current and scope['host']==host and scope['externalDependenciesUnchanged']
assert len(scope['removed'])==41 and all(not (ROOT/p).exists() for p in scope['removed'])
assert all(p.startswith(('crates/player/','crates/engine-presentation/')) or p in ['Cargo.toml','Cargo.lock','crates/servers/rendering/src/visual/draw.rs','crates/engine-interaction/src/ui.rs'] for p in scope['changed']+scope['added'])
render='crates/servers/rendering/src/visual/draw.rs';assert (ROOT/render).read_text(encoding='utf8').replace('pub use wgpu::FilterMode;\n','')==z.read(render).decode().replace('\r\n','\n')
interaction='crates/engine-interaction/src/ui.rs';addition='    /// Opaque owner/version identity for matching presentation receipts, never authority to forge geometry.\n    pub fn identity(&self) -> (u64,u64) { (self.owner,self.version) }\n';assert (ROOT/interaction).read_text(encoding='utf8').replace(addition,'')==z.read(interaction).decode().replace('\r\n','\n')
build=read(b+'build-ordinary-views-final-01/binding.json');assert build['sources']==current and build['terminal']==dict(exit=0,sourcesUnchanged=True,mismatches=[])
assert sha(ROOT/b/'build-ordinary-views-final-01'/build['executable'])==build['sha256']
compiled=[]
for line in (ROOT/b/'build-ordinary-views-final-01/build.log').read_text(encoding='utf8').splitlines():
 try:r=json.loads(line)
 except ValueError:continue
 if r.get('reason')=='compiler-artifact' and r['target']['name'] in ('ai_game_presentation','ai_game_rendering'):
  assert 'inspection' not in r['features'];compiled.append(dict(name=r['target']['name'],features=r['features']))
assert len(compiled)==2
au=b+'views-audit-final-01/';audit=read(au+'sources-result.json');mapping=read(au+'tests-result.json');case_map=read(au+'test-mapping.json')
assert audit['status']==mapping['status']=='PASS' and audit['originalAssertions']==14455 and audit['actualAssertions']==14481
assert read(au+'sources.json')==current and mapping['originalCases']==1106 and mapping['actualCases']==1107 and len(mapping['addedCases'])==1
assert not mapping['missingCases'] and not mapping['statusChanges'] and mapping['duplicatedOriginalContainerExecutions']==0
added=mapping['addedCases'][0];assert added['status']=='ok' and added['name'].endswith('two_views_share_one_world_commit_and_gpu_present_independently')
scoped=read(b+'tests-views-slice2-02/result.json');assert scoped['sourcesUnchanged'] and read(b+'tests-views-slice2-02/sources.json')==current
assert sum(c['status']=='FAILED' for r in scoped['runs'] for c in r['cases'])==1
oldlogs=logs(read(b+'tests-views-before-01/result.json'),b+'tests-views-before-01');newlogs=logs(scoped,b+'tests-views-slice2-02')
signatures=read(b+'storage-failure-signatures-01.json')['rows'];assert signatures[0]['signature'] in oldlogs and signatures[0]['signature'] in newlogs
# Two Views use the ordinary View/UI/Server implementation and one real World worker.
start=(ROOT/b/'tests-views-slice2-02/method.json').stat().st_mtime;end=(ROOT/b/'tests-views-slice2-02/result.json').stat().st_mtime
receipts=[p for p in (ROOT/b/'views-device').glob('*/receipt.json') if start<=p.stat().st_mtime<=end];assert len(receipts)==1,receipts
vertical_path=receipts[0].relative_to(ROOT).as_posix();vertical=read(vertical_path);assert vertical['status']=='PASS' and vertical['worlds']==vertical['ticksAdvanced']==1 and vertical['sharedCapture']
assert [v['viewport'] for v in vertical['views']]==[[640,360],[480,270]] and [v['scale'] for v in vertical['views']]==[1,1.5]
assert vertical['staleView']=='NATIVE_UI_VIEW_OWNER' and vertical['staleDisplayedVersion']=='NATIVE_UI_VIEW_ORDER'
for p in receipts[0].parent.glob('*.png'):inputs[p.relative_to(ROOT).as_posix()]=sha(p)
# Original full Rust identities may move from Player to Presentation, never disappear.
rust=read(gates['rust']);oldrust=read('artifacts/r10-architecture/rust-regression/run-fTI0GL/result.json')
assert not rust['changedInputs'] and len(rust['runs'])==11 and all(r['exit'] in (0,101) and not r.get('error') for r in rust['runs']);hashes(rust['hashes'])
remaining={(i,c['name']):c for i,r in enumerate(rust['runs']) for c in r['cases']};assert len(remaining)==sum(len(r['cases']) for r in rust['runs'])
renames={r['before']['name']:r['after'] for r in case_map if r['before']['package']=='ai-game-player'};fullmap=[]
for i,r in enumerate(oldrust['runs']):
 for c in r['cases']:
  index=i;name=c['name']
  if i==1:
   row=renames[name];name=row['name'];index=10 if row['package']=='ai-game-presentation' else 1
  n=remaining.pop((index,name));assert n['status']==c['status'],(c,n);fullmap.append(dict(beforeRun=i,afterRun=index,before=c,after=n,sameStatus=True))
assert len(fullmap)==1631 and len(remaining)==1 and all(c['status']=='ok' and name==added['name'] for (i,name),c in remaining.items())
assert all(any(c['name']==name and c['status']=='ok' for r in rust['runs'] for c in r['cases']) for name in ['execution::tests::stale_ui_session_target_and_live_disabled_state_reject_only_input_not_session','native_player_dispatch::tests::scheduled_ui_stale_batch_has_cancelled_receipts_and_keeps_session_running'])
failed=lambda d:sorted(c['name'] for r in d['runs'] for c in r['cases'] if c['status']=='FAILED')
assert failed(oldrust)==failed(rust) and len(failed(rust))==4
old_full=logs(oldrust);new_full=logs(rust)
for row in signatures:assert row['signature'] in old_full and row['signature'] in new_full,row
static='crates/servers/rendering/src/gpu_wgpu/tests/static_resource_tests.rs';sig='panicked at '+static.replace('/','\\')+':282:80:\ncalled `Result::unwrap()` on an `Err` value: NotPresent';assert sig in old_full and sig in new_full and oldrust['hashes'][static]==sha(ROOT/static)
prior_gates={'guard':'P68-01/run-3n6atV','composition':'P67-03/run-TAlvqb','world':'P67-01/run-xuPuRt','guest':'P67-02/run-1ibFjf','compiler':'P65-03/run-RqPF7X','host':'P66-01/run-3EQBNI','contracts':'P65-02/run-XhKxOC'}
gate_rows=[]
for key,rel in prior_gates.items():
 old=read('artifacts/r10-architecture/'+rel+'/result.json');new=read(gates[key]);assert not new['changedInputs'];hashes(new['hashes'])
 assert [(c['id'],c['status']) for c in old['cases']]==[(c['id'],c['status']) for c in new['cases']],key
 for before,after in zip(old['cases'],new['cases'],strict=True):
  if before['status']=='FAIL':assert re.split(r'\n\s+at ',before['error'])[0]==re.split(r'\n\s+at ',after['error'])[0],key
 gate_rows.append(dict(gate=key,before=rel,after=gates[key],sameCaseStatuses=True,sameAssertionMessages=True,actualStatuses=[c['status'] for c in new['cases']]))
# TS Presentation gate is unchanged; preserve its own actual result and failures.
presentation=read(gates['presentation']);assert not presentation['changedInputs'];hashes(presentation['hashes'])
for path,h in presentation['hashes'].items():
 if path.startswith(('studio/','scripts/')):assert path in z.namelist() and hashlib.sha256(z.read(path)).hexdigest()==h,path
oldpresentation=read('artifacts/r10-architecture/P66-02/run-oGuaie/result.json')
assert [(c['id'],c['status']) for c in presentation['cases']]==[(c['id'],c['status']) for c in oldpresentation['cases']]
for index,markers in [(1,['Voice components require','Audio components require their explicit supported audio selection.']),(2,['PASS immutable projection reuse and isolation','0 !== 1'])]:
 assert all(marker in presentation['cases'][index]['error'] and marker in oldpresentation['cases'][index]['error'] for marker in markers)
for path in ['artifacts/r10-architecture/immutable-baseline-reproduction/check.ts','artifacts/r10-architecture/immutable-baseline-reproduction/session.ts','artifacts/r10-architecture/immutable-baseline-reproduction/world.ts']:
 assert presentation['hashes'][path]==oldpresentation['hashes'][path]
layer=read(gates['layers']);assert layer['status']=='PASS';d=layer['cases'][0]['details'];assert d['registeredPackages']==28 and d['legacyModuleDebts']==0 and len(layer['cases'][1]['details'])==82;hashes(d['serverAndSystemSources'])
# Both implementation slices must run real release Player and Studio paths.
cost=[]
for name,label,expected in [('views-slice1-analysis-01','views-slice1-01',None),('views-final-analysis-01','views-final-01',current)]:
 ordinary=read(b+'ordinary/'+name+'.json');phasebuild=read(b+'build-ordinary-'+label+'/binding.json');assert ordinary['status']=='PASS' and len(ordinary['rows'])==2
 if expected is not None:assert phasebuild['sources']==expected
 for row in ordinary['rows']:
  assert len(row['checks'])==51 and all(row['checks'].values()) and row['residentAfterBytes']==0
  t=read(b+'ordinary/run-'+row['label']+'-terminal.json');assert t['nativeAfter']==phasebuild['sources'] and t['hostAfter']==host and t['sourcesUnchanged'] and t['processesRetired'] and not t['timedOut'] and t['exit']==0
phase1=read(b+'views-audit-slice1-02/tests-result.json');assert phase1['status']=='PASS' and phase1['originalCases']==phase1['actualCases']==1106
prior=read(b+'ordinary/upper-analysis-01.json');ordinary=read(b+'ordinary/views-final-analysis-01.json')
for before,after in zip(prior['rows'],ordinary['rows'],strict=True):
 assert before['method']==after['method'];keys=['adapter','geometry','activeIntervalMs','acceptedToAppliedMs','load']
 cost.append(dict(mode=after['method'],sameDeviceGeometry=all(before[k]==after[k] for k in ['adapter','geometry']),before={k:before[k] for k in keys},after={k:after[k] for k in keys}))
critical={'N11-09-A1':[added['name'],'actual View state in GameHost','execution::tests::stale_ui_session_target_and_live_disabled_state_reject_only_input_not_session','native_player_dispatch::tests::scheduled_ui_stale_batch_has_cancelled_receipts_and_keeps_session_running','ordinary dual-host replay'],'N11-09-A2':['all original assertion and test mappings','shared capture unchanged after World tick','reliable UI retained after visual publish','original full/incremental oracle and bounded delivery tests'],'N11-09-A3':[b+'views-native-scope-01.json',gates['layers'],'no Platform driver/World/Guest dependency in Presentation','existing conversion units/cycles/cache charge instrumentation','Arc sharing and result-age receipt; ordinary replay costs remain observational']}
inputs['scripts/engine-product/layered/accept-views.py']=sha(__file__)
write_new(out/'full-rust-test-mapping.json',fullmap)
write_new(out/'failure-baselines.json',dict(status='PASS_BASELINE_PRESERVED',gates=gate_rows,originalFailures=failed(oldrust),actualFailures=failed(rust),sameFailurePayloads=True,presentation=dict(path=gates['presentation'],actualStatuses=[c['status'] for c in presentation['cases']],unchangedTsGateSources=True),qualification='Existing full Rust and architecture gates remain FAIL; no original assertion or ignored case removed.'))
write_new(out/'cost.json',dict(scope='One ordinary sample per host, not a causal speedup or N08/C11 qualification. Fixed View header excludes heap allocations; capture age sampled at test teardown excludes physical display visibility.',rows=cost,viewFixedBytes=vertical['viewFixedBytes'],sharedCapture=vertical['sharedCapture'],resultAgeMicros=vertical['resultAgeMicros'],localChangeEvidence=['projection::cache::tests::unchanged_input_reuses_rows_and_changed_state_revalidates','projection::cache::tests::moving_mesh_reuses_static_conversion_matches_cold_and_revalidates_affine','ui::styled::tests::retained_window_paint_reuses_warm_frames_and_invalidates_only_changed_member'],allocatorCalls='Not sampled; retained byte budgets and reference sharing preserved, no global allocator-count claim'))
write_new(out/'inputs.json',inputs)
write_new(out/'acceptance.json',dict(task='N11-09',status='PASS_MIGRATION_WITH_EXISTING_FAILURES',originalAssertions=14455,actualAssertions=14481,originalTestIdentities=1106,actualScopedCases=1107,addedCases=mapping['addedCases'],fullRustOriginalCases=1631,fullRustActualCases=1632,criticalCriteria=critical,retiredPaths=scope['removed'],registeredPackages=28,boundaryControls=82,ordinaryChecksPerMode=51,phasesWithOrdinaryTwoHostChecks=2,ordinaryFeatures=compiled,twoViewVertical=vertical_path,N11_11='NOT_STARTED',N08_09='UNCHANGED',C11_A1='UNCHANGED'))
print('PASS_MIGRATION_WITH_EXISTING_FAILURES',out)
