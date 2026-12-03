"""N11-12 overall audit. Report cost increases and missing qualification explicitly."""
from pathlib import Path
import argparse,json,zipfile,tomllib
from sources import ROOT,sha,write_new,native_sources,host_sources
p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args();b='artifacts/engine-product/N11/';out=ROOT/b/('final-acceptance-'+a.attempt);out.mkdir(exist_ok=False);pins={}
def read(path):
 pins[path]=sha(ROOT/path);return json.loads((ROOT/path).read_bytes())
def same_inputs(path,except_paths=()):
 for p,h in read(path).items():
  if p not in except_paths:assert sha(ROOT/p)==h,p
n=native_sources();h=host_sources();assert n==read(b+'final-before-01/native.json') and h==read(b+'final-before-01/host.json')
f=read(b+'final-before-01/freeze.json');assert sha(ROOT/b/'final-before-01/source.zip')==f['sourceZipSha256']
last=read(b+'application-acceptance-02/acceptance.json');same_inputs(b+'application-acceptance-02/inputs.json');assert last['status']=='PASS_MIGRATION_WITH_EXISTING_FAILURES'
owner=read(b+'final-ownership-04/result.json');modules=read(b+'final-ownership-04/modules.json');retired=read(b+'final-ownership-04/retired.json');corrections=read(b+'final-ownership-04/plan-path-corrections.json');assert owner['modules']==len(modules)==21 and owner['registeredPackages']==29 and len(retired)==500 and len(corrections)==16
for r in modules:
 assert r['productionConsumerReferences'] and r['declarations']
 for p,hsh in r['sourceHashes'].items():assert sha(ROOT/p)==hsh,p
for path in retired:assert not (ROOT/path).exists(),path
same_inputs(b+'final-ownership-04/inputs.json')
old=read(b+'baseline-20261111/native-sources.json');z=zipfile.ZipFile(ROOT/b/'baseline-20261111/source.zip');old_lock=tomllib.loads(z.read('Cargo.lock').decode());now_lock=tomllib.loads((ROOT/'Cargo.lock').read_text(encoding='utf8'));assert [v for v in old_lock['package'] if 'source'in v]==[v for v in now_lock['package'] if 'source'in v]
gates=read(b+'application-gate-paths-01.json');gate_rows=[]
for name,path in gates.items():
 j=read(path);assert not j.get('changedInputs')
 for p,hsh in j.get('hashes',{}).items():assert sha(ROOT/p)==hsh,p
 gate_rows.append(dict(name=name,path=path,status=j['status'],cases=[{'id':c.get('id'),'status':c['status'],'error':c.get('error')} for c in j.get('cases',[])],reusedBecause='Every gate input remains byte-identical; no implementation changed during N11-12.'))
rust=read(gates['rust']);cases=[c for r in rust['runs'] for c in r['cases']];fail=[c for c in cases if c['status']=='FAILED'];ignored=[c for c in cases if c['status'].startswith('ignored')];assert len(cases)==1634 and len(fail)==4 and len(ignored)==219 and sum(c['status']=='ok' for c in cases)==1411
ordinary=[];diagnostics=[];matrix={};metrics=[]
for diagnostic in [False,True]:
 for mode in ['player','studio']:
  for pair in ([1] if diagnostic else [2,3]):
   for variant in ['baseline','final']:
    label=f'overall-diagnostic-{variant}-{mode}-02' if diagnostic else f'overall-{variant}-{mode}-{pair:02}'
    report=read(b+'ordinary/'+label+'-analysis.json');assert report['status']=='PASS' and len(report['rows'])==1
    row=report['rows'][0];assert len(row['checks'])==51 and all(row['checks'].values()) and row['residentAfterBytes']==0
    terminal=read(b+'ordinary/run-'+label+'-terminal.json');bound=read(b+'ordinary/run-'+label+'-sources.json');assert terminal['exit']==0 and not terminal['timedOut'] and terminal['sourcesUnchanged'] and terminal['processesRetired'] and terminal['nativeAfter']==n and terminal['hostAfter']==h
    assert bound['nativeBefore']==n and bound['hostBefore']==h and bound['variant']==variant
    for p,hsh in bound['fixedInputs'].items():assert sha(p)==hsh,p
    assert bound['executableSources']==(old if variant=='baseline' else n)
    costpath=b+'final-cost-'+label+'-01/';cost=read(costpath+'result.json');same_inputs(costpath+'inputs.json')
    assert cost['status']=='MEASURED_SOURCE_BOUND_PHASE_COSTS' and cost['trackedPayloadAfterRetirement']==0 and all(cost['retirement'].values())
    assert cost['diagnostic']==('tails' if diagnostic else 'off') and cost['gpuPassProfile']=='off'
    record=dict(label=label,variant=variant,mode=mode,pair=pair,businessChecks=51,cost=costpath+'result.json',secondaryClock=cost['secondaryCpuClockCheck'],sourceBinding=b+'ordinary/run-'+label+'-sources.json')
    if diagnostic:
     dpath=b+'final-diagnostic-'+label+'-01/';d=read(dpath+'result.json');same_inputs(dpath+'inputs.json');assert d['status']=='PASS_EXACT_PRESENTATION_JOIN';record['diagnostic']=dpath+'result.json';record['retainedDetailPhases']=d['phases'];diagnostics.append(record)
    else:ordinary.append(record)
    matrix[(diagnostic,mode,pair,variant)]=cost
