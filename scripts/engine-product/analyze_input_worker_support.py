"""Validation functions shared by the input worker-stage evidence recorder."""
import math


def timeline(rows, names):
    assert [r[0] for r in rows] == names
    times = [r[1] for r in rows]
    assert all(isinstance(t, (float, int)) and math.isfinite(t) and t >= 0 for t in times)
    assert all(b >= a for a, b in zip(times, times[1:]))
    return dict(rows)


def validate(rpc, raw):
    assert rpc['identity'] == 'n08-input-worker-stages/1'
    assert rpc['pid'] == raw['hostInputStages']['pid'] and rpc['threadId'] == 0
    assert rpc['overflow'] == 0 and len(rpc['rows']) == len(raw['inputs']) == 120
    host = {}
    for stage, time, audit, sequence, tick in raw['hostInputStages']['rows']:
        host.setdefault((audit, sequence, tick), {})[stage] = time
    result, threads, ids = [], set(), set()
    for index, (row, sample) in enumerate(zip(rpc['rows'], raw['inputs'])):
        worker, ack = row['worker'], sample['ack']
        assert row['id'] == worker['id'] and row['id'] not in ids
        ids.add(row['id'])
        assert row['tick'] == worker['tick'] == ack['tick']
        assert worker['pid'] == rpc['pid'] and isinstance(worker['threadId'], int) and worker['threadId'] > 0
        threads.add(worker['threadId'])
        main = timeline(row['main'], ['send', 'receive', 'decoded', 'render-start', 'render-end', 'resolved'])
        work = timeline(worker['stages'], ['received', 'session-returned', 'presentation-built', 'encoded'])
        native = timeline(worker['native'], ['native-request', 'native-returned', 'validated', 'projected', 'rendered', 'poses-accepted'])
        admission = host[(ack['auditId'], ack['inputSequence'], ack['tick'])]
        assert admission['request'] <= main['send'] <= main['resolved'] <= admission['reply']
        assert work['received'] <= native['native-request'] <= native['poses-accepted'] <= work['session-returned']
        remainder = (main['receive']-main['send'])-(work['encoded']-work['received'])
        assert remainder >= 0
        durations = {}
        for name, events in [('main', row['main']), ('worker', worker['stages']), ('native', worker['native'])]:
            for a, b in zip(events, events[1:]):
                durations[name+':'+a[0]+'->'+b[0]] = b[1]-a[1]
        durations['worker:received->native-request'] = native['native-request']-work['received']
        durations['transport-and-queues-remainder'] = remainder
        result.append(dict(index=index, sequence=ack['inputSequence'], tick=row['tick'], requestId=row['id'], durationsMs=durations))
    assert len(threads) == 1
    return result


def summarize(rows):
    result = {}
    for key in rows[0]['durationsMs']:
        values = sorted(r['durationsMs'][key] for r in rows)
        result[key] = dict(samples=len(values), p50=values[math.ceil(len(values)*.5)-1],
                           p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1])
    return result
