"""Bind the display-slot correction to real evidence; preserve incomplete input gates."""
import hashlib
import json
import math
from pathlib import Path
import re
import sys

root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve();diag=Path(sys.argv[2]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
evidence={}
def bound(path):
    path=Path(path);evidence[str(path)]=sha(path);return read(path)
def linked(item):
    assert sha(item['path'])==item['sha256'],item['path']
    return bound(item['path'])
def stats(values):
    values=sorted(values);assert values and all(math.isfinite(v) and v>=0 for v in values)
    return dict(count=len(values),p50Ms=values[math.ceil(.5*len(values))-1],p95Ms=values[math.ceil(.95*len(values))-1],maxMs=values[-1])
def lines(path):
    evidence[str(path)]=sha(path)
    return [json.loads(s) for s in Path(path).read_text(encoding='utf8').splitlines() if s.startswith('{')]
binding=bound(base/'after/build-binding.json')
for p,h in binding['sourceHashes'].items():assert sha(p)==h,p
assert sha(binding['executable'])==binding['executableSha256']==sha(root/'target/release/ai-game-player.exe')
state=bound(base/'service-ordinary-continuation.json')
assert state['status'] in ['WAITING_INPUT','PASS_COLLECTION_REQUIRES_ACCEPTANCE_REVIEW']
steps={r['name']:r for r in state['steps']}
assert len(steps)==len(state['steps']) and all(r['exit']==0 for r in steps.values())
pending=[f'studio-pose-{i}' for i in range(1,4) if f'studio-pose-{i}' not in steps]
assert (len(steps),len(pending)) in [(22,3),(25,0)]
def summary(name):
    p=Path(steps[name]['stdout']);evidence[str(p)]=sha(p)
    evidence[steps[name]['stderr']]=sha(steps[name]['stderr'])
    return json.loads(p.read_text(encoding='utf8').strip().splitlines()[-1])
failure=linked(state['originalFailure'])
assert failure['status']=='FAIL' and failure['error']=='studio-pose-1'
raw_failure=bound(state['originalFailure']['input'])
assert raw_failure['failures']==['POSE_INPUT_FOCUS_CHANGED_DURING_MEASUREMENT'] and not raw_failure['samples']
for p,h in state['reusedEvidenceHashes'].items():assert sha(p)==h,p

def presentation(rows):
    assert len(rows)==4200
    pairs=list(zip(rows[599:-1],rows[600:]));assert len(pairs)==3600
    assert all(b[1]>a[1] and b[0]>=a[0] for a,b in pairs)
    gaps=[(b[1]-a[1])/1000 for a,b in pairs]
    seconds=(rows[-1][1]-rows[599][1])/1e6
    changed=sum(b[0]!=a[0] for a,b in pairs)
    return dict(gap=stats(gaps),presentSubmissionsPerSecond=3600/seconds,
        newStateSubmissionsPerSecond=changed/seconds,repeatedTicks=3600-changed,
        scope='Host post-present timestamps, not physical scanout')
player_trace=lines(base/'after/window/stderr.txt')
end=next(r for r in player_trace if r.get('stage')=='window-loop-ended')
assert end['details']['failure'] is None
frames={};works={}
for host in ['player','studio']:
    joined=bound(steps[host+'-frame-join']['stdout'])
    assert joined['status']=='PASS_JOINED_HOST_FRAME_RECORDS' and joined['matchedCpuGpuPresentationRows']==4200
    assert joined['completeCpuP95Ms']<=16.7 and len(joined['negativeControls'])==12
    assert joined['frameProfileRetirement']['status']=='DRAINED'
    assert sha(joined['path'])==joined['sha256']
    frames[host]={k:joined[k] for k in ['completeCpuP95Ms','gpuMainRenderP95Ms','commitsPerSecond','commitGapP95Ms','commitGapMaxMs']}
    if host=='player':
        rows=[[r['tick'],r['atMicros']] for r in player_trace if r.get('stage')=='present-submitted']
        work=end['details']['renderService']
    else:
        data=bound(joined['path']);rows=data['observation']['presentationRows'];work=data['renderService']
    frames[host]['presentation']=presentation(rows)
    assert work['retired'] and not work['samplesTruncated'] and work['interactionThread']!=work['renderThread']
    samples=[r for r in work['samples'] if r['presentation'] is not None]
    assert [r['presentation'] for r in samples]==list(range(1,4201))
    works[host]={key:stats([r[field] for r in samples[600:]]) for key,field in [('admission','hostAdmissionMs'),('queue','queueMs'),('execution','executionMs')]}
commit=bound(base/'after/commit-window/result.json')
assert commit['status']=='PASS_COMMIT_ENDPOINT_COLLECTION' and len(commit['checks'])==11 and len(commit['measurement']['negativeControls'])==14

inputs={}
def input_row(raw,path):
    assert raw['failures']==[] and raw.get('skips',[])==[] and len(raw['samples'])==120
    assert raw['inputP95Ms']<=100 and not raw.get('forced',False)
    return dict(path=str(path),samples=120,p95Ms=raw['inputP95Ms'],maxMs=raw['inputMaxMs'],closeMs=raw['closeMs'])
for group in ['native-pose','studio-pose','studio-material']:
    inputs[group]=[]
    for i in range(1,4):
        name=f'{group}-{i}'
        if name in pending:continue
        path=Path(summary(name)['out'])/'result.json';data=bound(path)
        if group=='native-pose':
            assert data['status']=='MEASURED' and data['qualification']=='PASS_IK_POSE_INPUT'
            assert data['construction']['residentOutputsAfterClose']==0
            raw=data
        else:
            assert data['status']==('PASS_ORDINARY_STUDIO_POSE_INPUT' if group=='studio-pose' else 'PASS_ORDINARY_STUDIO_POSTED_PIXEL')
            assert data['retirement']['alive']==[] and not data.get('forcedCleanup',False) and data['exit']==dict(code=0,signal=None)
            assert all(data['stopped']['terminal'][k] for k in ['workerReleased','audioReleased','rendererReleased','windowReleased'])
            raw=linked(data['input']);path=Path(data['input']['path'])
        inputs[group].append(input_row(raw,path))
material=bound(Path(summary('native-material-3')['out'])/'result.json')
assert material['status']=='MEASURED' and material['qualification']=='PASS_POSTED_COMPOSED_PIXEL' and len(material['repetitions'])==3
inputs['native-material']=[input_row(linked(r),r['path']) for r in material['repetitions']]
total_inputs=sum(r['samples'] for group in inputs.values() for r in group)
assert total_inputs==(1080 if pending else 1440)

integration=bound(state['links']['integration']);coverage=[]
assert integration['status']=='PASS_INTEGRATION_NOT_PERFORMANCE' and len(integration['cases'])==6
for c in integration['cases']:
    d=linked(c);assert c['status']=='PASS' and all(x['status']=='PASS' for x in d['cases'])
    assert c['coverage']==[x['name'] for x in d['cases']]
    coverage.append(dict(group=c['name'],cases=c['coverage']))
assert sum(len(c['cases']) for c in coverage)==32
images=bound(Path(summary('actual-image-device')['out'])/'result.json')
assert images['status']=='PASS_EXACT_IMAGE_AND_DEVICE_LIFECYCLE' and len(images['cases'])==3
assert all(c['status']=='PASS' and sha(c['png'])==c['pngSha256'] for c in images['cases'])
assert len({c['pngSha256'] for c in images['cases']})==1
audio=bound(base/'independent-audio/result.json')
assert audio['status']=='PASS_ORDINARY_AUDIO_LIFECYCLE_NOT_LISTENING' and not audio['failures'] and not audio['skips'] and len(audio['cases'])==2
for c in audio['cases']:
    assert c['status']=='PASS' and len(c['coverage'])==6 and c['voices']==c['peak']==128 and c['starts']==c['stops']
    assert sha(c['source'])==c['sourceSha256']
    d=bound(c['source']);assert d['status']=='PASS' and not d['failures'] and not d['skips']

rust=bound(diag/'rust-validation/result.json');names=set();ignored=set()
assert rust['status']=='PASS_TARGETED_NOT_PERFORMANCE'
for p,h in rust['sourceHashes'].items():assert sha(p)==h,p
for c in rust['cases']:
    assert c['status']=='ok' and c['passed']>0 and c['failed']==c['exitCode']==0
    p=diag/'rust-validation'/(c['filter'].replace('::','-')+'.log');evidence[str(p)]=sha(p)
    outcomes=re.findall(r'^test (\S+) \.\.\. (.*?)(?=^test |^test result:|\Z)',p.read_text(encoding='utf8'),re.M|re.S)
    passed={n for n,b in outcomes if b.strip().splitlines()[-1]=='ok'}
    skipped={n for n,b in outcomes if b.startswith('ignored')}
    assert len(passed)==c['passed'] and len(skipped)==c['ignored'];names|=passed;ignored|=skipped
assert len(names)==39 and len(ignored)==1
for suffix in ['late_render_credit_preserves_due_slot_without_spinning_or_catchup_burst','early_busy_redraw_preserves_phase_and_hidden_completion_does_not_spin','busy_redraw_retries_only_after_actual_frame_completion','blocked_render_does_not_block_authoritative_input_or_audio_admission','panic_is_reported_and_owner_retires_without_successful_frame','render_failure_cannot_skip_simulation_and_ui_retirement']:
    assert any(n.endswith('::'+suffix) for n in names),suffix
architecture=bound(root/'artifacts/r10-architecture/P68-01/run-TWxKWb/result.json')
assert architecture['status']=='PASS' and len(architecture['cases'])==4 and all(c['status']=='PASS' for c in architecture['cases'])

event_loop={}
for mode,arg in zip(['mixed','ui'],sys.argv[3:5]):
    d=bound(Path(arg)/'result.json');assert d['status']=='MEASURED_NOT_QUALIFIED' and d['mode']==mode
    for p,h in d['hashes'].items():assert sha(p)==h,p
    event_loop[mode]={k:d[k] for k in ['callbacks','dispatchLatency','probeAccounting']}
    if mode=='ui':
        assert d['uiJourney']['status']=='PASS' and not d['uiJourney']['failures'] and len(d['uiJourney']['actions'])==20
        event_loop[mode]['uiPixelP95UpperBoundMs']=d['uiJourney']['p95UpperBoundMs']

same_run=bound(diag/'same-run-review.json')
assert same_run['status']=='PASS_SAME_RUN_EVIDENCE_NOT_PERFORMANCE_QUALIFICATION' and len(same_run['runs'])==4 and len(same_run['negativeControls'])==32
proof=bound(diag/'busy-retry-review.json')
assert proof['status']=='PASS_CONTROLLED_BUSY_RETRY_NOT_ORDINARY_QUALIFICATION' and not proof['failures']
assert proof['runs'][0]['readyToAdmission']['p50Ms']>5 and proof['runs'][1]['readyToAdmission']['p95Ms']<4 and proof['medianSavedMs']>=5
for r in proof['runs']:assert sha(r['path'])==r['sha256']
baseline=bound(diag/'baseline.json')
for r in baseline['evidence']:assert sha(root/r['path'])==r['sha256']
correction=bound(root/'docs/development/contracts/N08-DISPLAY-BUSY-RETRY.json')

# Other same-run tails are retained separately from the proven slot correction.
tails=[]
for run_id,presentation_id in [('measurement-8z_c_jfh',2848),('measurement-t8_kykr4',2811)]:
    p=diag/'probe-x6lczcoo'/run_id/'result.json';d=bound(p)
    assert d['status']=='MEASURED_NOT_QUALIFIED'
    fs=linked(d['frames']);f=next(f for f in fs if f['presentation']==presentation_id)
    row={k:f[k] for k in ['presentation','tick','gapMs','gpuMs','previousGpuMs','intervals','work']}
    row.update(path=str(p),mode=d['busySlotMode'],controlled=d['controlledCreditHold'])
    if presentation_id==2811:
        phase=f['cpu']['driver.vkWaitForAcquireFence'][0]
        assert phase['wallMs']==32.6099 and phase['contextSwitches']==1 and phase['waitReasons']==['UserRequest']
        row['driverFence']=phase
    else:
        assert f['gapMs']==127.4723 and f['intervals']['previousPresentToAdmissionMs']==115.6676
        trace=lines(d['trace']['path']);assert sha(d['trace']['path'])==d['trace']['sha256']
        timeline=[r for t in trace if t.get('kind')=='render-publication-timeline/1' for r in t['rows']]
        # Exact observed boundaries, without assigning the missing interval to an OS cause.
        ready=[r for r in timeline if r['tick']==2853 and r['startNs']==48334068600]
        delivered=[r for r in timeline if r['tick']==2853 and r['startNs']==48417859700]
        assert len(ready)==len(delivered)==1
        row['readyToWindowDelivery']=dict(ready=ready[0],delivered=delivered[0],ms=(delivered[0]['startNs']-ready[0]['startNs'])/1e6,attribution='UNASSIGNED_WINDOW_CALLBACK_OR_OS_DISPATCH')
        del trace,timeline
    tails.append(row);del fs

report=dict(identity='display-busy-retry-acceptance/1',
    status='MEASURED_CORRECTION_INPUT_PENDING_NOT_FULL_QUALIFICATION' if pending else 'PASS_ORDINARY_DISPLAY_BUSY_RETRY_NOT_FULL_QUALIFICATION',
    build=str(base/'after/build-binding.json'),executableSha256=binding['executableSha256'],
    method=dict(path=str(Path(__file__).resolve()),sha256=sha(__file__)),originalTail=baseline['tail'],
    correction=correction,controlledProof=dict(path=str(diag/'busy-retry-review.json'),old=proof['runs'][0]['readyToAdmission'],fixed=proof['runs'][1]['readyToAdmission'],medianSavedMs=proof['medianSavedMs']),
    ordinaryFrames=frames,renderOwner=works,inputs=inputs,totalInputSamples=total_inputs,pendingInputCases=pending,
    originalFocusFailure=state['originalFailure'],lifecycleCoverage=coverage,audioCases=12,listening='OWNER_DEFERRED',
    rust=dict(passed=39,ignored=sorted(ignored)),architectureCases=4,exactImageDeviceRecreation=True,
    eventLoop=event_loop,otherSameRunTails=tails,evidence=evidence,
    qualification=dict(ordinaryMixedWindowBudgets='PARTIAL_STUDIO_POSE_PENDING' if pending else 'PASS',fullN08ProfileMatrix='NOT_RUN',sustained60Hz='NOT_QUALIFIED',sixtyMinuteStability='NOT_RUN',physicalInputToPhoton='NOT_RUN'),
    limitations=['Original58.224ms trace lacks same-run driver/dispatch spans; no retrospective attribution.',
        'Context switches and wait-reason bits do not separate exact blocked versus ready time; GPU timing can include preemption.',
        'Isolated instrumentation and500ms telemetry may perturb timing. Reallocation artifacts and all failed/rejected runs remain archived.',
        'Controlled render-credit holds prove one scheduling boundary; they are not ordinary throughput or end-to-end input speedup.',
        'No fences, present modes, validation, failure retirement, power, priorities or affinities were bypassed.'])
output=base/'display-busy-retry-acceptance.json';assert not output.exists()
output.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(path=str(output),status=report['status'],frames=frames,inputs={k:[r['p95Ms'] for r in v] for k,v in inputs.items()},eventLoop=event_loop,qualification=report['qualification'])))
