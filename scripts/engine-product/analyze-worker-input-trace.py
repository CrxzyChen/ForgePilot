"""Worker durations join exact main owner/request/input; never align clocks."""
import copy,hashlib,importlib.util,json,sys
from pathlib import Path
helper=Path(__file__).with_name('analyze-host-input-trace.py')
spec=importlib.util.spec_from_file_location('host_analysis',helper);host=importlib.util.module_from_spec(spec);spec.loader.exec_module(host)
NAMES=['received','nativeRequest','serializeBegin','serializeEnd','utf8Begin','parseBegin','parseEnd','nativeReturned','validated','projected','rendered','posesAccepted','sessionReturned','presentationBuilt','encoded','beforePost']
LABELS=['requestPreparation','clientAdmission','jsonSerialize','nativeRequestUntilCompleteFrame','utf8AndScan','jsonParse','nativeReturnContinuation','validateAdvance','projectDelta','presentationAdapters','controllerPoseAdmission','sessionReturn','buildPresentation','encodePresentation','transferBufferLookup']

def analyze(raw,trace):
    joined=host.analyze(raw,trace);rows=[]
    replies=[e for e in trace['rows'] if e.get('worker')]
    assert len(replies)==120
    for h in joined:
        reply=host.unique([r for r in replies if r['id']==h['request'] and r['owner']==h['owner']])
        w=reply['worker'];assert w['id']==h['request'] and w['tick']==h['tick'] and reply['tick']==h['committedTick']
        stages=w['stages'];assert [s[0] for s in stages]==NAMES
        assert all(a[1]<=b[1] for a,b in zip(stages,stages[1:])), 'WORKER_CLOCK_ORDER'
        phases={name:b[1]-a[1] for name,a,b in zip(LABELS,stages,stages[1:])}
        total=stages[-1][1]-stages[0][1];assert abs(sum(phases.values())-total)<1e-7
        rows.append(dict(index=h['index'],request=h['request'],tick=h['tick'],workerTotalMs=total,phasesMs=phases,mainRoundTripMs=h['phasesMs']['workerNativeTransportAndDispatch']))
    return rows

if __name__=='__main__':
    p=Path(sys.argv[1]).resolve();raw=json.loads(p.read_text(encoding='utf-8'));t=p.parent/'host-input-trace.json';trace=json.loads(t.read_text(encoding='utf-8'));rows=analyze(raw,trace);controls=[]
    def reject(name,fn):
        changed=copy.deepcopy(trace);w=next(e['worker'] for e in changed['rows'] if e.get('worker'));fn(w)
        try:analyze(raw,changed)
        except (AssertionError,IndexError):controls.append(dict(name=name,status='REJECTED'))
        else:raise AssertionError('NEGATIVE_ACCEPTED:'+name)
    reject('wrong-request',lambda w:w.update(id=-1))
    reject('wrong-tick',lambda w:w.update(tick=-1))
    reject('missing-parse',lambda w:w['stages'].pop(6))
    reject('duplicate-stage',lambda w:w['stages'].append(w['stages'][-1]))
    reject('clock-reversal',lambda w:w['stages'][0].__setitem__(1,1e12))
    result=dict(identity='n08-worker-input-analysis/1',status='PASS',qualification='NOT_RUN',inputs=120,raw=str(p),workerTotalMs=host.stats([r['workerTotalMs'] for r in rows]),mainRoundTripMs=host.stats([r['mainRoundTripMs'] for r in rows]),phasesMs={k:host.stats([r['phasesMs'][k] for r in rows]) for k in LABELS},rows=rows,negativeControls=controls,
        limits=['Native request until complete frame includes queue/serialization exit/pipe/native execution/worker scheduling; not pure native CPU','Worker GC not separately measured; browser/main GC evidence has different scope','All durations computed inside their owning clock; no absolute cross-clock subtraction','No production optimization inferred from small decode cost'],hashes={str(f):hashlib.sha256(f.read_bytes()).hexdigest() for f in [p,t,helper,Path(__file__).resolve()]})
    output=p.parent/'worker-input-analysis.json';output.write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps({k:v for k,v in result.items() if k not in ['rows','hashes']}))
