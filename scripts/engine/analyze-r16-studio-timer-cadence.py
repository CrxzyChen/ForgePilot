"""Audit bounded host timer diagnostics, retaining the diagnostic-only scope."""
import collections
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def stats(v):
    v = sorted(v)
    return {'samples': len(v), 'meanMs': sum(v)/len(v), 'p95Ms': v[math.ceil(.95*len(v))-1],
            'p99Ms': v[math.ceil(.99*len(v))-1], 'minMs': v[0], 'maxMs': v[-1]} if v else {'samples': 0}


gate_path = Path(sys.argv[1]); gate = read(gate_path)
root = Path(gate['cases'][-1]['details']['receipt']).parent
r = read(root/'result.json'); timer = read(root/'timers.json')
base = Path('artifacts/engine-functional/r16-studio-timer-analysis'); base.mkdir(parents=True,exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-',dir=base)); cases=[]


def check(name, fn):
    try: cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as e: cases.append({'id': name, 'status': 'FAIL', 'error': repr(e)})


def closure():
    assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
    for p,h in (gate['hashes']|gate['artifactHashes']).items(): assert sha(p)==h,p
    assert r['status']=='PASS' and not r['errors']
    assert not (root/'trace.json').exists()
    return {'currentHashedSourceAndArtifacts': True, 'globalChromiumTracing': False}
check('source-binary-artifact-closure',closure)


def workload():
    measured=r['measured']; rows=measured['rows']
    assert measured['lastTick']-measured['firstTick']>=600 and len(rows)>=600
    for row in rows:
        assert row['nodes']==24 and row['viewport']==[1280,720] and row['dpi']==1 and not row['errors']
        a=row['audio']; assert a['liveCursors']==a['starts']==32 and a['stops']==0 and a['decodes']==4
    publications=[p for p in r['tickPublications'] if measured['firstTick']<p['tick']<=measured['lastTick']]
    assert len(r['tickPublications'])<4000
    ticks={}
    for p in publications: ticks.setdefault(p['tick'],p)
    assert sorted(ticks)==list(range(measured['firstTick']+1,measured['lastTick']+1))
    ps=[ticks[t] for t in sorted(ticks)]
    assert all(p['status']=='running' and p['durationMs'] is not None for p in ps)
    assert r['retiredAudio']=={'starts':32,'stops':32,'decodes':4,'contexts':[],'liveCursors':0}
    assert not [p for p in r['closedTree']['processes'] if p['name'] in ('game-runtime.exe','ui-runtime-v2.exe')]
    return {'measuredCallbacks':len(rows),'committedTicks':len(ticks),'advanceDuration':stats([p['durationMs']for p in ps]),
            'publicTickArrivalInterval':stats([b['at']-a['at']for a,b in zip(ps,ps[1:])]),
            'callbackSpanMs':rows[-1]['raf']-rows[0]['raf'],'audioPairs':32}
check('every-measured-Tick-publication-and-workload-retirement',workload)


def main_timers():
    assert timer['overflow']==0 and len(timer['timers'])<=12000
    # Exact callback text is tied to the installed ordinary bundle, not a guessed source-ID label.
    bundle='\n'.join(p.read_text(encoding='utf8') for p in (root/'app/dist/electron/main').glob('*.js'))
    assert len(timer['callbackSources'])==1
    assert timer['callbackSources'][0] in bundle
    rows=[t for t in timer['timers']if 'fired'in t]
    bracket='all-observed-including-startup'
    if 'measuredMainStart'in r:
        rows=[t for t in rows if r['measuredMainStart']<=t['scheduled']<=t['fired']<=r['measuredMainEnd']]
        bracket='wholly-inside-main-monotonic-measured-window'
    assert rows and all(t['fired']<=t['returned'] and t['sourceId']==0 for t in rows)
    return {'bracket':bracket,'requests':stats([t['delay']for t in rows]),
            'actualWait':stats([t['fired']-t['scheduled']for t in rows]),
            'lateAgainstRequest':stats([t['fired']-t['scheduled']-t['delay']for t in rows]),
            'callbackSynchronousTime':stats([t['returned']-t['fired']for t in rows]),
            'cancelledTotal':sum('cancelled'in t for t in timer['timers']),
            'callbackSourceHash':hashlib.sha256(timer['callbackSources'][0].encode()).hexdigest()}
check('bounded-main-timer-source-and-actual-delivery',main_timers)


if 'workerTimers'in r:
    def worker_timers():
        rows=r['workerTimers'];assert rows==read(root/'worker-timers.json')
        assert [t['sequence']for t in rows]==list(range(600))
        assert all(t['scheduled']<=t['fired']<=t['received'] for t in rows)
        assert all(a['fired']<=b['scheduled'] and a['received']<=b['received']for a,b in zip(rows,rows[1:]))
        return {'workerWait':stats([t['fired']-t['scheduled']for t in rows]),
                'mainMessageDelivery':stats([t['received']-t['fired']for t in rows]),
                'mainArrivalInterval':stats([b['received']-a['received']for a,b in zip(rows,rows[1:])]),
                'qualification':'NOT_RUN','ownership':'Independent diagnostic Worker, terminated before ordinary runtime stop; game pacing unchanged.'}
    check('600-ordered-independent-Worker-timers-and-main-message-delivery',worker_timers)

report={'identity':'r16-studio-timer-analysis/1','status':'PASS'if all(c['status']=='PASS'for c in cases)else'FAIL',
        'qualification':'NOT_RUN','cases':cases,'root':str(root),'gate':str(gate_path),
        'hashes':{str(p):sha(p)for p in [Path(__file__),gate_path,root/'timers.json',root/'result.json']},
        'limits':'Monotonic timestamps in Node main and Worker share process origin. Main timer wrapper adds diagnostic work. Timer arrival is not CPU/GPU/frame qualification; independent Worker does not schedule authoritative game Ticks.'}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),**report}))
sys.exit(0 if report['status']=='PASS' else 1)
