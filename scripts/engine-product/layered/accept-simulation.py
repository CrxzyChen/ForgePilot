"""Accept the real N11-03 migration while keeping existing failures open."""
import argparse,json,zipfile,re
from pathlib import Path
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--layers',required=True);p.add_argument('--source-guard',required=True);p.add_argument('--after-rust',required=True);p.add_argument('--composition',required=True);a=p.parse_args()
assert a.attempt and all(c.islower() or c.isdigit() or c=='-' for c in a.attempt)
out=ROOT/('artifacts/engine-product/N11/simulation-acceptance-'+a.attempt);out.mkdir(exist_ok=False)
refs={
 'beforeRust':'artifacts/r10-architecture/rust-regression/run-PMkYW7/result.json',
 'afterRust':a.after_rust,'composition':a.composition,
 'beforeCompositionC1':'artifacts/engine-product/N11/simulation-composition-before-01/result.json',
 'afterCompositionC1':'artifacts/engine-product/N11/simulation-composition-after-01/result.json',
 'beforeScoped':'artifacts/engine-product/N11/tests-platform-02/result.json',
 'tests':'artifacts/engine-product/N11/tests-simulation-02/result.json',
 'sourceAudit':'artifacts/engine-product/N11/simulation-source-audit-03/result.json',
 'beforeReplay':'artifacts/engine-product/N11/simulation-replay-before-04/result.json',
 'afterReplay':'artifacts/engine-product/N11/simulation-replay-after-01/result.json',
 'runtimeBuild':'artifacts/engine-product/N11/build-runtime-simulation-02/binding.json',
 'playerBuild':'artifacts/engine-product/N11/build-ordinary-simulation-02/binding.json',
 'layers':a.layers,'sourceGuard':a.source_guard,
 'ordinary':'artifacts/engine-product/N11/ordinary/simulation-analysis-01.json',
 'beforeOrdinary':'artifacts/engine-product/N11/ordinary/platform-analysis-01.json',
 'registry':'artifacts/engine-product/N11/simulation-registry-01.json',
}
read=lambda path:json.loads((ROOT/path).read_bytes())
d={k:read(v) for k,v in refs.items()};current=native_sources();host=host_sources()
write_new(out/'sources.json',current)
for key in ['runtimeBuild','playerBuild']:
 assert d[key]['sources']==current
 assert d[key]['terminal']=={'exit':0,'sourcesUnchanged':True,'mismatches':[]}
 assert sha(ROOT/Path(refs[key]).parent/d[key]['executable'])==d[key]['sha256']
for key in ['tests','sourceAudit']:
 assert read(str(Path(refs[key]).parent/'sources.json'))==current
assert d['sourceAudit']['status']=='PASS' and d['sourceAudit']['unchangedServerAlgorithmAndTestTokens']
assert d['tests']['sourcesUnchanged'] and not d['tests']['mismatches']
assert read('artifacts/engine-product/N11/tests-platform-02/sources.json')==read('artifacts/engine-product/N11/simulation-before-01/native-sources.json')
expected={
 'ai-game-runtime':{'native_execution::tests::execution_observation_preserves_receipts_and_terminal_cancellation','session::tests::restore_definition::retained_definition_restores_only_saved_instances_and_releases_last_owner'},
 'ai-game-player':{'native_player::persistence::physics_tests::selected_player_motion_observation_is_optional_source_scoped_and_strict'},
}
runs=d['tests']['runs'];by={r['package']:r for r in runs}
assert set(by)=={'ai-game-physics','ai-game-navigation','ai-game-animation','ai-game-world','ai-game-runtime','ai-game-interaction','ai-game-player'}
for run in runs:
 assert {c['name'] for c in run['cases'] if c['status']=='FAILED'}==expected.get(run['package'],set())
 assert run['exit']==(101 if run['package'] in expected else 0)
 assert len(run['cases'])==sum(s['passed']+s['failed']+s['ignored'] for s in run['summaries'])
 assert all(s['filtered']==s['measured']==0 for s in run['summaries'])
 assert sha(ROOT/Path(refs['tests']).parent/(run['package']+'.log'))==run['logSha256']
