"""Accept only the N11-02 migration slice; preserve failed gates and device cases."""
from pathlib import Path
import argparse,json,zipfile
from sources import ROOT,native_sources,host_sources,sha,write_new

p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args()
assert a.attempt and all(c.islower() or c.isdigit() or c=='-' for c in a.attempt)
out=ROOT/'artifacts/engine-product/N11'/('platform-acceptance-'+a.attempt)
out.mkdir(parents=True,exist_ok=False)
refs={
 'baseline':'artifacts/engine-product/N11/baseline-20261111/acceptance.json',
 'baselineRust':'artifacts/r10-architecture/rust-regression/run-jawE2O/result.json',
 'baselineOrdinary':'artifacts/engine-product/N11/ordinary/baseline-analysis-02.json',
 'tests':'artifacts/engine-product/N11/tests-platform-02/result.json',
 'device':'artifacts/engine-product/N11/platform-device-02/result.json',
 'baselineDevice':'artifacts/engine-product/N11/platform-device-supplement-01/result.json',
 'baselineDerived':'artifacts/engine-product/N11/platform-device-supplement-02/result.json',
 'layers':'artifacts/engine-product/N11/boundaries-ca1hCG/result.json',
 'sourceGuard':'artifacts/r10-architecture/P68-01/run-l4MNUw/result.json',
 'build':'artifacts/engine-product/N11/build-ordinary-platform-01/binding.json',
 'ordinary':'artifacts/engine-product/N11/ordinary/platform-analysis-01.json',
}
read=lambda path:json.loads((ROOT/path).read_bytes())
data={name:read(path) for name,path in refs.items()}
current=native_sources();write_new(out/'sources.json',current)
assert current==data['build']['sources']
assert data['build']['terminal']=={'exit':0,'sourcesUnchanged':True,'mismatches':[]}
assert sha(ROOT/refs['build'].replace('binding.json','player.exe'))==data['build']['sha256']
for name in ['tests','device']:
 assert data[name]['sourcesUnchanged'] and not data[name]['mismatches']
 assert read(str(Path(refs[name]).parent/'sources.json'))==current
assert data['device']['fixtureRestored']
expected_failures={
 'ai-game-runtime':{'native_execution::tests::execution_observation_preserves_receipts_and_terminal_cancellation','session::tests::restore_definition::retained_definition_restores_only_saved_instances_and_releases_last_owner'},
 'ai-game-player':{'native_player::persistence::physics_tests::selected_player_motion_observation_is_optional_source_scoped_and_strict'},
}
tests=data['tests']['runs']
assert {r['package'] for r in tests}=={'ai-game-platform-api','ai-game-platform-drivers','ai-game-platform-wait','ai-game-player','ai-game-runtime','ai-game-world','ai-game-interaction'}
for run in tests:
 assert {c['name'] for c in run['cases'] if c['status']=='FAILED'}==expected_failures.get(run['package'],set())
 assert run['exit']==(101 if run['package'] in expected_failures else 0)
 assert len(run['cases'])==sum(s['passed']+s['failed']+s['ignored'] for s in run['summaries'])
 assert all(s['filtered']==s['measured']==0 for s in run['summaries'])
 log=ROOT/Path(refs['tests']).parent/(run['package']+'.log')
 assert sha(log)==run['logSha256']
old=data['baselineRust']['runs'][1]['cases']
player=next(r for r in tests if r['package']=='ai-game-player')
main=[c for c in player['cases'] if 'unittests src/main.rs ' in c['target'].replace('\\','/')]
drivers=next(r for r in tests if r['package']=='ai-game-platform-drivers')['cases']
coverage=[]
for case in old:
 moved=case['name'].startswith('platform::graphics::')
 name=case['name'].removeprefix('platform::') if moved else case['name']
 actual=[c for c in (drivers if moved else main) if c['name']==name]
 assert len(actual)==1,case['name']
 assert case['status']!='ok' or actual[0]['status']=='ok',case['name']
 coverage.append({'original':case['name'],'originalStatus':case['status'],'current':actual[0],'moved':moved})
assert len(coverage)==1066 and sum(c['moved'] for c in coverage)==9
write_new(out/'original-player-coverage.json',coverage)
device=data['device'];assert len(device['runs'])==5
assert [r['status'] for r in device['runs']]==['PASS','PASS','PASS','FAIL','PASS']
assert device['details']['focusedCpuRecovery']['status']=='PASS'
assert device['details']['focusedCpuRecovery']['publishedCpuVersionRetained']
assert device['details']['focusedCpuRecovery']['sourceReads']==1
assert [g['generation'] for g in device['details']['device']['generations']]==[1,2,3,4]
assert device['details']['pool']['active']==device['details']['pool']['queued']==0
assert data['baselineDevice']['sourcesUnchanged']
assert [r['exit'] for r in data['baselineDevice']['runs']]==[101,101]
assert data['baselineDerived']['exit']==101
with zipfile.ZipFile(ROOT/'artifacts/engine-product/N11/baseline-20261111/source.zip') as archive:
 path='crates/player/src/animation_selected_residency_test.rs'
 original=archive.read(path).decode('utf8').replace('\r\n','\n')
 actual=(ROOT/path).read_text(encoding='utf8')
 start='fn selected_residency_cadence_validation_generation_release_budget_and_device()'
 end='// Extend the original device case:'
 assert original[original.index(start):original.index(end)]==actual[actual.index(start):actual.index(end)]
 assert archive.read('crates/player/src/animation_upload_test.rs')==(ROOT/'crates/player/src/animation_upload_test.rs').read_bytes()
