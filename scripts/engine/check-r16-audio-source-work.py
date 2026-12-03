"""Audit direct source clocks/work while retaining every acoustic failure."""
import cmath
import copy
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import traceback
from studio_audio_control_clocks import check_controls

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-audio-source-work'
cache={};bindings={}
def sha(p):
    full=(ROOT/p).resolve()
    if full not in cache:
        with full.open('rb') as f:cache[full]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[full]
def bind(p,h=None):
    actual=sha(p);assert h is None or actual==h,str(p)
    bindings[str((ROOT/p).resolve())]=actual
def read(p):bind(p);return json.loads((ROOT/p).read_text(encoding='utf8'))
def admitted(p,status='PASS'):
    r=read(p);assert r['status']==status and not r.get('skips') and not r.get('changedInputs'),p
    for field in ['hashes','artifactHashes']:
        for q,h in r.get(field,{}).items():bind(q,h)
    return r
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

def association(capture):
    ledger=capture['sourceWork']
    assert not ledger['overflow'] and not ledger['errors'] and ledger['ownerCount']==1
    assert ledger['bytes']<=2097152 and len(ledger['events'])<=8192
    assert [e['index'] for e in ledger['events']]==list(range(len(ledger['events'])))
    calls=[e for e in capture['final']['events'] if e['op'] in ['start','stop']]
    direct=[e for e in ledger['events'] if e['op'] in ['source-start','source-stop']]
    assert len(calls)==len(direct)==192
    first=capture['final']['publications'][0]
    assert first['tick']==1
    voices={v['id'] for v in first['audio']['snapshot']['payload']['voices']}
    assert voices=={'voice:neutral-'+str(i).zfill(2) for i in range(32)}
    derived=copy.deepcopy(capture)
    changed=[e for e in derived['final']['events'] if e['op'] in ['start','stop']]
    for original,source,event in zip(calls,direct,changed):
        assert source['voice'] in voices and source['generation']==1 and source['owner']==1
        assert source['session']==first['session'] and isinstance(source['tick'],int)
        assert source['op']=='source-'+original['op']
        if original['op']=='start':
            assert original['args']==[0,source['seconds']]
            assert original['frames']==source['frames']==48000 and original['rate']==source['rate']==48000
            assert source['loop'] is True
            assert source['clip']=='clip:tone-'+str(int(source['voice'].split('-')[-1])%4)
        event['originalObservedTick']=event['observedTick']
        event['observedTick']=source['tick']
    for phase in [direct[:32],direct[32:64],direct[64:96],direct[96:160:2],direct[97:160:2],direct[160:]]:
        assert len(phase)==32 and {e['voice'] for e in phase}==voices
    detail=check_controls(derived)
    return derived,dict(**detail,association='Exact ordered1:1 direct source records; detached comparison only',
        directSeekTick=541,rawObservedTicksUnmodified=True,deviceGenerationScope='Local AudioOutput device generation, distinct from runtime generation')

def work(capture):
    events=capture['sourceWork']['events']
    numeric=['loads','decodes','starts','gainWrites','plans','catalogComparisons','residentBytes','reservedBytes','activeVoices','generation','queuedOperations','activeOperations','decodeLanes']
    for row in events:
        w=row['work']
        assert all(isinstance(w[k],int) and w[k]>=0 for k in numeric)
        assert w['queuedOperations']<=4 and w['activeOperations']<=1 and w['decodeLanes']<=1 and w['activeVoices']<=32
    for op in ['load-begin','load-return','decode-begin','decode-return']:
        rows=[e for e in events if e['op']==op]
        assert len(rows)==4 and {e['clip'] for e in rows}=={'clip:tone-'+str(i) for i in range(4)}
    completed=max(e['atMs'] for e in events if e['op']=='decode-return')
    hot=[e for e in events if e['atMs']>completed]
    assert hot and all(e['work']['loads']==e['work']['decodes']==4 for e in hot)
    assert max(e['work']['residentBytes'] for e in events)==1536000
    assert max(e['work']['activeVoices'] for e in events)==32
    terminal=events[-1];assert terminal['op']=='retired' and terminal['disposed'] is True
    assert all(terminal['work'][k]==0 for k in ['residentBytes','reservedBytes','activeVoices','queuedOperations','activeOperations','decodeLanes'])
    return dict(loads=4,decodes=4,hotRepeatedDecode=0,sharedPcmPeakBytes=1536000,
        reservedPeakBytes=max(e['work']['reservedBytes'] for e in events),activeVoicesPeak=32,
        queuedPeak=max(e['work']['queuedOperations'] for e in events),activeOperationPeak=max(e['work']['activeOperations'] for e in events),
        decodeLanePeak=max(e['work']['decodeLanes'] for e in events),starts=terminal['work']['starts'],gainWrites=terminal['work']['gainWrites'],
        terminalWork=terminal['work'],observerElapsedMs=capture['sourceWork']['elapsedMs'],
        mixerScope='Actual32 WebAudio live cursors/control gain writes; external audio callback sample-mix CPU/work not exposed or measured',
        nativePlayerQueueAndMixWork='NOT_MEASURED_BY_THIS_STUDIO_METHOD',qualification='NOT_RUN')