def collect(value,path=''):
 values={}
 if isinstance(value,dict):
  for k,v in value.items():
   if k in ['count','presentations','firstPresentation','lastPresentation','rangeSeconds','decisionPointer','scope','boundary','status']:continue
   if isinstance(v,(dict,list)):values.update(collect(v,path+'/'+k))
   elif isinstance(v,(int,float)) and not isinstance(v,bool):values[path+'/'+k]=v
 return values
comparisons=[]
for diagnostic in [False,True]:
 for mode in ['player','studio']:
  for pair in ([1] if diagnostic else [2,3]):
   before=matrix[(diagnostic,mode,pair,'baseline')];after=matrix[(diagnostic,mode,pair,'final')]
   for k in ['adapter','geometry','surface','method']:assert before[k]==after[k],(diagnostic,mode,pair,k)
   row=[]
   for group in ['startup','allActive','phases','semanticInput','load','saveIo','wholeRunLogicalCounters']:
    left=collect(before[group]);right=collect(after[group]);assert left.keys()==right.keys(),(group,left.keys()^right.keys())
    for key,v in left.items():
     actual=right[key];record=dict(group=group,metric=key,baseline=v,final=actual,delta=actual-v,status='FAIL_OBSERVED_INCREASE' if actual>v else 'NO_INCREASE_OBSERVED');row.append(record)
   comparisons.append(dict(mode=mode,pair=pair,diagnostic=diagnostic,sameActualHardwareGeometrySurfaceAndMethod=True,metrics=row,increases=sum(r['status']=='FAIL_OBSERVED_INCREASE' for r in row),scope='Per-pair observation, not causal attribution or significance; raw work totals may scale with frames. Diagnostic pairs are separate from ordinary.'))
