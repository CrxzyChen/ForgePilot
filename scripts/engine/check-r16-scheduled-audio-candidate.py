"""Inspect actual scheduled arguments without rewriting the original clock gate."""
import copy,hashlib,json,math,sys,tempfile,traceback
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec

ROOT=Path(__file__).resolve().parents[2]
def module(name,path):
    spec=spec_from_file_location(name,ROOT/path);m=module_from_spec(spec);spec.loader.exec_module(m);return m
work_check=module('source_work','scripts/engine/check-r16-audio-source-work.py').work
input_check=module('cohort_pair','scripts/engine/check-r16-audio-cohort-control.py').input_span
bindings={}
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read(p):
    p=(ROOT/p).resolve();bindings[str(p)]=sha(p);return json.loads(p.read_text(encoding='utf8'))
def receipt(p,status):
    r=read(p);assert r['status']==status and not r.get('changedInputs') and not r.get('skips'),p
    for field in ['hashes','artifactHashes']:
        for q,h in r.get(field,{}).items():
            q=(ROOT/q).resolve();assert sha(q)==h,q;bindings[str(q)]=h
    return r

# This version has exactly one declared semantic change: inspect actual future
# endpoint deadlines in place of the original literal immediate-start assertion.
# All publication, sequence, offset, ordering and retirement assertions survive.
original=ROOT/'scripts/engine/studio_audio_control_clocks.py'
source=original.read_text(encoding='utf8')
old='assert len(args) == 2 and args[0] == 0 and math.isfinite(args[1])'
new="assert len(args) == 2 and math.isfinite(args[0]) and math.isfinite(args[1])\n                assert event['contextTime'] < args[0] <= event['contextTime'] + .020000001, 'SCHEDULED_SOURCE_DEADLINE'"
assert source.count(old)==1
namespace={};exec(compile(source.replace(old,new),str(original)+'@scheduled-inspection/2','exec'),namespace)
check_scheduled=namespace['check_controls']

def associated(raw):
    direct=[e for e in raw['sourceWork']['events'] if e['op'] in ['source-start','source-stop']]
    calls=[e for e in raw['final']['events'] if e['op'] in ['start','stop']]
    assert len(direct)==len(calls)==192,'DIRECT_SOURCE_CALL_COUNT'
    derived=copy.deepcopy(raw)
    altered=[e for e in derived['final']['events'] if e['op'] in ['start','stop']]
    voices={'voice:neutral-'+str(i).zfill(2) for i in range(32)}
    first=raw['final']['publications'][0];cohorts={}
    for d,c,a in zip(direct,calls,altered):
        assert d['op']=='source-'+c['op'] and d['voice'] in voices and d['owner']==d['generation']==1
        assert d['session']==first['session'] and isinstance(d['tick'],int)
        if c['op']=='start':
            assert c['args'][1]==d['seconds'] and c['rate']==d['rate']==c['frames']==d['frames']==48000
            assert d['loop'] is True and d['clip']=='clip:tone-'+str(int(d['voice'].split('-')[-1])%4)
            assert d['cohort'].startswith('source-cohort:')
            cohorts.setdefault(d['cohort'],[]).append((d,c))
        a['originalObservedTick']=a['observedTick'];a['observedTick']=d['tick']
    for phase in [direct[:32],direct[32:64],direct[64:96],direct[96:160:2],direct[97:160:2],direct[160:]]:
        assert len(phase)==32 and {e['voice'] for e in phase}==voices
    for rows in cohorts.values():
        assert len({c['args'][0] for d,c in rows})==1,'COHORT_DEADLINES_DIVERGED'
        assert len({d['tick'] for d,c in rows})==1,'COHORT_SNAPSHOT_DIVERGED'
        assert abs(rows[0][1]['args'][0]-rows[0][1]['contextTime']-.02)<1e-9,'FIRST_COHORT_LEAD_CHANGED'
    # Several clips can finish before one reconcile; a cohort is a reconcile,
    # not a decode. Every initial same-clip set must still share one deadline.
    initial=[(d,c) for d,c in zip(direct[:32],calls[:32])]
    for clip in ['clip:tone-'+str(i) for i in range(4)]:
        rows=[(d,c) for d,c in initial if d['clip']==clip]
        assert len(rows)==8 and len({d['cohort'] for d,c in rows})==1,'INITIAL_CLIP_COHORT_CHANGED'
    for tick in [511,541]:
        rows=[(d,c) for d,c in zip(direct,calls) if d['op']=='source-start' and d['tick']==tick]
        assert len(rows)==32 and len({d['cohort'] for d,c in rows})==1,'WARM_COHORT_MEMBERSHIP_CHANGED'
    detail=check_scheduled(derived)
    return derived,dict(**detail,cohorts=[dict(id=k,members=len(v),tick=v[0][0]['tick'],when=v[0][1]['args'][0]) for k,v in cohorts.items()],
        recordedWhenUnmodified=True,observedTickComparison='Detached ordered source association; original raw publication clock retained.')

