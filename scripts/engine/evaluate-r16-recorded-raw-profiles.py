"""Exercise the v2 numeric layer on bound raw evidence; never requalify old runs."""
import hashlib,json,math,tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import r16_raw_profile_evaluator as evaluator
from r16_gpu_close_audit import audit as audit_gpu
ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
bindings={}
def bind(path,expected=None):
 path=Path(path).resolve();actual=sha(path);assert expected is None or actual==expected,str(path)
 bindings[str(path)]=actual;return path
policy_path=ROOT/'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'
policy=evaluator.load_policy(policy_path,'17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669')
for p in [Path(__file__),policy_path,ROOT/'scripts/engine/r16_raw_profile_evaluator.py',ROOT/'scripts/engine/r16_gpu_close_audit.py',ROOT/'scripts/engine/check-r16-player-frame-observation-window-evidence.py',ROOT/'docs/testing/R16-RAW-PROFILE-EVALUATOR-v2.json']:bind(p)
record_path=bind(ROOT/'artifacts/engine-functional/r16-player-gpu-close-record/record-lbqa2y6c/record.json')
record=read(record_path);matrix_ref=record['receipts']['matrix'];matrix_path=bind(ROOT/matrix_ref['path'],matrix_ref['sha256']);matrix=read(matrix_path)
assert matrix['status']=='PASS_SCOPED_COLLECTION' and len(matrix['cases'])==12 and not matrix['changedInputs'] and not matrix['failures'] and not matrix['skips']
groups=[];source_projections=[];identities=set();gpu_count=0
for case in matrix['cases']:
 raw_path=Path(case['destination'])/'result.json';bind(raw_path,matrix['artifactHashes'][str(raw_path)])
 raw=read(raw_path);assert raw['status']=='PASS' and len(raw['actions'])==20 and not raw['failures']
 identity=(raw['pid'],raw['birthFileTime100ns']);assert identity not in identities;identities.add(identity)
 actions=[]
 for index,action in enumerate(raw['actions'],1):
  assert action['id']==index and action['decision']['details']['accepted'] and action['acceptedCapture']['changedPixels']>0
  value=evaluator.elapsed_ms(action['startedNs'],action['acceptedCapture']['completedNs'])
  assert math.isclose(value,action['upperBoundMs'],abs_tol=1e-9,rel_tol=1e-12);actions.append(value)
 starts=[r for r in raw['trace'] if r['stage']=='close-received'];ends=[r for r in raw['trace'] if r['stage']=='owned-close-completed'];assert len(starts)==len(ends)==1
 close=evaluator.elapsed_ms(str(starts[0]['atMicros']*1000),str(ends[0]['atMicros']*1000))
 series={'R16.inputToComposedPixelP95Ms':actions,'R16.closeMaxMs':[close]}
 gpu_audit=audit_gpu(raw,case['observed'],'fixture:r16-input-latency');assert gpu_audit==case['gpuAudit']
 if case['observed']:
  gpu=next(r['details']['gpuFrameTimings'] for r in raw['trace'] if r['stage']=='window-loop-ended')
  values=[evaluator.elapsed_ms(v['rawStart'],v['rawEnd'])*gpu['timestampPeriodNs'] for v in gpu['samples']]
  assert all(math.isclose(a,b['renderPassMs'],rel_tol=1e-12,abs_tol=1e-12) for a,b in zip(values,gpu['samples']))
  series['R16.gpuMainPassP95Ms']=values;gpu_count+=len(values)
 group={'id':case['id'],'host':'Native Player','dpi':case['dpi'],'repetition':case['repetition'],'observation':case['observed'],'series':series};groups.append(group)
 source_projections.append({'group':case['id'],'raw':str(raw_path),'sha256':bindings[str(raw_path)],'pid':raw['pid'],'birth':raw['birthFileTime100ns'],'inputSamples':len(actions),'inputP95Original':raw['p95UpperBoundMs'],'originalCloseCompletedMs':raw['close']['close']['completedMs'],'traceBoundaryCloseMs':close,'closeScope':'close-received to owned-close-completed monotonic trace boundary; retains original internal timer separately','gpuScope':gpu_audit})
