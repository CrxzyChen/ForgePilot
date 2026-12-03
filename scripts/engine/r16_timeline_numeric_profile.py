"""Current-source, mixed-DPI Studio memory subprofile for the v2 adapter."""
import importlib.util,json
from pathlib import Path
from r16_raw_profile_evaluator import coherent_peaks,evaluate_groups,load_policy,require,summarize
ROOT=Path(__file__).resolve().parents[2]
CONTRACT=ROOT/'docs/testing/R16-TIMELINE-PROFILE-ADMISSION-v1.json'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def build_profile(bindings):
 contract=read(CONTRACT);audit_path=ROOT/contract['audit'];policy_path=ROOT/contract['policy'];hashes={}
 def bind(p,expected=None):
  p=Path(p).resolve();h=bindings.actual(p);require(h is not None,'Missing profile input: '+str(p))
  require(expected is None or h==expected,'Changed profile input: '+str(p));hashes[str(p)]=h;return p
 bind(CONTRACT);bind(audit_path,contract['auditSha256']);bind(policy_path,contract['policySha256'])
 policy=load_policy(policy_path,contract['policySha256']);audit=read(audit_path)
 require(audit['identity']=='r16-bounded-timeline-audit/1' and audit['status']=='PASS_CURRENT_THREE_SAMPLED_WINDOWS','Wrong selected timeline audit')
 require(audit['summary']['parents']==3 and audit['summary']['cycles']==117 and audit['summary']['frames']==14040,'Incomplete original workload')
 for p,h in audit['hashes'].items():bind(p,h)
 matrix_path=bind(audit['matrix'],contract['matrixSha256']);matrix=read(matrix_path)
 require(matrix['status']=='PASS_THREE_SAMPLED_WINDOWS' and not matrix['changedInputs'] and not matrix['notRunRepetitions'] and matrix['environmentStable'],'Incomplete current matrix')
 require([w['repetition'] for w in matrix['windows']]==[1,2,3],'Missing or reordered independent windows')
 for p in [Path(__file__),ROOT/'scripts/engine/r16_raw_profile_evaluator.py']:bind(p)
 observer_path=ROOT/'scripts/engine/observe-r16-owned-memory-timeline-v3.py';bind(observer_path)
 spec=importlib.util.spec_from_file_location('timeline_profile_observer',observer_path);observer=importlib.util.module_from_spec(spec);spec.loader.exec_module(observer)
 windows=[];groups=[];failures=[];identities=set();cycles_total=0;samples_total=0
 for w in matrix['windows']:
  root=Path(w['directory']);launch=w['launch'];identity=(launch['pid'],launch['birth'])
  require(identity not in identities,'Repeated parent identity');identities.add(identity)
  require(w['status']=='PASS_SAMPLED_WINDOW' and not w['failure'] and launch['terminalExitCode']==launch['exitCode']==0,'Failed workload window')
  cycles=read(bind(root/'cycles.json'));timeline=read(bind(w['timeline']));raw_path=bind(root/'timeline/samples.jsonl')
  summary=observer.Summary(*identity);snapshots=[];first=last=None
  with raw_path.open(encoding='utf-8') as stream:
   for line in stream:
    r=json.loads(line);summary.add(r);first=r if first is None else first;last=r
    require(r['kind'] in ['regular','final'] and r['sample']['status']=='MEASURED','Unavailable sample or skipped slot')
    obs=r['sample']['observation'];require((obs['rootPid'],obs['rootBirth'])==identity,'Wrong raw root identity')
    require(obs['rssBytes']==sum(p['rssBytes'] for p in obs['processes']) and obs['privateBytes']==sum(p['privateBytes'] for p in obs['processes']),'Invalid current process sum')
    snapshots.append({'ordinal':len(snapshots),'processes':[{'pid':p['pid'],'birth':p['birthFileTime100ns'],'rssMiB':p['rssBytes']/1048576,'privateCommitMiB':p['privateBytes']/1048576} for p in obs['processes']]})
  coverage=summary.result('EXPLICIT_STOP')
  require(coverage['coverage']=='COMPLETE_SAMPLED_WINDOW','Incomplete scheduled coverage')
  for k,v in coverage.items():require(timeline[k]==v,'Changed timeline summary: '+k)
  require(first['endedNs']==launch['firstSampleEndedNs']<launch['resumeBeforeNs'] and last['kind']=='final' and launch['resultObservedNs']<last['startedNs']<last['endedNs']<launch['exitObservedNs'],'Incomplete startup/retirement coverage')
  current=coherent_peaks(snapshots,'Full root PID+birth-owned process tree at each verified100ms snapshot')
  values=[b['observedSumRssMiB'] for b in current['boundaries']];peak=summarize('R16.studioViewportPeakRssMiB',values,policy)
  require(peak['selected']==timeline['sampledTreeRssPeak']['bytes']/1048576==current['peakObservedSumMiB'],'Wrong coherent peak')
  if peak['verdict']=='FAIL':failures.append({'group':f"Studio-mixed-DPI-run-{w['repetition']}",'metric':peak['metric']})
  require(len(cycles)==39 and [c['cycle'] for c in cycles]==list(range(39)),'Missing lifecycle rows')
  for i,c in enumerate(cycles):require(c['dpi']==[1,1.5,2][i%3] and c['liveTransitionDpi']==[1,1.5,2][(i+1)%3],'Changed DPI schedule')
  for dpi in [1,1.5,2]:
   warm=[c for c in cycles[:9] if c['liveTransitionDpi']==dpi][-1]
   measured=[c for c in cycles[9:] if c['liveTransitionDpi']==dpi];all_dpi=[c for c in cycles if c['liveTransitionDpi']==dpi]
   require(len(measured)==10 and len(all_dpi)==13,'Incomplete DPI group')
   growth=[(c['afterCloseTree']['rssBytes']-warm['afterCloseTree']['rssBytes'])/1048576 for c in measured]
   groups.append({'id':f"Studio-final-DPI-{dpi}-run-{w['repetition']}",'host':'Studio EngineViewport mixed lifecycle','dpi':dpi,'repetition':w['repetition'],'observation':True,'series':{'R16.closeMaxMs':[c['closeMs'] for c in all_dpi],'R16.postCycleRssGrowthMiB':growth}})
  work=read(bind(root/'workbench-result.json'));require(work['status']=='PASS' and not work['errors'],'Original workload failure')
  resources=read(bind(root/'resource-audit.json'));require(resources['observedResourceAndWorkChecks']=='PASS' and not resources['failures'],'Original retirement/work checks failed')
  windows.append({'repetition':w['repetition'],'parent':{'pid':identity[0],'birth':identity[1]},'dpiScope':{'kind':'MIXED_DPI_WINDOW','schedule':[1,1.5,2],'liveTransitionAfterFrame':60},'coverage':coverage,'peak':peak,'coherentProcessMetrics':current,'versions':work['versions'],'cycleGrouping':{'close':'All39 cycles;13 perfinalDPI','growth':'Fixed9 warmup retained;30 measured;10 perfinalDPI; baseline lastwarmup withmatchingfinalDPI'},'trendVerdict':'REVIEW_REQUIRED','trendSource':str(root/'resource-audit.json'),'qualification':'INCOMPLETE'})
  samples_total+=len(snapshots);cycles_total+=len(cycles)
 require(samples_total==audit['summary']['completeTimelineSamples'] and cycles_total==117,'Incomplete full matrix numeric coverage')
 numeric=evaluate_groups(groups,policy,contract['remaining']);failures.extend(numeric['numericFailures'])
 environment=read(bind(matrix_path.parent/'environment-before.json'));require(environment==read(bind(matrix_path.parent/'environment-after.json')),'Changed reference environment')
 return {'identity':'r16-current-timeline-numeric-profile/1','status':'CURRENT_SCOPED_MEMORY_PROFILE','scope':'CURRENT_STUDIO_MIXED_LIFECYCLE_MEMORY_ONLY','acceptancePolicy':{'identity':policy['identity'],'sha256':contract['policySha256']},'selectedAudit':{'path':str(audit_path),'sha256':contract['auditSha256']},'matrix':str(matrix_path),'sourceCurrency':'ALL_DECLARED_MEASURED_BINDINGS_MATCH','environment':environment,'windows':windows,'cycleNumericGroups':numeric,'numericFailures':failures,'diagnosticAlerts':numeric['diagnosticAlerts'],'summary':{'independentParents':3,'cycles':117,'timelineSamples':samples_total,'fixedDpiGroups':9,'closeSamples':117,'growthSamples':90,'maximumSampledTreeRssMiB':max(w['peak']['selected'] for w in windows)},'gaps':contract['remaining'],'hashes':hashes,'qualification':'INCOMPLETE','formalAdmission':False,'limits':'Mixed-DPI peak covers all original warmup and measured time slots. Per-DPI cycle groups do not imply fixed-DPI whole-window measurements. Numeric/profile fragments do not replace whole original case coverage. Finite sampling is a method limitation, not an extra acceptance blocker.'}