def input_pending(capture):
    p=capture['pendingInput'];events=capture['sourceWork']['events'];expected=p['expected']
    assert p['reply']['ok'] and p['before']['work']['decodeLanes']==p['after']['work']['decodeLanes']==1
    assert p['after']['atMs']>=p['before']['atMs']
    first=capture['final']['publications'][0]
    assert expected['sessionId']==first['session'] and expected['generation']==first['generation']
    ipc=capture['addressedInputs'];assert len(ipc)==1
    assert ipc[0]['args']==[p['input'],expected] and ipc[0]['reply']==p['reply'] and 'after' in ipc[0] and 'error' not in ipc[0]
    assert p['reply']['value']['auditId'] and p['reply']['value']['inputSequence']==1
    assert p['input']==dict(action='ui:activate',value=1,source='automation')
    spans=[]
    for begin in events:
        if begin['op'] not in ['load-begin','decode-begin']:continue
        end=next(e for e in events[begin['index']+1:] if e['op']==begin['op'].replace('begin','return') and e['clip']==begin['clip'])
        if begin['atMs']<=p['before']['atMs']<=p['after']['atMs']<=end['atMs']:
            spans.append(dict(operation=begin['op'],clip=begin['clip'],beginMs=begin['atMs'],endMs=end['atMs']))
    assert spans,'INPUT_NOT_ENCLOSED_BY_ACTUAL_PENDING_IO'
    return dict(elapsedMs=p['after']['atMs']-p['before']['atMs'],spans=spans,
        expected=expected,auditId=p['reply']['value']['auditId'],tick=p['reply']['value']['tick'],
        scope='Actual addressed renderer runtimeInput automation IPC acknowledged while ordinary resource load awaits; not a physical/DOM keyboard or SDK effect assertion',qualification='NOT_RUN')

