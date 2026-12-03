"""Bind ordinary input audit sequences to main-process request and publication spans."""
import copy
import hashlib
import json
import math
import pathlib
import statistics
import sys


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf8'))


def sha(path):
    with open(path, 'rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def one(rows):
    assert len(rows) == 1, ('unique binding', len(rows))
    return rows[0]


def stats(values):
    values = sorted(values)
    return dict(samples=len(values), minimum=values[0], p50=statistics.median(values),
                p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1]) if values else None


def analyze(raw, trace):
    assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
    audit = raw['inputAuditReport']['inputAudit']
    assert audit['id'] == raw['finalRuntime']['nativeInput']['id']
    assert audit['accepted'] == audit['submitted'] == audit['applied'] == 120
    assert audit['queued'] == audit['inFlight'] == audit['cancelled'] == audit['unconfirmed'] == audit['truncatedEvents'] == 0
    assert len(audit['events']) == 360 and audit['queuePeak'] == 1
    assert trace['capacity'] == 131072 and trace['overwritten'] == 0 and not trace['frozenAtOverload']
    rows = trace['rows']
    assert trace['seen'] == len(rows) <= trace['capacity']
    for ordinal, row in enumerate(rows):
        assert len(row) == 6 and row[0] == ordinal and all(math.isfinite(x) for x in row)
        assert row[2] <= row[3] and str(row[1]) in trace['kinds']
    kinds = {kind: [row for row in rows if row[1] == kind] for kind in (1,2,4,8,20,21,22,23,24,25)}
    for kind in (22,23,24,25):
        assert len(kinds[kind]) == 120
    # Events 10..18 are Worker-origin conversions except main 8. No subtraction
    # involving Worker timestamps or renderer time origins is performed here.
    inputs = []
    for index, sample in enumerate(raw['inputs']):
        ack = sample['ack']
        seq, tick = ack['inputSequence'], ack['tick']
        assert sample['index'] == index and seq == index+1 and ack['auditId'] == audit['id']
        accepted, submitted, applied = [one([row for row in kinds[k] if row[5] == seq]) for k in (23,24,25)]
        assert all(row[4] == tick for row in (accepted,submitted,applied))
        events = [event for event in audit['events'] if event.get('sequence') == seq]
        assert [event['stage'] for event in events] == ['accepted','submitted','applied']
        assert all(event['tick'] == tick for event in events)
        assert events[0]['action'] == ack['action'] and events[0]['value'] == ack['value'] and events[0]['source'] == ack['source']
        command = one([row for row in kinds[22] if row[2] <= accepted[2] <= row[3]])
        busy = command[5] != -1
        assert tick == (command[5] if busy else command[4])
        if busy:
            assert command[5] == command[4]+1
        post = one([row for row in kinds[21] if row[4] == tick+1])
        reply = one([row for row in kinds[8] if row[4] == tick+1])
        permit = one([row for row in kinds[1] if row[2] <= post[2] <= row[3]])
        publications = [row for row in kinds[20] if row[4] == tick+1 and row[2] >= applied[3]]
        assert publications
        publication = min(publications, key=lambda row: row[2])
        enqueue = one([row for row in kinds[4] if row[4] == tick+1])
        assert command[3] <= permit[2] <= post[2] <= submitted[2] <= reply[2] <= reply[3] <= applied[2]
        assert applied[3] <= enqueue[2] <= publication[2] <= publication[3] <= enqueue[3] <= permit[3]
        # Result publication is inside this Tick's permit, before the following
        # native request. Input's application-start Tick is not a result Tick.
        following = one([row for row in kinds[21] if row[4] == tick+2])
        assert publication[3] < following[2]
        store = one([row for row in raw['presentationInputTrace']['rows'] if row[0] == 9 and row[4] == seq])
        assert store[3] == tick+1
        measured = dict(index=index, inputSequence=seq, applicationTick=tick, committedTick=tick+1,
            busyAtAcceptance=busy, currentTick=command[4], inFlightEndTick=command[5],
            mainCommandMs=command[3]-command[2], acceptedToPostMs=post[2]-accepted[2],
            permitToPostMs=post[2]-permit[2], postToAuditSubmittedMs=submitted[2]-post[2],
            postToReplyEndMs=reply[3]-post[2], replyEndToAppliedMs=applied[2]-reply[3],
            appliedToPublicationEndMs=publication[3]-applied[2],
            mainEntryToPublicationEndMs=publication[3]-command[2],
            hostRows={name:row[0] for name,row in dict(command=command,accepted=accepted,post=post,submitted=submitted,reply=reply,applied=applied,publication=publication,enqueue=enqueue,permit=permit).items()})
        if busy:
            prior_reply = one([row for row in kinds[8] if row[4] == tick])
            prior_post = one([row for row in kinds[21] if row[4] == tick])
            prior = one([row for row in kinds[1] if row[2] <= prior_post[2] <= row[3]])
            completion = one([row for row in kinds[2] if row[4:] == prior[4:]])
            assert prior[5] == permit[5] and prior[4]+1 == permit[4]
            assert prior_post[2] < command[2] <= accepted[2] <= prior_reply[2] <= prior_reply[3] <= prior[3]
            # The stdout callback can consume ack and next permit in one turn.
            # The await continuation (event 2 end) may run after next dispatch;
            # it is not the time at which the ack was received on the pipe.
            assert prior[3] <= completion[2] <= permit[2] and completion[3] <= permit[3]
            measured.update(waitForInFlightReplyMs=prior_reply[3]-accepted[2],
                replyToPriorPermitEndMs=prior[3]-prior_reply[3],
                priorPermitToNextPermitMs=permit[2]-prior[3],
                completionPromiseSpanMs=completion[3]-completion[2],
                completionContinuationToNextPermitDeltaMs=permit[2]-completion[3])
        else:
            measured['acceptedToIdlePermitMs'] = permit[2]-accepted[2]
        assert all(value >= 0 for key,value in measured.items() if key.endswith('Ms') and not key.endswith('DeltaMs'))
        inputs.append(measured)
    return inputs


