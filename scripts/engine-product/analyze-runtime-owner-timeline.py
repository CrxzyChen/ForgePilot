"""Identity-bound Node thread stages; capture/renderer clocks stay separate."""
from pathlib import Path
import copy, hashlib, json, math, re, statistics, sys

path = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
raw = read(path)
trace_paths=[p for p in sorted(path.parent.glob('runtime-owner-timeline-*.json'))
    if re.fullmatch(r'runtime-owner-timeline-\d+-\d+\.json',p.name)]
traces = [read(p) for p in trace_paths]

def analyze(raw, traces):
    assert raw['status']=='PASS' and len(raw['inputs'])==120
    ledger=raw['ledger']['report']
    assert ledger['closed'] and ledger['status']=='COMPLETE' and ledger['omitted']==0
    commits={r['tick']:r for r in ledger['commits']}
    assert len(commits)==len(ledger['commits'])
    assert len(traces)==2
    main = next(t for t in traces if t['threadId']==0)
    owner = next(t for t in traces if any(r[0]=='owner-accepted' for r in t['rows']))
    assert main['pid']==owner['pid'] and main['timeOrigin']==owner['timeOrigin']
    for t in traces:
        assert t['version']=='n08-runtime-owner-timeline/1' and t['overflow']==0
        assert 0<len(t['rows'])<=30000
        times=[r[1] for r in t['rows']]
        assert all(math.isfinite(v) for v in times)
        assert times==sorted(times)
    def one(t, kind, predicate):
        rows=[r for r in t['rows'] if r[0]==kind and predicate(r)]
        assert len(rows)==1,(kind,len(rows))
        return rows[0]
    def first(t, kind, predicate):
        rows=[r for r in t['rows'] if r[0]==kind and predicate(r)]
        assert rows,kind
        return rows[0]
    result=[]
    for inp in raw['inputs']:
        ack=inp['ack']; seq=ack['inputSequence']; audit=ack['auditId']; tick=ack['tick']
        identity=lambda r:r[3]==seq and r[5]==audit
        a=one(owner,'owner-accepted',identity)
        assert a[2]==tick
        request=a[4]
        sent=one(main,'main-send',lambda r:r[4]==request)
        received=one(owner,'owner-input',lambda r:r[4]==request)
        acknowledged=one(main,'main-ack',identity)
        assert acknowledged[4]==request and acknowledged[2]==tick
        start=one(owner,'advance-start',identity)
        reply=one(owner,'advance-received',identity)
        assert start[2]==reply[2]==tick
        encode=first(owner,'owner-encode',lambda r:identity(r) and r[2]>=tick+1 and r[1]>=reply[1])
        posted=first(owner,'owner-posted',lambda r:identity(r) and r[2]==encode[2] and r[1]>=encode[1])
        main_receive=first(main,'main-receive',lambda r:identity(r) and r[2]==encode[2] and r[1]>=encode[1])
        published=first(main,'main-published',lambda r:identity(r) and r[2]==encode[2] and r[1]>=main_receive[1])
        times=[sent[1],received[1],a[1],start[1],reply[1],encode[1],main_receive[1],published[1]]
        assert times==sorted(times),(seq,times)
        phases=dict(zip(['mainToOwner','ownerInputAdmission','acceptedToAdvance','advanceAwait',
            'replyToEncode','encodeThroughMainReceive','mainProjectionAndPublish'],
            [b-a for a,b in zip(times,times[1:])]))
        total=published[1]-sent[1]
        assert abs(sum(phases.values())-total)<1e-6
        assert acknowledged[1]>=a[1] and posted[1]>=encode[1]
        simulation=commits[tick+1]['simulationMs']
        assert math.isfinite(simulation) and 0<=simulation<=phases['advanceAwait']
        prior=[r for r in owner['rows'] if r[0]=='advance-start' and r[2]==tick-1 and r[5]==audit]
        prior_reply=[r for r in owner['rows'] if r[0]=='advance-received' and r[2]==tick-1 and r[5]==audit]
        in_flight=len(prior)==len(prior_reply)==1 and prior[0][1]<=received[1]<prior_reply[0][1]
        result.append(dict(sequence=seq,tick=tick,publishedTick=encode[2],request=request,phases=phases,
            mainSendToPublishedMs=total,ownerEncodingAndPostMs=posted[1]-encode[1],
            mainAckMs=acknowledged[1]-sent[1],simulationMs=simulation,
            awaitOutsideSimulationMs=phases['advanceAwait']-simulation,
            previousTickRequestInFlightAtInput=in_flight))
    assert len({(r['request'],r['sequence']) for r in result})==120
    return result

rows=analyze(raw,traces)
controls=[]
def reject(name, edit):
    broken=copy.deepcopy(traces)
    edit(broken)
    try: analyze(raw,broken)
    except (AssertionError,StopIteration,KeyError):
        controls.append(name)
    else: raise AssertionError('Negative control accepted: '+name)
def owner(ts):return next(t for t in ts if any(r[0]=='owner-accepted' for r in t['rows']))
def accepted(ts):return next(r for r in owner(ts)['rows'] if r[0]=='owner-accepted')
reject('different-process',lambda ts:owner(ts).__setitem__('pid',-1))
reject('different-time-origin',lambda ts:owner(ts).__setitem__('timeOrigin',owner(ts)['timeOrigin']+1))
reject('overflow',lambda ts:owner(ts).__setitem__('overflow',1))
reject('missing-input',lambda ts:owner(ts)['rows'].remove(accepted(ts)))
reject('wrong-request',lambda ts:accepted(ts).__setitem__(4,-123))
reject('wrong-audit',lambda ts:accepted(ts).__setitem__(5,'wrong-audit'))
reject('wrong-target-tick',lambda ts:accepted(ts).__setitem__(2,-1))
reject('duplicate-input',lambda ts:owner(ts)['rows'].append(copy.deepcopy(accepted(ts))))
def stats(v):
    s=sorted(v)
    return dict(mean=statistics.mean(s),p95=s[math.ceil(len(s)*.95)-1],maximum=s[-1])
summary={k:stats([r['phases'][k] for r in rows]) for k in rows[0]['phases']}
for k in ['mainSendToPublishedMs','ownerEncodingAndPostMs','mainAckMs','simulationMs','awaitOutsideSimulationMs']:
    summary[k]=stats([r[k] for r in rows])
hashes={str(p):sha(p) for p in [path,Path(__file__).resolve(),*trace_paths]}
out=dict(identity='n08-runtime-owner-timeline-analysis/1',status='VALIDATED_DIAGNOSTIC',samples=120,
    pid=traces[0]['pid'],timeOrigin=traces[0]['timeOrigin'],negativeControls=controls,summary=summary,rows=rows,hashes=hashes,
    previousTickRequestInFlightAtInput=sum(r['previousTickRequestInFlightAtInput'] for r in rows),
    scope='Same-PID and identical-timeOrigin Node thread measurements. advanceAwait includes native scheduled pacing, execution and reply delivery; not pure native execution. Encoding/post duration overlaps encodeThroughMainReceive. Main publication is not renderer delivery, GPU completion or physical display. Instrumented run is not performance qualification.')
target=path.parent/'runtime-owner-timeline-analysis.json'
target.write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(dict(result=str(target),summary=summary,negativeControls=controls)))