def main():
    capture_path,signal_path=sys.argv[1:]
    gate=admitted(capture_path);assert len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'
    raw_path=Path(gate['cases'][0]['details']['destination'])/'result.json';raw=read(raw_path)
    assert raw['status']=='CAPTURED_NOT_QUALIFIED' and raw['lastTick']>=700
    signal=admitted(signal_path,'FAIL')
    assert len(signal['cases'])==15 and signal['failures']==['resumed','post-seek-gain-only','master-half-once']
    out=Path(tempfile.mkdtemp(prefix='audit-',dir=BASE));cases=[]
    derived,clocks=association(raw);cost=work(raw);inp=input_pending(raw)
    write(out/'detached-source-clock-comparison.json',derived)
    cases.extend([dict(id='direct-ordered-source-to-original-call-clock-association',status='PASS',details=clocks),
        dict(id='actual-Studio-shared-PCM-hot-decode-queue-and-retirement',status='PASS',details=cost),
        dict(id='addressed-input-acknowledges-inside-actual-pending-resource-load',status='PASS',details=inp)])
    controls=[]
    checks=[('missing-direct-call',association,lambda v:v['sourceWork']['events'].pop(next(i for i,e in enumerate(v['sourceWork']['events']) if e['op']=='source-start'))),
        ('unknown-voice',association,lambda v:next(e for e in v['sourceWork']['events'] if e['op']=='source-start').update(voice='unknown')),
        ('stale-device-generation',association,lambda v:next(e for e in v['sourceWork']['events'] if e['op']=='source-start').update(generation=0)),
        ('wrong-source-offset',association,lambda v:next(e for e in v['sourceWork']['events'] if e['op']=='source-start').update(seconds=99)),
        ('overflow-hidden',association,lambda v:v['sourceWork'].update(overflow=True)),
        ('diagnostic-error-hidden',association,lambda v:v['sourceWork'].update(errors=['FAIL'])),
        ('hot-extra-decode',work,lambda v:v['sourceWork']['events'][-1]['work'].update(decodes=5)),
        ('missing-PCM-peak',work,lambda v:[e['work'].update(residentBytes=0) for e in v['sourceWork']['events']]),
        ('unbounded-operation-queue',work,lambda v:v['sourceWork']['events'][0]['work'].update(queuedOperations=5)),
        ('incomplete-retirement',work,lambda v:v['sourceWork']['events'][-1]['work'].update(activeVoices=1)),
        ('late-acknowledgement',input_pending,lambda v:v['pendingInput']['after'].update(atMs=1e9)),
        ('wrong-runtime-generation',input_pending,lambda v:v['pendingInput']['expected'].update(generation=999)),
        ('unaddressed-input',input_pending,lambda v:v['addressedInputs'][0]['args'][1].update(projectRoot='different')),
        ('false-input-success',input_pending,lambda v:v['pendingInput']['reply'].update(ok=False))]
    for name,check,mutate in checks:
        value=copy.deepcopy(raw);mutate(value)
        try:check(value)
        except (AssertionError,KeyError,StopIteration):controls.append(dict(id=name,status='PASS'))
        else:raise AssertionError('FALSE_MEASUREMENT_ACCEPTED: '+name)
    cases.append(dict(id='fourteen-corrupted-measurement-rejections',status='PASS',details=controls))
    # An explanatory calculation, not an acoustic observation or exclusive cause proof.
    calls=[e for e in raw['final']['events'] if e['op'] in ['start','stop']]
    sources=[e for e in raw['sourceWork']['events'] if e['op'] in ['source-start','source-stop']]
    def coherence(offset,count):
        times=[e['contextTime'] for e,s in zip(calls[offset:offset+count],sources[offset:offset+count]) if e['op']=='start' and s['clip']=='clip:tone-2']
        assert len(times)==8
        return dict(contextTimes=times,coherence=abs(sum(cmath.exp(-2j*math.pi*880*t) for t in times))/8)
    initial=coherence(0,32);resume=coherence(64,32)
    measured=next(w for w in signal['windows'] if w['actionTick']==510)['gainRatios'][0][2]
    diagnosis=dict(toneHz=880,initial=initial,resume=resume,
        predictedRatioFromPreCallContextClock=resume['coherence']/initial['coherence'],measuredLeftGainRatio=measured,
        inference='Same-clip starts observe different AudioContext quanta initially and a common quantum on resume. Phasor cancellation is consistent with the retained gain failure; pre-call contextTime is not the actual source render-start frame. Instrument overhead/ordinary host behavior are not separated, so no exclusive product cause or fix claimed.')
    cases.append(dict(id='original-fifteen-signal-checks-retained',status='FAIL',details=dict(receipt=signal_path,passed=12,failures=signal['failures'],diagnosis=diagnosis)))
    bind(__file__);bind('scripts/engine/studio_audio_control_clocks.py');bind('scripts/engine/audio2_signal_measurement.py')
    changed=[p for p,h in bindings.items() if hashlib.sha256(Path(p).read_bytes()).hexdigest()!=h];assert not changed
    result=dict(identity='r16-studio-audio-source-work-audit/1',status='FAIL',cases=cases,failures=[c for c in cases if c['status']=='FAIL'],
        hashes=bindings,artifactHashes={str(out/'detached-source-clock-comparison.json'):sha(out/'detached-source-clock-comparison.json')},
        changedInputs=[],skips=[],qualification='NOT_RUN',productChange=False,
        formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN',
        scope='Actual Studio direct clock and work/input diagnostics; three original acoustic gain failures retained. No observer neutrality, native-mixer work, distinct-device or formal audio acceptance.')
    write(out/'result.json',result)
    print(json.dumps(dict(path=str(out/'result.json'),status=result['status'],cases=[c['status'] for c in cases],bindings=len(bindings),inputMs=inp['elapsedMs'],sharedPcmBytes=cost['sharedPcmPeakBytes'],seekTick=541)))
    return 1
if __name__=='__main__':raise SystemExit(main())