failureDetails=[]
for package,names in expected.items():
 def signatures(folder):
  text=(ROOT/folder/(package+'.log')).read_text(encoding='utf8')
  result={}
  for m in re.finditer(r'^---- (.+) stdout ----\n([\s\S]*?)(?=^---- |^failures:|^test result:|\Z)',text,re.M):
   # Only process/thread identity and source location are excluded; retain the
   # original assertion and full expected/actual values.
   lines=[line for line in m[2].splitlines() if line.strip() and not line.startswith(('thread ', 'note: run with `RUST_BACKTRACE'))]
   result[m[1]]=lines
  return result
 before=signatures(Path(refs['beforeScoped']).parent);after=signatures(Path(refs['tests']).parent)
 for name in names:
  assert before[name]==after[name],(package,name)
  failureDetails.append({'package':package,'name':name,'unchangedAssertionFailure':after[name]})
write_new(out/'known-failure-comparison.json',failureDetails)
moduleMoves={
 'physics_tick':'physics','navigation_tick':'navigation','animation_clock':'animation','audio_control':'audio',
 **{n:n for n in ['systems','activity','navigation_binding','terrain','physics_character','physics_lifecycle','physics_motion','physics_prefab','physics_query','physics_root_motion','physics_checkpoint']},
}
def nameAfter(name):
 for before,after in moduleMoves.items():
  prefix='native_execution::'+before+'::'
  if name.startswith(prefix):return 'systems::'+('' if before=='systems' else after+'::')+name[len(prefix):]
 return name
def identity(case,name=None):return (case['target'].replace('\\','/').split(' (target/')[0],name or case['name'])
coverage=[]
for old in d['beforeScoped']['runs']:
 if old['package'] not in by:continue
 actual={identity(c):c for c in by[old['package']]['cases']}
 assert len(actual)==len(by[old['package']]['cases'])
 for c in old['cases']:
  new=actual.pop(identity(c,nameAfter(c['name'])))
  assert new['status']==c['status'],(old['package'],c,new)
  coverage.append({'package':old['package'],'before':c,'after':new})
 assert not actual,old['package']
write_new(out/'original-test-coverage.json',coverage)
# Registry path rebasing is the only Cargo metadata change. External versions,
# features and the original navigation dev-only physics fixture are identical.
for change in d['registry']['changes']:
 before=change['before'];after=change['after']
 assert before['name']==after['name']
 def withoutPaths(record):
  return sorted([json.dumps({k:v for k,v in dep.items() if k!='path'},sort_keys=True) for dep in record['dependencies']])
 assert withoutPaths(before)==withoutPaths(after)
