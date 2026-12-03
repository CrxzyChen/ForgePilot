"""Exact input/request join on one clock; worker/native wait remains aggregate."""
import copy,hashlib,json,math,statistics,sys
from pathlib import Path

def unique(rows):
    assert len(rows)==1, ('NON_UNIQUE_EVENT',len(rows))
    return rows[0]

def analyze(raw,trace):
    assert trace['version']=='n08-host-input-trace/1' and trace['clock']=='electron-main-performance'
    assert trace['overflow']==0 and len(trace['rows'])<=16384
    events=trace['rows']; rows=[]
    assert all(math.isfinite(e['t']) for e in events)
    for item in raw['inputs']:
        ack=item['ack']; seq=ack['inputSequence']; audit=ack['auditId']
        accept=unique([e for e in events if e['kind']=='accept' and e['sequence']==seq and e['auditId']==audit])
        owner=accept['owner']; assert accept['tick']==ack['tick']
        scope=[e for e in events if e.get('owner')==owner]
        queued=unique([e for e in scope if e['kind']=='queueReturn' and e['sequence']==seq and e['auditId']==audit])
        advance=unique([e for e in scope if e['kind']=='advanceBegin' and e['auditId']==audit and any(seq in x for x in e['sequences'])])
        assert len(advance['sequences'])==advance['count']
        assert seq in advance['sequences'][ack['tick']-advance['first']]
        first=advance['first']
        phase={k:unique([e for e in scope if e['kind']==k and e['first']==first and e['auditId']==audit]) for k in ['advanceReturn','applied','commitEmitBegin','commitEmitEnd']}
        sends=[e for e in scope if e['kind']=='sendBegin' and e['op'].startswith('advance') and advance['t']<=e['t']<=phase['advanceReturn']['t']]
        sent=unique(sends); request=sent['id']
        rpc={k:unique([e for e in scope if e['kind']==k and e['id']==request]) for k in ['sendEnd','replyEnter','decodeBegin','decodeEnd','adoptEnd']}
        assert all(e['tick']==phase['applied']['committedEnd'] for k,e in rpc.items() if k!='sendEnd')
        assert phase['applied']['committedEnd']>ack['tick']
        chain=[accept,queued,advance,sent,rpc['sendEnd'],rpc['replyEnter'],rpc['decodeBegin'],rpc['decodeEnd'],rpc['adoptEnd'],phase['advanceReturn'],phase['applied'],phase['commitEmitBegin'],phase['commitEmitEnd']]
        assert all(a['t']<=b['t'] for a,b in zip(chain,chain[1:])), 'CLOCK_OR_ORDER'
        labels=['queuePublication','schedulerAfterQueueReturn','advanceBeforeSend','sendSynchronous','workerNativeTransportAndDispatch','replyBeforeDecode','decode','adoptPresentation','promiseContinuation','auditApply','preparePublication','publish']
        durations={k:b['t']-a['t'] for k,a,b in zip(labels,chain,chain[1:])}
        total=chain[-1]['t']-chain[0]['t'];assert abs(sum(durations.values())-total)<1e-7
        gc=[]
        for e in events:
            if e['kind']=='gc':
                assert math.isfinite(e['duration']) and e['duration']>=0
                a=max(accept['t'],e['t']);b=min(chain[-1]['t'],e['t']+e['duration'])
                if b>a:gc.append((a,b))
        merged=[]
        for a,b in sorted(gc):
            if merged and a<=merged[-1][1]:merged[-1][1]=max(merged[-1][1],b)
            else:merged.append([a,b])
        rows.append(dict(index=item['index'],auditId=audit,sequence=seq,owner=owner,request=request,tick=ack['tick'],committedTick=phase['applied']['committedEnd'],totalMs=total,phasesMs=durations,gcOverlapMs=sum(b-a for a,b in merged)))
    assert len(rows)==120 and len(set((r['auditId'],r['sequence']) for r in rows))==120
    return rows

def stats(values):
    values=sorted(values)
    return dict(mean=statistics.mean(values),p50=values[math.ceil(len(values)*.5)-1],p95=values[math.ceil(len(values)*.95)-1],maximum=max(values))

if __name__=='__main__':
    path=Path(sys.argv[1]).resolve();raw=json.loads(path.read_text(encoding='utf-8'));tracepath=path.parent/'host-input-trace.json';trace=json.loads(tracepath.read_text(encoding='utf-8'))
    assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[])
    rows=analyze(raw,trace);controls=[]
    def reject(name,mutate):
        altered=copy.deepcopy(trace);mutate(altered)
        try:analyze(raw,altered)
        except (AssertionError,IndexError):controls.append(dict(name=name,status='REJECTED'))
        else:raise AssertionError('NEGATIVE_ACCEPTED:'+name)
    first=next(i for i,e in enumerate(trace['rows']) if e['kind']=='accept')
    reject('overflow',lambda t:t.update(overflow=1))
    reject('missing-accept',lambda t:t['rows'].pop(first))
    reject('duplicate-accept',lambda t:t['rows'].append(copy.deepcopy(t['rows'][first])))
    reject('wrong-owner',lambda t:t['rows'][first].update(owner=-100))
    reject('wrong-tick',lambda t:t['rows'][first].update(tick=-1))
    reject('clock-reversal',lambda t:t['rows'][first].update(t=1e12))
    reject('wrong-clock-domain',lambda t:t.update(clock='renderer'))
    result=dict(identity='n08-host-input-analysis/1',status='PASS',qualification='NOT_RUN',raw=str(path),trace=str(tracepath),events=len(trace['rows']),inputs=120,
        totalMs=stats([r['totalMs'] for r in rows]),phasesMs={k:stats([r['phasesMs'][k] for r in rows]) for k in rows[0]['phasesMs']},gcOverlapMs=stats([r['gcOverlapMs'] for r in rows]),rows=rows,negativeControls=controls,
        limits=['Host admission to publication only; no subtraction with renderer/native clocks','workerNativeTransportAndDispatch includes worker, native, transport and main queue delay; not exclusively execution','GC overlaps are not additive phase totals','No full-frame, continuous60Hz,60minute or multi-device qualification'],hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in [path,tracepath,Path(__file__).resolve()]})
    out=path.parent/'host-input-analysis.json';out.write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps({k:v for k,v in result.items() if k not in ['rows','hashes']}))