evaluation=evaluator.evaluate_groups(groups,policy,[
 'RECORDED_SOURCE_CURRENCY_NOT_CURRENT_QUALIFICATION',
 'GPU_MAIN_PASS_AND_PRESENT_SUBMITTED_EXCLUDE_COMPOSITOR_AND_SCANOUT',
 'ORIGINAL_INPUT_CLOSE_FIXTURE_IS_NOT_FULL_120_WARM_600_MEASURED_FRAME_PROFILE',
 'NO_COMPLETE_FUNCTIONAL_WORK_CAPACITY_RETIREMENT_COVERAGE_FROM_NUMERIC_LAYER',
 'PHYSICAL_192_DPI_NOT_COLLECTED',
 'BOUNDED_RETENTION_CALIBRATION_UNRESOLVED',
])
for projected,group in zip(source_projections,evaluation['groups']):assert group['metrics'][0]['selected']==projected['inputP95Original']
def currency(item):
 p,h=item;actual=sha(ROOT/p) if (ROOT/p).is_file() else None
 return {'path':p,'recorded':h,'actual':actual} if actual!=h else None
with ThreadPoolExecutor(max_workers=4) as pool:changed=[v for v in pool.map(currency,matrix['hashes'].items()) if v]
memory_gate_path=bind(ROOT/'artifacts/engine-functional/R16/workbench-ui-retention/run-R8J5pW/result.json');memory_gate=read(memory_gate_path)
memory_path=ROOT/'artifacts/engine-functional/r16-workbench-ui-retention/run-yluUTg/cycles.json';bind(memory_path,memory_gate['artifactHashes'][str(memory_path)])
cycles=read(memory_path);assert len(cycles)==39 and [r['cycle'] for r in cycles]==list(range(39))
memory=[]
for dpi in [1,1.5,2]:
 selected=[r for r in cycles if r['dpi']==dpi];assert len(selected)==13
 snapshots=[{'ordinal':i,'processes':[{'pid':p['pid'],'birth':repr(p['creationTime']),'rssMiB':p['memory']['workingSetSize']/1024,'privateCommitMiB':p['memory']['privateBytes']/1024} for p in row['processes']]} for i,row in enumerate(selected)]
 summary=evaluator.coherent_peaks(snapshots,'Instrumented UI-only Workbench Electron app metrics; native runtime/worker process tree coverage not established')
 summary.update(dpi=dpi,sourceCycles=[r['cycle'] for r in selected],diagnosticOnly=True)
 memory.append(summary)
out_base=ROOT/'artifacts/engine-functional/r16-raw-profile-evaluator';out=Path(tempfile.mkdtemp(prefix='record-',dir=out_base))
result={'identity':'r16-recorded-raw-profile-evaluation/2','status':'SCOPED_RAW_NUMERIC_EVALUATOR_VERIFIED','acceptancePolicy':{'identity':policy['identity'],'sha256':sha(policy_path)},'originalCaseRefs':['P85-02-C4','P86-01-C4','P86-02-C2'],'evaluation':evaluation,'rawProjections':source_projections,'rawSeries':groups,'gpuRawSamples':gpu_count,'processBoundaryProfiles':memory,'sourceCurrency':{'status':'STALE' if changed else 'DECLARED_BINDINGS_MATCH','changes':changed,'inspected':len(matrix['hashes']),'scope':'Recorded native Player declared inputs; no transitive source-completeness claim'},'bindings':bindings,'qualification':'INCOMPLETE','formalAdmission':False,'productSourceChanged':False}
(out/'record.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'path':str(out/'record.json'),'sha256':sha(out/'record.json'),'groups':len(groups),'actions':sum(len(g['series']['R16.inputToComposedPixelP95Ms']) for g in groups),'gpuSamples':gpu_count,'numericFailures':evaluation['numericFailures'],'sourceChanges':len(changed),'memory':[(m['dpi'],m['peakObservedSumMiB']) for m in memory],'qualification':'INCOMPLETE'},ensure_ascii=False))