assert d['layers']['status']=='PASS'
layer=d['layers']['cases'][0]['details'];assert layer['registeredPackages']==21
assert len(d['layers']['cases'][1]['details'])==25
for path,digest in layer['serverAndSystemSources'].items():assert sha(ROOT/path)==digest
for path in layer['retiredPaths']:assert not (ROOT/path).exists()
assert d['sourceGuard']['status']=='FAIL' and not d['sourceGuard']['changedInputs']
failures=[c for c in d['sourceGuard']['cases'] if c['status']=='FAIL']
assert len(failures)==1 and 'Missing control dependency: studio/workspace/changesets/preview-executor.ts -> studio/workspace/changesets/process-profile.ts' in failures[0]['error']
assert d['afterRust']['status']=='FAIL' and not d['afterRust']['changedInputs']
assert all(not r.get('error') for r in d['afterRust']['runs'])
initialRust=read('artifacts/r10-architecture/rust-regression/run-jawE2O/result.json')
originalFailures={c['name'] for r in initialRust['runs'] for c in r['cases'] if c['status']=='FAILED'}
fullFailures={c['name'] for r in d['afterRust']['runs'] for c in r['cases'] if c['status']=='FAILED'}
assert fullFailures and fullFailures<=originalFailures
assert not d['composition']['changedInputs']
composition={c['id']:c for c in d['composition']['cases']}
assert len(composition)==4 and all(c['status']=='FAIL' for c in composition.values())
for key in ['beforeCompositionC1','afterCompositionC1']:assert d[key]['status']=='FAIL'
signature=lambda error:error.split('\n    at ')[0]
assert signature(d['beforeCompositionC1']['error'])==signature(d['afterCompositionC1']['error'])==signature(composition['P67-03-C1']['error'])
beforeC1=read(str(Path(refs['beforeCompositionC1']).parent/'method.json'))
afterC1=read(str(Path(refs['afterCompositionC1']).parent/'method.json'))
assert beforeC1['originalBodySha256']==afterC1['originalBodySha256']
assert afterC1['runtimeSha256']==d['runtimeBuild']['sha256'] and afterC1['playerSha256']==d['playerBuild']['sha256']
assert beforeC1['runtimeSha256']==read('artifacts/engine-product/N11/simulation-before-01/runtime-binding.json')['sha256']
assert beforeC1['playerSha256']==read('artifacts/engine-product/N11/build-ordinary-platform-01/binding.json')['sha256']
for name in ['P67-03-C2','P67-03-C3']:
 assert 'verifiedRustRegression' in composition[name]['error'] and "'FAIL' !== 'PASS'" in composition[name]['error']
assert 'process-profile.ts' in composition['P67-03-C4']['error'] and 'ERR_MODULE_NOT_FOUND' in composition['P67-03-C4']['error']
beforeHost=read('artifacts/engine-product/N11/simulation-before-01/host-sources.json')
assert 'studio/workspace/changesets/process-profile.ts' not in beforeHost and not (ROOT/'studio/workspace/changesets/process-profile.ts').exists()
assert sha(ROOT/'studio/workspace/changesets/preview-task.ts')==beforeHost['studio/workspace/changesets/preview-task.ts']
write_new(out/'composition-failure-comparison.json',{'status':'BASELINE_FAILURES_REPRODUCED','C1':signature(d['beforeCompositionC1']['error']),'C1Scope':beforeC1['scope'],'C2_C3':'Original full Rust gate remains FAIL','C4':'Missing process-profile.ts and its consumer source are unchanged from the frozen baseline.'})
replayKeys=['seed','ticks','restoredTicks','initial','continued','replayed','checkpoint120','checkpoint180','fullSaveData','componentOnlyPhysicsSave']
for name in ['beforeReplay','afterReplay']:assert d[name]['status']=='PASS'
for key in replayKeys:assert d['beforeReplay'][key]==d['afterReplay'][key],key
beforeMethod=read(str(Path(refs['beforeReplay']).parent/'method.json'))
afterMethod=read(str(Path(refs['afterReplay']).parent/'method.json'))
for key in ['hostInputs','bundleSha256','scriptSha256','root']:assert beforeMethod[key]==afterMethod[key],key
for path,digest in afterMethod['hostInputs'].items():assert sha(ROOT/path)==digest
assert afterMethod['exeSha256']==d['runtimeBuild']['sha256'] and afterMethod['decoderSha256']==d['playerBuild']['sha256']
assert d['runtimeBuild']['buildProfile']==read('artifacts/engine-product/N11/simulation-before-01/runtime-binding.json')['buildProfile']=='dev'
write_new(out/'replay-comparison.json',{'status':'PASS','compared':replayKeys,'ticks':180,'restoredTicks':60,'scope':'Complete Tick receipts and full ordinary physics save data equal across bound before/after builds; component-only physics save still rejects.'})
assert d['ordinary']['status']=='PASS' and not d['ordinary']['failures'] and len(d['ordinary']['rows'])==2
comparison=[]
for before,after in zip(d['beforeOrdinary']['rows'],d['ordinary']['rows']):
 assert after['status']=='PASS' and len(after['checks'])==51 and all(after['checks'].values())
 for key in ['geometry','adapter','tier','residentBeforeBytes']:assert before[key]==after[key],key
 assert after['residentAfterBytes']==0 and not after['truncated'] and after['auditLost']==0
 binding=read('artifacts/engine-product/N11/ordinary/run-'+after['label']+'-sources.json')
 assert binding['nativeBefore']==current and binding['hostBefore']==host
 comparison.append({'before':before['label'],'after':after['label'],**{k:{'before':before[k],'after':after[k]} for k in ['intervalMs','activeIntervalMs','matchedReplayAcceptedToAppliedMs','load','residentBeforeBytes','residentAfterBytes','aboveBudget','saveIo']}})