def main():
    method_path,off_path,on_path,off_signal,on_signal,off_clock,on_clock=sys.argv[1:]
    method=read(method_path);assert method['identity']=='r16-studio-audio-scheduled-cohort-candidate/1'
    for q,h in {**method['productSources'],**method['candidateSources']}.items():assert sha(q)==h;bindings[str(Path(q).resolve())]=h
    contract=read(method['contract']);assert contract['method']['leadSeconds']==.02
    out=Path(tempfile.mkdtemp(prefix='audit-',dir=Path(method_path).resolve().parent));cases=[];artifacts={};groups=[]
    def case(name,fn):
        try:detail=fn();cases.append(dict(id=name,status='PASS',details=detail));return detail
        except Exception:cases.append(dict(id=name,status='FAIL',error=traceback.format_exc()));return None
    for name,capture_path,signal_path,clock_path in zip(['off','on'],[off_path,on_path],[off_signal,on_signal],[off_clock,on_clock]):
        gate=receipt(capture_path,'PASS');raw_path=Path(gate['cases'][0]['details']['destination'])/'result.json';raw=read(raw_path)
        assert raw['richEnabled']==(name=='on') and raw['lastTick']>=700
        signal=receipt(signal_path,'PASS');assert len(signal['cases'])==15 and not signal['failures']
        clock=receipt(clock_path,'FAIL');assert not clock['cases'] and 'args[0] == 0' in clock['error']
        case(name+'-original-fifteen-signal-windows',lambda:dict(receipt=signal_path,passed=15,failures=[]))
        case(name+'-actual-scheduled-source-clocks',lambda:check_scheduled(raw))
        case(name+'-input-ack-enclosed-by-one-actual-await',lambda:input_check(raw))
        cases.append(dict(id=name+'-original-immediate-start-clock-gate-retained',status='FAIL',details=dict(receipt=clock_path,
            reason='Original args[0]==0 assertion remains incompatible with actual scheduled when; no waiver or zero projection.',formalAdmission=False)))
        if name=='on':
            result=case('on-direct-source-cohort-association',lambda:associated(raw)[1])
            if result:
                detached,detail=associated(raw);p=out/'detached-source-clock-comparison.json'
                p.write_text(json.dumps(detached,indent=2)+'\n',encoding='utf8');artifacts[str(p)]=sha(p)
                altered_voice=lambda v:next(r for r in v['final']['publications'] if r['tick']==541)['audio']['voices'][0]['state']
                mutations=[
                    ('wrong-seek-frame',lambda v:altered_voice(v).__setitem__('positionUnits',720060)),
                    ('duplicate-source-start',lambda v:v['final']['events'].append(next(e for e in v['final']['events'] if e['op']=='start'))),
                    ('missing-semantic-voice',lambda v:next(r for r in v['final']['publications'] if r['tick']==541)['audio']['voices'].pop()),
                    ('wrong-generation',lambda v:v['final']['publications'][10].__setitem__('generation',999)),
                    ('wrong-play-sequence',lambda v:altered_voice(v).__setitem__('playSequence',2)),
                    ('wrong-source-offset',lambda v:next(e for e in v['final']['events'] if e['op']=='start' and e['observedTick']==541)['args'].__setitem__(1,.25)),
                    ('immediate-start-substitution',lambda v:next(e for e in v['final']['events'] if e['op']=='start')['args'].__setitem__(0,0)),
                    ('past-deadline',lambda v:next(e for e in v['final']['events'] if e['op']=='start')['args'].__setitem__(0,-1)),
                    ('nonfinite-deadline',lambda v:next(e for e in v['final']['events'] if e['op']=='start')['args'].__setitem__(0,float('inf'))),
                ]
                def negatives():
                    controls=[]
                    for identity,mutate in mutations:
                        value=copy.deepcopy(detached);mutate(value)
                        try:check_scheduled(value)
                        except (AssertionError,KeyError):controls.append(dict(id=identity,status='PASS',scope='Corrupted evidence rejection only'))
                        else:raise AssertionError('NEGATIVE_ACCEPTED:'+identity)
                    for identity,mutate in [
                        ('unequal-cohort-deadline',lambda v:[e for e in v['final']['events'] if e['op']=='start'][1]['args'].__setitem__(0,[e for e in v['final']['events'] if e['op']=='start'][1]['args'][0]-.001)),
                        ('unknown-direct-voice',lambda v:next(e for e in v['sourceWork']['events'] if e['op']=='source-start').update(voice='unknown'))]:
                        value=copy.deepcopy(raw);mutate(value)
                        try:associated(value)
                        except (AssertionError,KeyError):controls.append(dict(id=identity,status='PASS',scope='Corrupted evidence rejection only'))
                        else:raise AssertionError('NEGATIVE_ACCEPTED:'+identity)
                    return controls
                case('original-six-and-five-scheduled-corruption-controls',negatives)
            case('on-ordinary-work-PCM-queue-and-retirement',lambda:work_check(raw))
        groups.append(dict(name=name,capture=capture_path,raw=str(raw_path),lastTick=raw['lastTick'],signal=signal_path,
            signalPassed=15,originalClock=clock_path,originalClockStatus='FAIL',inputAckMs=raw['pendingInput']['after']['atMs']-raw['pendingInput']['before']['atMs']))
    for p in [__file__,original,ROOT/'scripts/engine/check-r16-audio-source-work.py',ROOT/'scripts/engine/check-r16-audio-cohort-control.py']:
        bindings[str(Path(p).resolve())]=sha(p)
    changed=[p for p,h in bindings.items() if sha(p)!=h];assert not changed
    report=dict(identity='r16-scheduled-audio-candidate-diagnostic/1',status='FAIL',qualification='NOT_RUN',cases=cases,
        failures=[c for c in cases if c['status']=='FAIL'],skips=[],changedInputs=[],hashes=bindings,artifactHashes=artifacts,groups=groups,
        originalClockInspectionPatch=dict(source=str(original),original=old,replacement=new),
        rootProductChanged=False,adoption='NOT_ADOPTED',actualDistinctDeviceSwitch='NOT_RUN',
        scope='One candidate off/on pair,30 original signal windows. Scheduled clock inspection is versioned diagnostic; original clock failures retained, no formal criteria substitution.',
        formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN')
    (out/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    print(json.dumps(dict(path=str(out/'result.json'),status=report['status'],cases=[(c['id'],c['status']) for c in cases],bindings=len(bindings))))
    return 1
if __name__=='__main__':raise SystemExit(main())
