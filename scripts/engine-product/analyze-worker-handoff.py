"""Attribute actual serials without treating overlapping waits as additive savings."""
from pathlib import Path
from collections import defaultdict
import copy, hashlib, json, math, statistics
root=Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def stats(v):
    s=sorted(v);return dict(samples=len(s),mean=statistics.mean(s),p50=statistics.median(s),p95=s[math.ceil(len(s)*.95)-1],max=max(s))

def analyze(raw):
    assert raw['status']=='PASS' and raw['sourcePreserved'] and not raw['retirement']['alive']
    assert raw['draws']['failedDraws']==0 and len(raw['negativeControls'])==12
    lives=raw['workerAfterStop'];ends=[r for r in lives if r['phase']=='retired'];assert len(ends)==1 and not ends[0]['forced']
    reports=[raw['hostHandoffTimeline'],ends[0]['reply']['handoffTimeline']]
    for t in reports:
        assert t['capacity']==16384 and not t['overflow'] and len(t['rows'])<=16384
        assert t['clock']=='performance.timeOrigin+performance.now'
        assert all(len(r)==6 and all(math.isfinite(v) for v in r) and 600<=r[2]<=901 for r in t['rows'])
        assert all(a[1]<=b[1] for a,b in zip(t['rows'],t['rows'][1:]))
    h,w=reports[0]['rows'],reports[1]['rows'];hi=defaultdict(list);wi=defaultdict(list)
    for rows,index in [(h,hi),(w,wi)]:
        for r in rows:index[(r[0],r[2])].append(r)
    def one(index,event,serial,info=None):
        rows=[r for r in index[(event,serial)] if info is None or r[5]==info];assert len(rows)==1,(event,serial,info,len(rows));return rows[0]
    def delta(a,b):
        value=b-a;assert value>=-.5,('clock/order',a,b,value);return value
    intervals=[]
    for first,last in [(13,14),(16,17)]:
        starts=[r for r in w if r[0]==first];ends2=[r for r in w if r[0]==last];assert len(starts)==len(ends2)
        for a,b in zip(starts,ends2):assert a[2]==b[2] and b[1]>=a[1];intervals.append((a[1],b[1],first))
    values=defaultdict(list);cycles=[];early=early_ready=blocked_raf=0
    for serial in range(601,901):
        previous=one(wi,21,serial-1);sent=one(wi,21,serial);received=one(hi,5,serial);raf=one(hi,6,serial)
        transferred=one(hi,7,serial);published=one(hi,8,serial);ack=one(hi,4,serial);ack_received=one(wi,11,serial,3);accepted=one(wi,22,serial)
        assert sent[3:5]==received[3:5]==published[3:5]
        previous_ack=one(wi,22,serial-1)
        post=one(hi,3,serial-1);admit_start=one(wi,11,serial-1,2);admitted=one(wi,12,serial)
        assert post[3]==admit_start[3]==admitted[3]==sent[3] and admitted[4]==sent[4]
        draws=wi[(16,serial)];results=wi[(17,serial)];assert len(draws)==len(results)>0
        complete=[(a,b) for a,b in zip(draws,results) if b[5]==2];assert len(complete)==1
        draw_start,draw_end=complete[0]
        starts=wi[(13,serial)];ends3=wi[(14,serial)];assert len(starts)==len(ends3)>0
        # RAF itself may finish a pending preparation and draw immediately;
        # that frame has no separately observed preparation-ready timestamp.
        ready=[r for r in ends3 if r[5]==2]
        first_ready=ready[0] if ready else None
        is_early=any(r[5]==1 for r in starts);early+=is_early
        early_ready+=first_ready is not None and first_ready[1]<=previous_ack[1]
        blocked_raf+=any(r[5]==1 for r in wi[(15,serial)])
        row=dict(serial=serial,submission=sent[3],tick=sent[4],
            cycleMs=delta(previous[1],sent[1]),workerToHostMs=delta(sent[1],received[1]),hostRafWaitMs=delta(received[1],raf[1]),
            hostPublishMs=delta(raf[1],ack[1]),hostBitmapAndOverlayMs=delta(raf[1],transferred[1]),
            ackDeliveryMs=delta(ack[1],ack_received[1]),ackAdmissionMs=delta(ack_received[1],accepted[1]),
            successorDeliveryMs=delta(post[1],admit_start[1]),successorAdmissionMs=delta(admit_start[1],admitted[1]),
            preparationServiceMs=sum(b[1]-a[1] for a,b in zip(starts,ends3)),
            prepareToReadyMs=delta(starts[0][1],first_ready[1]) if first_ready else None,readyToDrawMs=delta(first_ready[1],draw_start[1]) if first_ready else None,
            ackToDrawMs=delta(previous_ack[1],draw_start[1]),
            drawServiceMs=sum(b[1]-a[1] for a,b in zip(draws,results)),
            bitmapExportMs=delta(one(wi,18,serial)[1],one(wi,19,serial)[1]),
            ackWaitOverlappingWorkerServiceMs=sum(max(0,min(b,ack_received[1])-max(a,ack[1])) for a,b,_ in intervals),
            earlyPreparation=is_early,readyObservedInPreparation=first_ready is not None,readyBeforePreviousAck=first_ready is not None and first_ready[1]<=previous_ack[1])
        # An exact partition of the previous-send -> current-send cycle. These
        # components include overlapping preparation, so they are not free savings.
        prev_received=one(hi,5,serial-1);prev_raf=one(hi,6,serial-1);prev_ack=one(hi,4,serial-1)
        partition=[delta(previous[1],prev_received[1]),delta(prev_received[1],prev_raf[1]),delta(prev_raf[1],prev_ack[1]),delta(prev_ack[1],previous_ack[1]),delta(previous_ack[1],draw_start[1]),delta(draw_start[1],sent[1])]
        assert abs(sum(partition)-row['cycleMs'])<.01
        row['cyclePartitionMs']=partition
        for k,v in row.items():
            if k.endswith('Ms') and v is not None and not isinstance(v,list):values[k].append(v)
        cycles.append(row)
    return dict(samples=300,serials=[601,900],hostEvents=len(h),workerEvents=len(w),earlyPreparationFrames=early,
        readyBeforeAckFrames=early_ready,workerRafBlockedByAckFrames=blocked_raf,statistics={k:stats(v) for k,v in values.items()},
        meanCyclePartition=dict(zip(['workerToHost','hostRafWait','hostPublication','ackReturnAndAdmission','ackToFinalDraw','finalDrawAndExport'],[statistics.mean(r['cyclePartitionMs'][i] for r in cycles) for i in range(6)])),cycles=cycles,
        scope='Wall times of instrumented real ordinary Worker. Preparation/draw service includes synchronous native/driver waits. Overlapping intervals must not be summed as removable delay. No pure GPU attribution or performance adoption.')

