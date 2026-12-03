"""Correlate all120 input commits with bounded actual request stages."""
import copy
import hashlib
import json
import math
import pathlib
import sys

raw_path=pathlib.Path(sys.argv[1]).resolve()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
raw=read(raw_path); request_path=raw_path.parent/'input-host-requests.json'; trace=read(request_path)
roles=['native-wait','native-parse','native-request','admission','projection','pose-admission','presentation','reply-pack']


def validate(t):
    assert t['identity']=='n08-input-request-stages/1' and t['overflow']==0
    assert 0<len(t['rows'])<=8192 and len(raw['inputs'])==120
    assert len({r['session'] for r in t['rows']})==1, 'This diagnostic is limited to one measured session'
    assert len({r['id'] for r in t['rows']})==len(t['rows'])
    cohort=[]
    for input_row in raw['inputs']:
        matches=[r for r in t['rows'] if r['tick']==input_row['ack']['tick']+1]
        assert len(matches)==1
        r=matches[0];w=r['worker']
        assert r['op']=='advanceSummary'
        assert all(math.isfinite(r[k]) for k in ['sent','received','finished'])
        assert r['sent']<=r['received']<=r['finished']
        assert w['overflow']==0 and 0<len(w['rows'])<=32
        assert [s['stage'] for s in w['rows']]==roles
        assert math.isfinite(w['started']) and math.isfinite(w['finished']) and w['started']<=w['finished']
        for phase in w['rows']:
            assert all(math.isfinite(phase[k]) for k in ['start','end'])
            assert w['started']<=phase['start']<=phase['end']<=w['finished']
        by={s['stage']:s for s in w['rows']}
        assert by['native-request']['start']<=by['native-wait']['start']
        assert by['native-wait']['end']<=by['native-parse']['start']<=by['native-parse']['end']<=by['native-request']['end']
        last=by['native-request']['end']
        for name in roles[3:]:
            assert last<=by[name]['start'];last=by[name]['end']
        # Subtract durations only; main and worker absolute timestamps are never compared.
        residual=r['received']-r['sent']-(w['finished']-w['started'])
        assert residual>=0
        cohort.append(dict(tick=r['tick'],hostRoundtripMs=r['finished']-r['sent'],hostAcceptMs=r['finished']-r['received'],
            workerTotalMs=w['finished']-w['started'],outsideWorkerAndHostAcceptMs=residual,
            phases={s['stage']:s['end']-s['start'] for s in w['rows']}))
    return cohort


cohort=validate(trace); selected=next(i for i,r in enumerate(trace['rows']) if r['tick']==cohort[0]['tick'])
negative=[]
for name,change in [
 ('overflow',lambda t:t.update(overflow=1)),
 ('wrong-tick',lambda t:t['rows'][selected].update(tick=-1)),
 ('duplicate-request',lambda t:t['rows'].append(t['rows'][selected])),
 ('missing-phase',lambda t:t['rows'][selected]['worker']['rows'].pop()),
 ('worker-overflow',lambda t:t['rows'][selected]['worker'].update(overflow=1)),
 ('reversed-host-time',lambda t:t['rows'][selected].update(finished=-1)),
 ('nonfinite-worker-time',lambda t:t['rows'][selected]['worker']['rows'][0].update(end=float('nan'))),
 ('false-phase-order',lambda t:t['rows'][selected]['worker']['rows'][0].update(stage='projection')),
]:
    damaged=copy.deepcopy(trace);change(damaged)
    try:validate(damaged)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)


def stats(v):
    v=sorted(v);return dict(samples=len(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])


record=dict(identity='n08-input-request-stages-analysis/1',status='FULL120_REQUEST_STAGES_VALIDATED',qualification='NOT_RUN',
    summary={k:stats([r[k] for r in cohort]) for k in ['hostRoundtripMs','hostAcceptMs','workerTotalMs','outsideWorkerAndHostAcceptMs']},
    phases={k:stats([r['phases'][k] for r in cohort]) for k in roles},cohort=cohort,negativeControls=negative,
    limits=['Native wait includes native execution, pipe transport and Worker scheduling; not pure simulation time.',
        'Native-request contains native-wait and parse. Nested percentiles must not be added.',
        'Residual subtracts interval durations, not cross-clock absolute timestamps; includes dispatch, cloning and scheduling, not pure IPC.',
        'Diagnostic input pass is not an uninstrumented improvement or full N08 qualification.'],
    hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in [raw_path,request_path,pathlib.Path(__file__).resolve()]})
target=raw_path.parent/'input-request-stages-analysis.json';assert not target.exists()
target.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(path=str(target),summary=record['summary'],phases=record['phases'],negativeControls=len(negative))))
