"""Source-bound Storage migration acceptance; original failures remain failures."""
from pathlib import Path
import argparse,json,collections
from sources import ROOT,native_sources,host_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt')
for name in ['rust','guard','composition','world','layers']:p.add_argument('--'+name,required=True)
a=p.parse_args();out=ROOT/('artifacts/engine-product/N11/storage-acceptance-'+a.attempt);out.mkdir(exist_ok=False);inputs={}
def read(path):
 path=ROOT/path;inputs[str(path.relative_to(ROOT)).replace('\\','/')]=sha(path);return json.loads(path.read_bytes())
base='artifacts/engine-product/N11/';current=native_sources();frozen=read(base+'storage-before-01/native.json')
assert frozen==read(base+'build-ordinary-audio-01/binding.json')['sources']
assert host_sources()==read(base+'storage-before-01/host.json')
build=read(base+'build-ordinary-storage-01/binding.json');assert build['sources']==current and build['terminal']==dict(exit=0,sourcesUnchanged=True,mismatches=[])
assert sha(ROOT/base/'build-ordinary-storage-01'/build['executable'])==build['sha256']
audit=read(base+'storage-audit-02/sources-result.json');mapping=read(base+'storage-audit-02/tests-result.json')
assert audit['status']==mapping['status']=='PASS' and audit['originalAssertions']==audit['actualAssertions']==14421
assert read(base+'storage-audit-02/sources.json')==current
assert mapping['originalCases']==958 and mapping['actualCases']==941 and mapping['duplicatedOriginalContainerExecutions']==17
assert not mapping['addedCases'] and not mapping['missingCases'] and not mapping['statusChanges']
assert len(audit['retiredPaths'])==18 and all(not (ROOT/path).exists() for path in audit['retiredPaths'])
algorithms=read(base+'storage-algorithms-01/result.json');assert algorithms['status']=='PASS' and len(algorithms['functions'])==38
for path,value in algorithms['sourceHashes'].items():assert sha(ROOT/path)==value
scoped=read(base+'tests-storage-after-01/result.json');assert scoped['sourcesUnchanged'] and read(base+'tests-storage-after-01/sources.json')==current
assert read(base+'storage-failure-signatures-01.json')['status']=='PASS_ORIGINAL_FAILURES_PRESERVED'
layer=read(a.layers);assert layer['status']=='PASS';details=layer['cases'][0]['details']
assert details['registeredPackages']==27 and details['legacyModuleDebts']==0 and len(layer['cases'][1]['details'])==69
for path,value in details['serverAndSystemSources'].items():assert sha(ROOT/path)==value
ordinary=read(base+'ordinary/storage-analysis-01.json');assert ordinary['status']=='PASS' and len(ordinary['rows'])==2
prior=read(base+'ordinary/audio-analysis-01.json');cost=[]
for before,after in zip(prior['rows'],ordinary['rows'],strict=True):
 assert len(after['checks'])==51 and all(after['checks'].values()) and after['residentAfterBytes']==0
 terminal=read(base+'ordinary/run-'+after['label']+'-terminal.json');assert terminal['nativeAfter']==current and terminal['sourcesUnchanged'] and terminal['processesRetired'] and not terminal['timedOut']
 cost.append({'mode':after['method'],'before':{k:before[k] for k in ['activeIntervalMs','acceptedToAppliedMs','matchedReplayAcceptedToAppliedMs','load']},'after':{k:after[k] for k in ['activeIntervalMs','acceptedToAppliedMs','matchedReplayAcceptedToAppliedMs','load']}})
rust=read(a.rust);oldrust=read('artifacts/r10-architecture/rust-regression/run-bVGUQe/result.json');assert not rust['changedInputs'] and len(rust['runs'])==10
assert all(r['exit'] in (0,101) and not r.get('error') for r in rust['runs'])
assert all(sha(ROOT/path)==value for path,value in rust['hashes'].items())
variance=read(base+'audio-existing-nondeterminism-01.json')
fullmap=[];remaining={(i,c['name']):c for i,r in enumerate(rust['runs']) for c in r['cases']}
for i,r in enumerate(oldrust['runs']):
 for c in r['cases']:
  name=c['name'];target=i if i<8 else i+1
  if i==1:
   if name.startswith('storage::files::'):target=8;name=name.replace('storage::files::','container::',1)
   else:name=name.replace('storage::','persistence::',1)
  n=remaining.pop((target,name));same=c['status']==n['status']
  allowed=(not same and name.split('::')[-1]==variance['case'] and c['status']=='ok' and n['status']=='FAILED')
  assert same or allowed,(c,n)
  fullmap.append({'beforeRun':i,'afterRun':target,'before':c,'after':n,'sameStatus':same,'originalNondeterminism':allowed})
