"""Execute the four original audio cases; retain concrete incomplete coverage."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT=Path(__file__).resolve().parents[2]
CONFIG=ROOT/'docs/testing/R16-P85-02-CASE-ASSEMBLY.json'
cache={};bindings={}
def sha(path):
    full=(ROOT/path).resolve()
    if full not in cache:
        with full.open('rb') as f:cache[full]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[full]
def bind(path,expected=None):
    actual=sha(path);assert expected is None or actual==expected,str(path)
    bindings[str((ROOT/path).resolve())]=actual
def read(path):bind(path);return json.loads((ROOT/path).read_text(encoding='utf8'))
def vector(cases,ids,status='PASS'):
    assert len(ids)==len(set(ids)) and [c['id'] for c in cases]==ids
    assert all(c['status']==status for c in cases)
def closure(path,status='PASS'):
    data=read(path);assert data['status']==status,path
    assert not any(data.get(k) for k in ['skips','changedInputs'])
    if status=='PASS':assert not data.get('failures')
    for field in ['hashes','artifactHashes']:
        for p,h in data.get(field,{}).items():bind(p,h)
    return data
def write(path,value):Path(path).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

def validate_cases(cases,config):
    assert [c['id'] for c in cases]==config['caseIds'] and len(cases)==4
    for case in cases:
        assert case['status'] in ['PASS','FAIL']
        if case['id'] in config['knownIncomplete']:assert case['status']=='FAIL'
    if cases[0]['status']=='PASS':
        d=cases[0]['details']
        assert d['voices']==32 and d['sharedClips']==4
        assert d['studioSignalCases']==15 and d['nativeSignalCases']==90
        assert d['studioTicks']==700 and d['nativeTicks']==4200
        assert d['endpoint']['channels']==2 and d['endpoint']['sampleRate']==48000
    if cases[1]['status']=='PASS':
        d=cases[1]['details']
        assert d['originalCompilerFailure']['status']=='FAIL'
        assert d['ignoredRustUnaccepted']==112 and d['selectedAudioIgnoresUnaccepted']==3
        assert d['originalCounts']==dict(output=11,device=9,studioHost=9,compiler=9,publicDelivery=6)

def rejection_controls(cases,config):
    validate_cases(cases,config)
    assert cases[0]['status']==cases[1]['status']=='PASS', 'Positive capability controls unavailable'
    controls=[]
    edits=[('missing-original-case',lambda c:c.pop()),
        ('substituted-case',lambda c:c[0].update(id='other')),
        ('hidden-skip',lambda c:c[0].update(status='SKIP')),
        ('unmeasured-distinct-device-promoted',lambda c:c[2].update(status='PASS')),
        ('unmeasured-audio-work-promoted',lambda c:c[3].update(status='PASS')),
        ('reduced-voices',lambda c:c[0]['details'].update(voices=31)),
        ('missing-Studio-signal-check',lambda c:c[0]['details'].update(studioSignalCases=14)),
        ('missing-native-signal-check',lambda c:c[0]['details'].update(nativeSignalCases=89)),
        ('partial-Studio-ticks',lambda c:c[0]['details'].update(studioTicks=699)),
        ('wrong-channel-format',lambda c:c[0]['details']['endpoint'].update(channels=1)),
        ('historical-compiler-failure-erased',lambda c:c[1]['details']['originalCompilerFailure'].update(status='PASS')),
        ('Rust-ignores-hidden',lambda c:c[1]['details'].update(ignoredRustUnaccepted=0)),
        ('selected-audio-ignores-accepted',lambda c:c[1]['details'].update(selectedAudioIgnoresUnaccepted=0)),
        ('missing-device-negative',lambda c:c[1]['details']['originalCounts'].update(device=8))]
    for name,edit in edits:
        altered=copy.deepcopy(cases);edit(altered)
        try:validate_cases(altered,config)
        except (AssertionError,KeyError):controls.append(dict(id=name,status='PASS'))
        else:raise AssertionError('False audio acceptance: '+name)
    return controls

def main():
    assert not sys.argv[1:]
    config=read(CONFIG);bind(__file__)
    bind(config['criteria']['path'],config['criteria']['sha256'])
    plan=read('docs/design/ENGINE-FUNCTIONAL-PLAN.json')
    task=next(t for r in plan['rounds'] for t in r['tasks'] if t['id']=='P85-02')
    ui=next(t for r in plan['rounds'] for t in r['tasks'] if t['id']=='P85-01')
    assert task['status']=='ACTIVE' and task['evidence']==[] and task['runner']['command']==config['runner']
    assert ui['status']=='PASSED' and all(c['status']=='PASS' for c in ui['cases'])
    assert [c['id'] for c in task['cases']]==config['caseIds'] and all(c['status']=='NOT_RUN' for c in task['cases'])
    formal_ui=closure(ui['evidence'][0]);vector(formal_ui['cases'],[f'P85-01-C{i}' for i in range(1,5)])
    out=Path(tempfile.mkdtemp(prefix='run-',dir=ROOT/'artifacts/engine-functional/R16/P85-02'))
    receipts=config['receipts'];cases=[]
    def case(identifier,observe):
        try:
            details=observe();item=dict(id=identifier,status='PASS',details=details)
            if identifier in config['knownIncomplete']:
                item.update(status='FAIL',coverageStatus='INCOMPLETE',error=config['knownIncomplete'][identifier])
        except Exception:item=dict(id=identifier,status='FAIL',error=traceback.format_exc())
        cases.append(item);write(out/(identifier+'.json'),item);print(identifier+': '+item['status'],flush=True)

    def signal():
        native=closure(receipts['releaseReadmission'])
        vector(native['cases'],config['expectedNativeAdmissionIds'])
        studio=closure(receipts['studioSignal'])
        vector(studio['cases'],config['expectedStudioSignalIds'])
        gate=closure(receipts['studioCapture']);assert len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'
        raw=read(Path(gate['cases'][0]['details']['destination'])/'result.json')
        assert raw['status']=='CAPTURED_NOT_QUALIFIED' and raw['lastTick']==700
        assert raw['final']['starts']==raw['final']['stops']==96 and raw['final']['decodes']==4
        assert not raw['final']['overflow']
        assert raw['observerReady']['endpointCount']==1 and raw['observerReady']['channels']==2
        assert raw['observerReady']['sampleRate']==48000
        return dict(native=receipts['releaseReadmission'],studio=receipts['studioSignal'],
            studioCapture=receipts['studioCapture'],studioSignalCases=15,nativeSignalCases=90,
            voices=32,sharedClips=4,studioTicks=700,nativeTicks=4200,endpoint=raw['observerReady'],
            scope='Actual ordinary32voice loops/master/child/mute/spatial gains/stereo and packet integrity on both hosts. Stable windows only; no exact acoustic phase, pervoice callback instant or distinct-device claim.')

    def negatives():
        data=closure(receipts['currentNegatives'])
        vector(data['cases'],config['expectedNegativeIds'])
        counts=data['cases'][0]['originalCounts']
        assert counts==dict(output=11,device=9,studioHost=9,compiler=9,publicDelivery=6)
        assert data['cases'][0]['compilerSuiteStatus']=='FAIL'
        inventory=data['cases'][1]
        assert inventory['fullInventory']==1001 and inventory['passed']==889 and inventory['ignoredUnaccepted']==112
        assert len(inventory['selectedAudioIdentities'])==96
        assert sum(c['status']=='ok' for c in inventory['selectedAudioIdentities'])==93
        categories=data['cases'][2]['categories']
        assert [c['requirement'] for c in categories]==config['expectedNegativeCategories']
        assert len(categories[2]['distinctSupplement']['cases'])==2
        retained=data['cases'][3]['preservedFailure']
        assert retained['status']=='FAIL' and retained['id']==config['historicalCompilerCase']
        assert '/audio2 remains unavailable/' in retained['error']
        return dict(receipt=receipts['currentNegatives'],originalCounts=counts,categories=categories,
            originalCompilerFailure=retained,ignoredRustUnaccepted=112,selectedAudioIgnoresUnaccepted=3,
            scope='Original resource/PCM/unique-capacity/cancel/stale/device-unavailable/no-false-playing assertions. Backend failures are injected; not physical unplug/acoustic recovery. Original aggregate progress32/2 fields are historical copied metadata, not current progress or acceptance.')

    def lifecycle():
        studio=closure(receipts['studioResourceAudit']);native=closure(receipts['nativeResourceAudit'])
        assert studio['cases'][3]['details']['observation']['cycles']==39
        assert native['cases'][2]['details']['observation']['cycles']==30
        failure=closure(receipts['studioClockFailure'],'FAIL')
        assert failure['cases']==[] and 'SOURCE_CALL_TICK' in failure['error']
        raw=read(config['studioRaw'])
        calls=[e for e in raw['final']['events'] if e['op'] in ['start','stop']]
        assert len(calls)==192
        seek=calls[96:160]
        assert len(seek)==64 and all(e['observedTick']==540 for e in seek)
        assert [e['op'] for e in seek]==['stop','start']*32
        assert all(abs(e['args'][1]-(12000+800)/48000)<=1/48000 for e in seek if e['op']=='start')
        return dict(studioCycles=39,nativeCycles=30,currentRetirementScopes=[receipts['studioResourceAudit'],receipts['nativeResourceAudit']],
            sourceClockFailure=receipts['studioClockFailure'],observedSeekTag=540,
            sourceOffsetMatchesCommitted541=True,sourceCallTickProof='NOT_PROVEN_BY_INDEPENDENT_PUBLICATION_SUBSCRIBER',
            physicalEndpointCount=raw['observerReady']['endpointCount'],distinctPhysicalSwitch='NOT_RUN',
            scope='Existing complete retirement scopes and new192 source calls retained. The independent last-publication tag is not a causal snapshot-to-source timestamp; no old/raw fields corrected or control FAIL relabelled.')

    def work():
        output=closure(receipts['output']);cache_report=closure(receipts['pcmCache'])
        vector(output['cases'],config['expectedOutputIds'])
        assert len(cache_report['cases'])==7 and all(c['status']=='PASS' for c in cache_report['cases'])
        runtime=[]
        for c in output['cases'][-3:]:
            d=c['details'];assert d['actualRuntime'] and d['actualPcm'] and d['ticks']==720
            assert d['work']['decodes']==4 and d['work']['residentBytes']==1536000
            assert d['work']['queuedOperations']==d['work']['activeOperations']==d['work']['decodeLanes']==0
            runtime.append(dict(batch=d['batch'],ticks=720,work=d['work'],device=d['device']))
        assert [r['batch'] for r in runtime]==[1,4,8]
        raw=read(config['studioRaw'])
        assert raw['final']['decodes']==4 and raw['final']['starts']==96
        return dict(actualRuntimeWithInjectedDevice=runtime,pcmCache=receipts['pcmCache'],
            actualStudioDecodes=4,actualStudioStarts=96,
            currentStudioAudioQueueAndMixWork='NOT_MEASURED_IN_THIS_CAPTURE',
            sourceInputDuringPendingDecode='NOT_MEASURED_IN_THIS_CAPTURE',
            qualification='NOT_RUN',
            scope='Component32voice sharedPCM/queue/one-lane bounds and real Studio aggregate decode counts only. Requires actual mixed-host work/input applicability before C4; not a demand for later P86 RSS/GPU qualification.')

    case('P85-02-C1',signal);case('P85-02-C2',negatives);case('P85-02-C3',lifecycle);case('P85-02-C4',work)
    validation_error=None
    try:write(out/'admission-controls.json',dict(status='PASS',cases=rejection_controls(cases,config)))
    except Exception:validation_error=traceback.format_exc()
    changed=[p for p,h in bindings.items() if hashlib.sha256(Path(p).read_bytes()).hexdigest()!=h]
    for label,path in [('plan','docs/design/ENGINE-FUNCTIONAL-PLAN.json'),('board','lib/roadmap.ts')]:
        full=str((ROOT/path).resolve())
        if full in bindings:
            h=bindings.pop(full);snapshot=out/(label+'-at-execution'+Path(path).suffix)
            snapshot.write_bytes((ROOT/path).read_bytes());bind(snapshot,h)
    report=dict(version='engine-functional-evidence/1',plan='engine-functional-r11-r18/1',round='R16',
        identity='r16-game-ui-audio/1',task='P85-02',scope='FOUR_ORIGINAL_AUDIO_CASES_WITH_EXPLICIT_INCOMPLETE_HARDWARE_AND_WORK_COVERAGE',
        status='PASS' if all(c['status']=='PASS' for c in cases) and not changed and not validation_error else 'FAIL',
        cases=cases,failures=[c for c in cases if c['status']!='PASS'],skips=[],changedInputs=changed,
        hashes=bindings,sourceSnapshots={},artifactHashes={str(p):sha(p) for p in out.iterdir() if p.is_file()},
        command=['python','-X','utf8','scripts/engine/check-p85-audio.py'],versions=dict(python=sys.version),
        qualification='NOT_RUN',admissionValidationError=validation_error,
        formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourPlanCasesNOT_RUN')
    write(out/'result.json',report)
    print(json.dumps(dict(path=str(out/'result.json'),status=report['status'],cases=[c['status'] for c in cases],bindings=len(bindings),changedInputs=len(changed))))
    return 0 if report['status']=='PASS' else 1
if __name__=='__main__':raise SystemExit(main())
