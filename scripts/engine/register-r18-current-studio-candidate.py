"""Review three actual windows and native image identities before registration."""
import hashlib
import json
from pathlib import Path
import statistics
import sys
import tempfile
import psutil

ROOT=Path(__file__).resolve().parents[2]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def ref(p):return {'path':str(Path(p).resolve()),'sha256':sha(p)}
def write(p,v):
    with Path(p).open('x',encoding='utf8') as f:json.dump(v,f,ensure_ascii=False,indent=2)

manifest=read(sys.argv[1]);assert set(manifest)=={'2d','3d','mixed'}
rows=[];bindings={};native_pairs=set();old_candidate=None
for preset,item in manifest.items():
    prepared_path=Path(item['prepared']).resolve();observations_path=Path(item['observations']).resolve();gate_path=Path(item['gate']).resolve()
    prepared=read(prepared_path);observations=read(observations_path);gate=read(gate_path)
    phase_path=prepared_path.parent/'review.json';renderer_path=prepared_path.parent/'renderer-review.json'
    phase=read(phase_path);renderer=read(renderer_path)
    assert gate['status']=='PASS' and len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'
    assert not gate['changedInputs'] and not gate['failures'] and not gate['skips']
    for source in [prepared['bindings'],gate['hashes'],gate['artifactHashes'],phase['bindings'],renderer['bindings']]:
        for p,h in source.items():assert sha(p)==h,p;bindings[str(Path(p).resolve())]=h
    assert phase['status']==renderer['status']=='VERIFIED_DIAGNOSTIC_ONLY'
    assert phase['functionalRecoveryEvents']==renderer['recoveries']==5
    assert phase['normalExit'] and renderer['sourcePreserved']
    assert len(observations['rows'])==1;execution=observations['rows'][0]
    assert execution['preset']==preset and execution['status']=='PASS' and execution['sourcePreserved']
    assert execution['applicationExit']=={'code':0,'signal':None}
    assert execution['allObservedRetirement']['alive']==execution['nativeRetirement']['alive']==[]
    assert execution['geometry']['status']=='ACTUAL_WINDOW'
    assert execution['geometry']['contentBounds']['width']==1280 and execution['geometry']['contentBounds']['height']==720
    assert [e['kind']for e in execution['events']]==['project-reopen','resource-revision','source-revision','webgl-context-rebuild','seed-and-replay']
    assert all(e['status']=='PASS'for e in execution['events'])
    replacements=prepared['currentNativeReplacements'];assert len(replacements)==2
    pair=tuple(sorted((r['releaseBinding']['name'],r['afterSha256'])for r in replacements));native_pairs.add(pair)
    runtime=next(r for r in replacements if r['releaseBinding']['name']=='game-runtime')
    assert sha(runtime['target'])==runtime['afterSha256']
    samples_path=observations_path.parent/preset/'samples.jsonl'
    assert gate['artifactHashes'][str(samples_path)]==sha(samples_path)
    samples=[json.loads(s)for s in samples_path.read_text().splitlines()]
    assert len(samples)==execution['samples']==12
    native=set();image_rows=0
    for sample in samples:
        for process in sample['processes']['processes']:
            if process['status']=='MEASURED' and process['name'].lower()=='game-runtime.exe':
                assert Path(process['executable']).resolve()==Path(runtime['target']).resolve(),process
                native.add((process['pid'],process['birth']));image_rows+=1
    assert native
    retirement_path=observations_path.parent/preset/'all-observed-retired-identities.json'
    identities=read(retirement_path)
    assert gate['artifactHashes'][str(retirement_path)]==sha(retirement_path)
    assert native.issubset({(r['pid'],r['birth'])for r in identities})
    for owner in identities:
        try:
            p=psutil.Process(owner['pid']);assert p.create_time()!=owner['birth'] or not p.is_running(),owner
        except psutil.NoSuchProcess:pass
    for p in [prepared_path,observations_path,gate_path,phase_path,renderer_path,retirement_path,samples_path]:bindings[str(p)]=sha(p)
    rows.append(dict(preset=preset,prepared=ref(prepared_path),observations=ref(observations_path),gate=ref(gate_path),phase=ref(phase_path),renderer=ref(renderer_path),
        sourcePreserved=True,normalExit=True,recoveries=5,retiredOwners=len(identities),observedRuntimeIdentities=len(native),observedRuntimeImageRows=image_rows,runtime=runtime,
        advanceTotal=phase['phases']['advanceTotal'],uiConsumerDelivery=renderer['ui']['matchedHostDelivery'],runtimeAdmission=renderer['runtime']['admissionAndOwnership'],
        endImage=execution['endImage']))