vertical=b+'application-lifecycle-overall-final-01/result.json';v=read(vertical);assert v['status']=='PASS_ORDINARY_LIFECYCLE' and v['sourcesUnchanged'] and v['binaryUnchanged'] and v['processRetired'] and not v['forcedCleanup'] and v['headless']['exit']==0 and v['headless']['backend']=='game-runtime' and v['headless']['tick']==3
for p,hsh in v['hashes'].items():assert sha(ROOT/p)==hsh,p
headless=read(b+'final-headless-semantic-01/result.json');same_inputs(b+'final-headless-semantic-01/inputs.json');same_inputs(b+'final-headless-01/inputs.json');assert headless['status']=='PASS_ORIGINAL_HEADLESS_SEMANTICS' and headless['sourcesUnchanged'] and headless['distinctValidSessionIdentities'] and headless['allOtherOutputExactlyEqual'] and not headless['exactOutputEquality']
method_failure=read(b+'final-diagnostic-method-failure-01.json');assert method_failure['status']=='FAIL_INCOMPATIBLE_OPTIONAL_GPU_QUERY_CAPACITY'
failed_diag=read(b+'ordinary/run-overall-diagnostic-baseline-player-01-terminal.json');assert failed_diag['exit']==1 and failed_diag['sourcesUnchanged'] and failed_diag['processesRetired']
plan=read(b+'final-audit-documents-01/ENGINE-PLAN.reviewed.json');deferred=[dict(id=t['id'],status=t['status'],acceptance=t['acceptance']) for m in plan['milestones'] for t in m['tasks'] if t['id'].startswith(('N06','N08','N09'))]
excluded=read(b+'final-excluded-attempt-01.json');assert excluded['status']=='INVALID_COST_SAMPLE'
clock_failures=[r for r in ordinary+diagnostics if r['secondaryClock']['status'].startswith('FAIL')]
write_new(out/'cost-comparisons.json',dict(status='COMPLETE_REPORT_WITH_OBSERVED_COST_FAILURES',comparisons=comparisons,ordinaryPairs=4,diagnosticPairs=2,clockFailures=clock_failures,unmeasured=sorted(set(x for c in matrix.values() for x in c['unmeasured'])),rule='No new regression tolerance. Each observed increase is explicitly FAIL; not averaged away. Full allocator/driver-memory/physical-display qualification remains separate.'))
write_new(out/'failure-and-deferral-ledger.json',dict(rust=dict(passed=1411,failed=fail,ignored=ignored,total=1634),gates=gate_rows,audioKnownNondeterminism=b+'audio-existing-nondeterminism-01.json',unchangedIndependentTasks=deferred,qualification=dict(stable60Hz='NOT_QUALIFIED',target240FPS='NOT_QUALIFIED',sixtyMinuteStability='NOT_RUN',physicalInputToPhoton='NOT_RUN',humanListening='NOT_RUN',secondPhysicalAudioDevice='NOT_RUN',minimumDeviceMatrix='NOT_RUN',globalAllocatorAndDriverVRAM='NOT_MEASURED'),resolvedMeasurementFailure=method_failure,headlessStrictComparison=read(b+'final-headless-01/result.json'),headlessOriginalContract=headless,excludedCostAttempts=[excluded,dict(label='overall-final-player-01',reason='Completion of the interrupted initial pair; partner overlapped source archive. Retained but not selected as a balanced pair.')]))
write_new(out/'source-scope.json',dict(status='PASS_NO_IMPLEMENTATION_CHANGE',native=n,host=h,baselineFiles=len(old),currentFiles=len(n),baselineOldPathsAbsent=sorted(old.keys()-n.keys()),newPaths=sorted(n.keys()-old.keys()),changedSinceN11Baseline=sorted(p for p in old.keys()&n.keys() if old[p]!=n[p]),externalDependencyVersionsUnchanged=True,retirementEntries=len(retired),scope='N11-wide path changes are distinct from N11-12: this step changes audit scripts/docs only.'))
write_new(out/'runs.json',dict(ordinary=ordinary,diagnostics=diagnostics,lifecycle=vertical,headless=b+'final-headless-semantic-01/result.json'))
for name in ['accept-final.py','final-run.py','final-run-tails.py','final-analyze.py','final-cost.py','final-headless.py','final-headless-semantic.py','final-diagnostic.py','final-ownership.py']:
 path='scripts/engine-product/layered/'+name;pins[path]=sha(ROOT/path)
write_new(out/'inputs.json',pins)
write_new(out/'acceptance.json',dict(task='N11-12',status='PASS_AUDIT_WITH_EXISTING_FAILURES_AND_COST_INCREASES',criteria={'N11-12-A1':'PASS_SOURCE_BOUND_21_MODULE_AUDIT','N11-12-A2':'PASS_COST_REPORT_WITH_EXPLICIT_FAILURES_NOT_PERFORMANCE_PASS','N11-12-A3':'PASS_ORDINARY_HEADLESS_AND_QUALIFICATION_SEPARATION'},modules=21,registeredPackages=29,boundaryNegativeControls=93,retiredPathEntries=len(retired),correctedPlanPathEntries=len(corrections),unchangedFinalNativeSources=len(n),unchangedHostSources=len(h),ordinaryRuns=len(ordinary),ordinaryChecksEach=51,diagnosticRuns=len(diagnostics),fullRust=dict(total=1634,passed=1411,failed=4,ignored=219,reusedOnIdenticalInputs=True),actualAssertions=14499,ordinaryCostIncreases=sum(r['increases'] for r in comparisons if not r['diagnostic']),diagnosticCostIncreases=sum(r['increases'] for r in comparisons if r['diagnostic']),executionTopology='UNCHANGED',performanceQualification='NOT_QUALIFIED',currentDeliveryC11_A1='UNCHANGED',nextTask='N08-09'))
print('PASS_AUDIT_WITH_EXISTING_FAILURES_AND_COST_INCREASES',out)