assert not remaining,remaining
failed=lambda d:sorted(c['name'].split('::')[-1] for r in d['runs'] for c in r['cases'] if c['status']=='FAILED')
known=failed(oldrust);actual=failed(rust);assert len(known)==4
assert set(known).issubset(actual) and not (set(actual)-set(known)-{variance['case']})
markers=read(base+'text-failure-baselines-01.json');gates=[]
for key,oldpath in [('guard','artifacts/r10-architecture/P68-01/run-8pxprF/result.json'),('composition','artifacts/r10-architecture/P67-03/run-1638To/result.json'),('world','artifacts/r10-architecture/P67-01/run-bsWfin/result.json')]:
 old=read(oldpath);new=read(getattr(a,key));assert not new['changedInputs']
 assert all(sha(ROOT/path)==value for path,value in new['hashes'].items())
 assert [(c['id'],c['status']) for c in old['cases']]==[(c['id'],c['status']) for c in new['cases']]
 rules=next(r['preservedFailureMarkers'] for r in markers['gates'] if r['gate']==key)
 for case,values in rules.items():
  before=next(c for c in old['cases'] if c['id']==case);after=next(c for c in new['cases'] if c['id']==case)
  assert all(v in json.dumps(before,ensure_ascii=False) and v in json.dumps(after,ensure_ascii=False) for v in values)
 gates.append(dict(gate=key,before=oldpath,after=getattr(a,key),sameCaseStatuses=True,preservedFailureMarkers=rules))
critical={
 'N11-10-A1':['async_save_preserves_same_slot_write_write_load_order','async_save_sdk_receipt_arrives_after_io_and_is_applied_once','async_save_cancel_before_admission_and_after_io_admission_preserves_real_outcome','async_save_completion_cannot_enter_another_session_or_revision','partial_sync_and_publication_failure_keep_previous_generation','corrupt_files_are_rejected_without_rewrite','replacement_faults_preserve_original_and_report_cleanup'],
 'N11-10-A2':['native_player_physics_save_restores_solver_and_presentation','native_player_save_restores_state_and_presentation','async_replacement_storage_panic_reports_failure_and_preserves_old_world','async_save_reports_durable_result_after_failed_tick_and_only_explicit_load_recovers','local_install_failure_and_retirement_discard_repair_and_reject_late_result','replacement_prepared_candidate_cannot_install_after_cancellation'],
 'N11-10-A3':['invalid_wrappers_and_history_leave_live_session_unchanged_and_runtime_error_first','wrapper_round_trip_preserves_trigger_affines_and_legacy_empty_saves','history_save_frontier_precedes_later_movement_without_blocking_simulation_or_io','replacement_completion_rejects_changed_session_revision_tick_and_source_before_install'],
}
case_rows=[c for r in scoped['runs'] for c in r['cases']]
for names in critical.values():
 for name in names:assert any(c['name'].split('::')[-1]==name and c['status']=='ok' for c in case_rows),name
write_new(out/'inputs.json',inputs);write_new(out/'full-rust-test-mapping.json',fullmap)
write_new(out/'cost.json',dict(scope='One ordinary sample per mode; no causal performance or N08 qualification.',rows=cost))
write_new(out/'failure-baselines.json',dict(status='PASS_BASELINE_PRESERVED',gates=gates,rust=a.rust,originalFailures=known,actualFailures=actual,qualification='Full gates remain FAIL; original assertions/ignored unchanged.'))
write_new(out/'acceptance.json',dict(task='N11-10',requestedLabel='N11-08',status='PASS_MIGRATION_WITH_EXISTING_FAILURES',originalAssertions=14421,actualAssertions=14421,productionBodiesPreserved=38,originalTestIdentities=958,actualScopedCases=941,duplicateOriginalContainerTargetAliases=17,fullRustOriginalCases=len(fullmap),criticalCriteria=critical,retiredPaths=audit['retiredPaths'],registeredPackages=27,boundaryControls=69,remainingPlayerPlatformDebt=0,ordinaryChecksPerMode=51,N11_08='NOT_STARTED_UNCHANGED',N11_09='NOT_STARTED_UNCHANGED',N08_09='UNCHANGED',C11_A1='UNCHANGED'))
print(out)