assert len(native_pairs)==1
base=ROOT/'artifacts/engine-functional/r18-current-studio-candidate';base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='verified-',dir=base))
bindings[str(Path(__file__).resolve())]=sha(__file__);bindings[str(Path(sys.argv[1]).resolve())]=sha(sys.argv[1])
record={'identity':'r18-current-studio-candidate/1','status':'VERIFIED_THREE_PRESET_CURRENT_WINDOW_APPLICABILITY','qualification':'NOT_RUN','formalAdmission':False,'formalProgress':'33/48','originalCasesCompleted':[],
        'rows':rows,'recoveries':15,'normalExits':3,'retiredOwners':sum(r['retiredOwners']for r in rows),'sameNativePair':True,'bindings':bindings,
        'scope':'Current mixed-mesh/MessagePort Studio bundles plus reviewed current native Release runtime/Player. Three short actual-window sessions; actual game-runtime image path verified at existing snapshots. Other native helpers remain development. Player binary binding and earlier three-preset headless semantic admission are separate from a standalone Player window.',
        'limits':['1280x720 is Studio client area, not game viewport.','Existing bounded CPU/duration probes are uncalibrated diagnostics; not frame/input/memory or full Release qualification.','Original duration matrices and14 scoped criteria retain their recorded revisions; this is affected window applicability, not full reacceptance.'],
        'next':'Fix measured renderer hot-path repeated driver queries using per-program/context lifetime ownership; freeze a full pixel/call-count oracle before editing. Do not rewrite compression or rerun unchanged durations.'}
write(out/'record.json',record)
entry={**ref(out/'record.json'),'status':record['status'],'qualification':'NOT_RUN','formalAdmission':False,'recoveries':15,'normalExits':3,'retiredOwners':record['retiredOwners'],'scope':record['scope']}
qpath=ROOT/'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json';q=read(qpath);q['currentStudioCandidateApplicability']=entry
next_action='Current native Release candidate now passed2d/3d/mixed actual-window recovery:15events,3normal exits,verified actual runtime images. Next repair the measured renderer repeated driver-query work: current2D CPU profile includes about2.22seconds in getUniformLocation over30seconds, and webgl2d-sprites.ts calls it for six uniforms per drawable per frame. Freeze original pixel and call-count oracle; cache only linked-program/context-owned locations, preserve all uniform writes and frame/error checks, verify resize/disposal/rebuild and mixed overlay. No compression rewrite or unchanged duration/RSS repeats.'
for item in q['queue'][:2]:item['firstAction']=next_action
closure=q['deliveryClosure'];closure['executionPriority'][0]['current']='Completed affected current-window applicability:2d/3d/mixed,15recoveries,3normal exits,actual runtime executable identity. Full original P92-01-C4 observer/default-path qualification remains open.'
closure['executionPriority'][0]['executionStatus']='COMPLETED_SCOPED_NOT_FORMAL_ACCEPTANCE'
closure['executionPriority'][1]['current']=next_action
closure['remainingProductWork'][0]['state']='VERIFIED_SCOPED_THREE_PRESET_WINDOW'
closure['remainingProductWork'][0]['note']='Current shared fixes and native candidate passed the affected three-preset short-window recovery; this does not refresh unchanged historical duration evidence or full acceptance.'
closure['whyUnchanged'][3]='R18 has14/24 scoped original cases at recorded revisions. Latest native binaries and current shared Studio fixes now have three-preset short-window recovery evidence; numerical qualification, complete observer/default-path coverage and final acceptance remain.'
qpath.write_text(json.dumps(q,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
spath=ROOT/'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json';s=read(spath);s['currentStudioCandidateApplicability']=entry
s['currentSourceApplicabilityDelta']['nativeControllerSchema']['currentStudioWindow']=ref(out/'record.json')
s['currentOriginalCriteriaSummary']['sourceApplicability']='14 criteria retain recorded revisions. Latest shared projection/MessagePort/native schema fixes have targeted regressions, three-preset native/Player component parity and now three-preset actual Studio window recovery. Whole numerical qualification and historical durations are not automatically refreshed.'
spath.write_text(json.dumps(s,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'record':ref(out/'record.json'),'recoveries':15,'retiredOwners':record['retiredOwners'],'formalProgress':'33/48'},ensure_ascii=False))