path = pathlib.Path(sys.argv[1]).resolve()
gate_path = pathlib.Path(sys.argv[2]).resolve()
raw, trace, gate = read(path), read(path.parent/'schedule-timeline.json'), read(gate_path)
assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
inputs = analyze(raw, trace)
controls = [
    ('missing-accepted', lambda r,t: t['rows'].remove(next(row for row in t['rows'] if row[1] == 23))),
    ('duplicate-sequence', lambda r,t: next(row for row in t['rows'] if row[1] == 23 and row[5] == 2).__setitem__(5,1)),
    ('wrong-application-tick', lambda r,t: next(row for row in t['rows'] if row[1] == 25).__setitem__(4,999999)),
    ('wrong-inflight-boundary', lambda r,t: next(row for row in t['rows'] if row[1] == 22 and row[5] >= 0).__setitem__(5,999999)),
    ('wrong-audit-identity', lambda r,t: r['inputs'][0]['ack'].__setitem__('auditId','foreign')),
    ('wrong-audit-stage', lambda r,t: r['inputAuditReport']['inputAudit']['events'][1].__setitem__('stage','applied')),
    ('overflow', lambda r,t: t.__setitem__('overwritten',1)),
    ('reversed-time', lambda r,t: next(row for row in t['rows'] if row[1] == 22).__setitem__(3,0)),
    ('deferred-publication', lambda r,t: next(row for row in t['rows'] if row[0] == inputs[0]['hostRows']['publication']).__setitem__(3,1e12)),
    ('wrong-rendered-application', lambda r,t: next(row for row in r['presentationInputTrace']['rows'] if row[0] == 9).__setitem__(3,0)),
]
negative = []
for name, mutate in controls:
    bad_raw,bad_trace = copy.deepcopy(raw),copy.deepcopy(trace)
    mutate(bad_raw,bad_trace)
    try:
        analyze(bad_raw,bad_trace)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError('corruption accepted: '+name)
hashes = {}
def bind(file, expected=None):
    file = str(pathlib.Path(file).resolve()); digest = sha(file)
    assert expected is None or digest == expected, file
    hashes[file] = digest
for mapping in (gate['hashes'],gate['artifactHashes']):
    for file,digest in mapping.items(): bind(file,digest)
for file in [__file__,path,gate_path,path.parent/'schedule-timeline.json', 'docs/development/contracts/N08-INPUT-QUEUE-TIMELINE.json']: bind(file)
for name in ['input-latency-analysis.json','input-tail-stage-analysis.json','input-gpu-timing-analysis.json']:
    file=path.parent/name; bind(file)
    for source,digest in read(file)['hashes'].items(): bind(source,digest)
latency = read(path.parent/'input-latency-analysis.json')
summary = {}
for label,selected in [('all',inputs),('busy',[row for row in inputs if row['busyAtAcceptance']]),('idle',[row for row in inputs if not row['busyAtAcceptance']])]:
    summary[label] = {key:stats(row[key] for row in selected if key in row) for key in sorted({key for row in selected for key in row if key.endswith('Ms')})}
result = dict(identity='n08-input-queue-analysis/1',status='ALL120_MAIN_INPUT_REQUEST_PUBLICATION_BOUND',qualification='NOT_RUN',
    raw=str(path),auditId=raw['inputAuditReport']['inputAudit']['id'],traceRows=trace['seen'],
    counts=dict(inputs=120,inFlight=sum(row['busyAtAcceptance'] for row in inputs),idle=sum(not row['busyAtAcceptance'] for row in inputs),additionalQueuedTicks=0,inputsAwaitingNextRequestBeforePublication=0,nextPermitBeforeCompletionContinuation=sum(row.get('completionContinuationToNextPermitDeltaMs',0)<0 for row in inputs)),
    summary=summary,inputs=inputs,inputUpperBoundMs=latency['upperBoundMs'],inputBudget=latency['budget'],negativeControls=negative,
    limitations=['Only main-process timestamps enter the host intervals. Renderer event is used only for semantic sequence/Tick binding.',
        'RPC interval includes Worker/native work, queues and decoding; it is not pure native CPU or IPC transport time.',
        'Audit submitted is recorded after request post and possible previous publication; accepted-to-audit-submitted overstates pre-dispatch queue wait.',
        'Completion promise span ends at await continuation, not pipe ack arrival. Signed next-permit delta is retained; both can be processed within one stdout callback.',
        'Tick in input receipt/audit is the application starting Tick; committed and rendered state advances to Tick+1.',
        'Waiting for an in-flight authoritative Tick and the next scheduler permit is observed, not evidence that the scheduler may legally skip pacing.',
        'No subtraction across clock domains, quantile addition, physical scanout or general performance qualification.'],hashes=hashes)
output=path.parent/'input-queue-analysis.json'
with output.open('x',encoding='utf8') as stream: json.dump(result,stream,indent=2)
print(json.dumps({key:result[key] for key in ['status','traceRows','counts','summary','inputUpperBoundMs','inputBudget','negativeControls']}))