write_new(out/'ordinary-comparison.json',{'rows':comparison,'scope':'One sequential run per host with same fixture, quality, adapter and recording method. Includes tails; no causal speedup or stable-rate qualification.'})
oldSources=read('artifacts/engine-product/N11/simulation-before-01/native-sources.json')
delta=[{'path':p,'before':oldSources.get(p),'after':current.get(p)} for p in sorted(oldSources.keys()|current.keys()) if oldSources.get(p)!=current.get(p)]
write_new(out/'native-delta.json',delta)
with zipfile.ZipFile(out/'changed-sources.zip','x',compression=zipfile.ZIP_DEFLATED) as z:
 for f in delta:
  if f['after']:z.write(ROOT/f['path'],f['path'])
 for pth in ['docs/development/contracts/N11-03-SIMULATION-SYSTEMS.md','docs/development/contracts/N11-LAYER-BOUNDARIES.json','docs/development/ENGINE-PLAN.json',*[str(p.relative_to(ROOT)) for p in (ROOT/'scripts/engine-product/layered').glob('*') if p.is_file()]]:z.write(ROOT/pth,pth)
summaries=[s for r in runs for s in r['summaries']]
report={'version':'n11-simulation-acceptance/1','task':'N11-03','status':'PASS_MIGRATION_SLICE_WITH_EXISTING_FAILURES',
 'criteria':[{'id':'N11-03-A'+str(i),'status':'PASS'} for i in range(1,4)],
 'evidence':{k:{'path':v,'sha256':sha(ROOT/v)} for k,v in refs.items()},
 'tests':{k:sum(s[k] for s in summaries) for k in ['passed','failed','ignored','measured','filtered']},
 'priorScopedCasesAccounted':len(coverage),'sourceAudit':d['sourceAudit'],
 'actualPackages':21,'dependencyNegativeControls':25,'retiredPaths':layer['retiredPaths'],
 'ordinary':{'hosts':2,'checksPerHost':51,'sourceUnchanged':True},
 'knownFailures':{'rust':{k:sorted(v) for k,v in expected.items()},'fullRust':sorted(fullFailures),'sourceGuard':failures[0]['error'].splitlines()[0],
 'composition':[{'id':c['id'],'error':c.get('error')} for c in d['composition']['cases'] if c['status']=='FAIL'],
 'baseline':'Original five baseline failures remain recorded. Pool and mapping tests pass in this run with the required artifact-directory override recorded. Original ignored/GPU failures and untested devices remain outside this slice.'},
 'qualification':{'fullEngineRegression':'FAIL','simulationMigration':'PASS_SCOPED','performance':'NOT_QUALIFIED','deviceMatrix':'NOT_RUN','physicalInput':'NOT_RUN','audibility':'NOT_RUN','longDuration':'NOT_RUN'},
 'remaining':'Player animation content/model caches and GPU ownership remain N11-04/M14 and N11-05/M11; N11-08 owns further Runtime transaction encapsulation.',
 'artifacts':{p.name:sha(p) for p in out.iterdir() if p.is_file()},'scriptSha256':sha(__file__)}
write_new(out/'acceptance.json',report)
print(json.dumps({'out':str(out),'status':report['status'],'tests':report['tests'],'criteria':report['criteria']}))