if __name__=='__main__':
    p=base/'studio-engine-profile-prepared-ckyEVS/capture-y8CROc/result.json';raw=read(p);result=analyze(raw);negative=[]
    for name,mutate in [
        ('overflow',lambda r:r['hostHandoffTimeline'].update(overflow=True)),
        ('missing-host-row',lambda r:r['hostHandoffTimeline']['rows'].remove(next(v for v in r['hostHandoffTimeline']['rows'] if v[0]==5 and v[2]==601))),
        ('wrong-picture-identity',lambda r:next(v for v in r['hostHandoffTimeline']['rows'] if v[0]==5 and v[2]==601).__setitem__(3,99999)),
        ('invalid-clock',lambda r:r['workerAfterStop'][-1]['reply']['handoffTimeline'].update(clock='Date.now')),
        ('forced-retirement',lambda r:r['workerAfterStop'][-1].update(forced=True)),
        ('negative-transport',lambda r:next(v for v in r['hostHandoffTimeline']['rows'] if v[0]==5 and v[2]==601).__setitem__(1,0)),
    ]:
        damaged=copy.deepcopy(raw);mutate(damaged)
        try:analyze(damaged)
        except AssertionError:negative.append(name)
        else:raise AssertionError('CORRUPTION_ACCEPTED:'+name)
    result.update(identity='n08-worker-handoff-analysis/1',status='DIAGNOSTIC_ANALYZED',negativeControls=negative,ordinaryAdopted=False,
        hashes={str(q.resolve()):sha(q) for q in [Path(__file__),p,root/'docs/development/contracts/N08-WORKER-HANDOFF-TIMELINE.json']})
    out=base/'worker-handoff-analysis.json';assert not out.exists();out.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps({k:v for k,v in result.items() if k not in ['cycles','hashes']},indent=2))