for log in ['artifacts/engine-product/N11/platform-device-02/3.log','artifacts/engine-product/N11/platform-device-supplement-01/baseline-original/run.log']:
 text=(ROOT/log).read_text(encoding='utf8');assert 'left: 1' in text and 'right: 2' in text
assert data['layers']['status']=='PASS'
layer=data['layers']['cases'][0]['details'];assert layer['registeredPackages']==21
assert len(data['layers']['cases'][1]['details'])==18
for path in layer['retiredPaths']:assert not (ROOT/path).exists(),path
assert data['sourceGuard']['status']=='FAIL' and not data['sourceGuard']['changedInputs']
failed=[c for c in data['sourceGuard']['cases'] if c['status']=='FAIL']
assert len(failed)==1 and 'Missing control dependency: studio/workspace/changesets/preview-executor.ts -> studio/workspace/changesets/process-profile.ts' in failed[0]['error']
ordinary=data['ordinary'];assert ordinary['status']=='PASS' and not ordinary['failures']
assert len(ordinary['rows'])==2
comparison=[]
for baseline,candidate in zip(data['baselineOrdinary']['rows'],ordinary['rows']):
 assert candidate['status']=='PASS' and len(candidate['checks'])==51 and all(candidate['checks'].values())
 assert candidate['geometry']==baseline['geometry'] and candidate['adapter']==baseline['adapter'] and candidate['tier']==baseline['tier']
 assert candidate['residentBeforeBytes']==baseline['residentBeforeBytes'] and candidate['residentAfterBytes']==0
 assert not candidate['truncated'] and candidate['auditLost']==0
 bound=read('artifacts/engine-product/N11/ordinary/run-'+candidate['label']+'-sources.json')
 assert bound['nativeBefore']==current and bound['hostBefore']==host_sources()
 comparison.append({'before':baseline['label'],'after':candidate['label'],
  **{k:{'baseline':baseline[k],'candidate':candidate[k]} for k in ['intervalMs','activeIntervalMs','matchedReplayAcceptedToAppliedMs','load','residentBeforeBytes','residentAfterBytes','aboveBudget','saveIo']}})
write_new(out/'ordinary-comparison.json',{'rows':comparison,'scope':'Same fixture/quality/replay/recording method and adapter. One sequential run per host; distributions are observations, not causal speedup or stable-rate qualification.'})
old_sources=read('artifacts/engine-product/N11/baseline-20261111/native-sources.json')
changed=[{'path':path,'before':old_sources.get(path),'after':current.get(path)} for path in sorted(old_sources.keys()|current.keys()) if old_sources.get(path)!=current.get(path)]
write_new(out/'native-delta.json',{'files':changed,'embeddedInputScope':'Three fonts/license omitted by initial collector are established by baseline embedded-input-audit.json; listed here as collector additions, not invented content changes.'})
with zipfile.ZipFile(out/'changed-sources.zip','x',compression=zipfile.ZIP_DEFLATED) as z:
 for item in changed:
  if item['after']:z.write(ROOT/item['path'],item['path'])
 for path in ['docs/development/contracts/N11-02-PLATFORM-EXTRACTION.md','docs/development/contracts/N11-LAYER-BOUNDARIES.json','docs/development/ENGINE-PLAN.json',*[str(p.relative_to(ROOT)) for p in (ROOT/'scripts/engine-product/layered').glob('*') if p.is_file()]]:
  z.write(ROOT/path,path)
summaries=[s for r in tests for s in r['summaries']]
report={'version':'n11-platform-acceptance/1','task':'N11-02','status':'PASS_MIGRATION_SLICE_WITH_EXISTING_FAILURES',
 'criteria':[{'id':'N11-02-A'+str(i),'status':'PASS'} for i in range(1,4)],
 'evidence':{name:{'path':path,'sha256':sha(ROOT/path)} for name,path in refs.items()},
 'actualPackages':21,'dependencyNegativeControls':18,'retiredPaths':layer['retiredPaths'],
 'tests':{k:sum(s[k] for s in summaries) for k in ['passed','failed','ignored','measured','filtered']},
 'originalPlayerCasesAccounted':len(coverage),'originalGraphicsTestsMoved':9,
 'ordinary':{'hosts':2,'checksPerHost':51,'sourceUnchanged':True},
 'knownFailures':{'fullRust':expected_failures and {k:sorted(v) for k,v in expected_failures.items()},'sourceGuard':failed[0]['error'].splitlines()[0],
  'explicitIgnored':['selected_residency_cadence_validation_generation_release_budget_and_device: same reads 1 vs 2 before device-recovery section on baseline/current','animation_upload_actual_selected_calls_parity_hold_failure_and_device: same warm-upload assertion at line 181 on baseline/current'],
  'originalSuite':'Original baseline 5 failures retained. Pool test and mapping-release test pass in this full run; no assertion removed. Required artifact-directory override is recorded.'},
 'qualification':{'fullEngineRegression':'FAIL','platformMigration':'PASS_SCOPED','physicalHardwareLoss':'NOT_RUN','deviceMatrix':'NOT_RUN','physicalInput':'NOT_RUN','audibility':'NOT_RUN','completeResourceFirstFrame':'NOT_CAPTURED','stable60HzOr240FPS':'NOT_QUALIFIED','longDuration':'NOT_RUN'},
 'scope':'M16/M17/M19/M20 actual Windows paths and neutral audio endpoint metadata only; full Audio Driver remains N11-07. Existing failures stay open; no blanket target-engine acceptance.',
 'artifacts':{p.name:sha(p) for p in out.iterdir() if p.is_file()},'scriptSha256':sha(__file__)}
write_new(out/'acceptance.json',report)
print(json.dumps({'out':str(out),'status':report['status'],'tests':report['tests'],'criteria':report['criteria']}))
