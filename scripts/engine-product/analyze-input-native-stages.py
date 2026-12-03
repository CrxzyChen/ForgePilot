"""Correlate bounded native durations with input-specific Worker receive/parse work."""
import copy
import hashlib
import json
import math
import pathlib
import sys


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf8'))


def stats(values):
    values = sorted(values)
    assert values and all(math.isfinite(v) and v >= 0 for v in values)
    return dict(samples=len(values), p50=values[math.ceil(len(values)*.5)-1],
                p95=values[math.ceil(len(values)*.95)-1], maximum=values[-1])


def validate(native, rpc, raw, ledger):
    assert native['identity'] == 'n08-input-native-compound/1'
    assert native['pid'] == rpc['pid'] and native['threadId'] > 0 and native['clientOverflow'] == 0
    assert native['bytes'] == len(native['text'].encode('utf8')) <= 65536
    processes = raw['runningProcesses']['nativeIdentities']
    runtime = [r for r in processes if '--host-schedule' not in r['args']]
    clocks = [r for r in processes if '--host-schedule' in r['args']]
    assert len(runtime) == len(clocks) == 1 and native['nativePid'] == runtime[0]['pid']
    assert runtime[0]['args'][1:] == ['--trace-compound-cost', '--trace-compound-after-tick=600']
    assert clocks[0]['args'][1:] == ['--host-schedule']
    records = [json.loads(line) for line in native['text'].splitlines()]
    assert len(records) == 128
    handlers = [r for r in records if r['phase'] == 'compound']
    frames = [r for r in records if r['phase'] == 'frame']
    for rows in [handlers, frames]:
        assert len(rows) == 64
        assert [r['sequence'] for r in rows] == list(range(600, 664))
        assert [r['tick'] for r in rows] == list(range(601, 665))
        assert all(r['version'] == 'native-compound-cost-trace/1' for r in rows)
    by_tick = {}
    for h, frame in zip(handlers, frames):
        assert h['sequence'] == frame['sequence'] and h['tick'] == frame['tick']
        assert h['committed_ticks'] == 1 and not h['gameplay_failed'] and not h['presentation_failed']
        assert frame['cost']['response_ok']
        cost = {k: v for k, v in h.items() if k.endswith('_ms')}
        cost.update({k: v for k, v in frame['cost'].items() if k.endswith('_ms')})
        assert all(isinstance(v, (int, float)) and math.isfinite(v) and v >= 0 for v in cost.values())
        assert cost['step_wall_ms'] <= cost['advance_pose_wall_ms']
        assert cost['advance_pose_wall_ms']+cost['encode_wall_ms'] <= cost['handler_wall_ms']+1e-6
        assert abs(ledger['commits'][h['tick']-1]['simulationMs']-cost['step_wall_ms']) < 1e-9
        cost['advance_pose_outside_step_wall_ms'] = cost['advance_pose_wall_ms']-cost['step_wall_ms']
        by_tick[h['tick']] = dict(sequence=h['sequence'], tick=h['tick'], costs=cost, stdoutBytes=frame['cost']['stdout_bytes'])
    client_rows, overlaps = [], []
    assert len(rpc['rows']) == 120
    for index, row in enumerate(rpc['rows']):
        w = row['worker']
        assert w['threadId'] == native['threadId'] and w['pid'] == native['pid']
        client = w['client']
        names = [r[0] for r in client]
        assert names[:2] == ['created', 'dispatch'] and names[-3:] == ['parse-start', 'parse-end', 'resolved']
        assert 1 <= len(client[2:-3]) <= 126 and all(r[0] == 'chunk' for r in client[2:-3])
        times = [r[1] for r in client]
        assert all(math.isfinite(t) and t >= 0 for t in times) and all(b >= a for a, b in zip(times, times[1:]))
        assert all(isinstance(r[2], int) and r[2] >= 0 for r in client)
        t = {r[0]: r[1] for r in client}
        total_bytes = sum(r[2] for r in client[2:-3])
        assert total_bytes == client[-3][2] == client[-2][2] and total_bytes > 0
        request = dict(w['native'])
        assert request['native-request'] <= t['created'] <= t['resolved'] <= request['native-returned']
        durations = dict(queueMs=t['dispatch']-t['created'], firstChunkMs=client[2][1]-t['dispatch'],
                         finalChunkMs=client[-4][1]-t['dispatch'], chunkAssemblyMs=client[-4][1]-client[2][1],
                         parseMs=t['parse-end']-t['parse-start'], totalMs=t['resolved']-t['created'])
        item = dict(index=index, tick=row['tick']+1, requestId=row['id'], bytes=total_bytes,
                    chunks=len(client)-5, durationsMs=durations)
        client_rows.append(item)
        if item['tick'] in by_tick:
            n = by_tick[item['tick']]
            assert n['stdoutBytes'] == total_bytes
            overlaps.append(dict(**item, native=n))
    assert overlaps
    return list(by_tick.values()), client_rows, overlaps


if __name__ == '__main__':
    path = pathlib.Path(sys.argv[1])
    raw = read(path)
    native_path, rpc_path, ledger_path = [path.parent/n for n in ['input-native-compound.json', 'input-worker-stages.json', 'ledger.json']]
    native, rpc, ledger = read(native_path), read(rpc_path), read(ledger_path)['report']
    assert native == raw['nativeInputStages'] and rpc == raw['workerInputStages']
    natives, clients, overlaps = validate(native, rpc, raw, ledger)
    negative = []
    def alter_line(n, index, key, value):
        rows = [json.loads(line) for line in n['text'].splitlines()]
        rows[index][key] = value
        n['text'] = '\n'.join(json.dumps(r) for r in rows)+'\n'
        n['bytes'] = len(n['text'].encode('utf8'))
    cases = [
        ('wrong-native-pid', lambda n, c: n.__setitem__('nativePid', -1)),
        ('wrong-worker-thread', lambda n, c: n.__setitem__('threadId', 0)),
        ('wrong-byte-count', lambda n, c: n.__setitem__('bytes', 0)),
        ('client-overflow', lambda n, c: n.__setitem__('clientOverflow', 1)),
        ('wrong-native-sequence', lambda n, c: alter_line(n, 0, 'sequence', 0)),
        ('wrong-native-tick', lambda n, c: alter_line(n, 0, 'tick', 0)),
        ('false-native-failure', lambda n, c: alter_line(n, 0, 'presentation_failed', True)),
        ('native-nan', lambda n, c: alter_line(n, 0, 'handler_wall_ms', math.nan)),
        ('wrong-simulation', lambda n, c: alter_line(n, 0, 'step_wall_ms', 0)),
        ('client-backwards-clock', lambda n, c: c['rows'][0]['worker']['client'][2].__setitem__(1, 0)),
        ('client-missing-chunk', lambda n, c: c['rows'][0]['worker']['client'].pop(2)),
        ('wrong-response-bytes', lambda n, c: c['rows'][0]['worker']['client'][2].__setitem__(2, 0)),
    ]
    for name, change in cases:
        n, c = copy.deepcopy(native), copy.deepcopy(rpc)
        change(n, c)
        try:
            validate(n, c, raw, ledger)
        except (AssertionError, KeyError):
            negative.append(name)
        else:
            raise AssertionError(name)
    native_summary = {k: stats(r['costs'][k] for r in natives) for k in natives[0]['costs']}
    client_summary = {k: stats(r['durationsMs'][k] for r in clients) for k in clients[0]['durationsMs']}
    files = [path, native_path, rpc_path, ledger_path, pathlib.Path(__file__)]
    record = dict(identity='n08-input-native-stages-analysis/1', status='NATIVE64_CLIENT120_VALIDATED', qualification='NOT_RUN',
                  nativeSummary=native_summary, clientSummary=client_summary, native=natives, clients=clients, inputOverlaps=overlaps,
                  negativeControls=negative, limitations=[
                      '64 native Tick durations cover601..664; only explicitly joined input requests overlap. They do not characterize all120input native transactions.',
                      'Wall durations include descheduling. Advance-and-pose minus step includes preflight, commit receipt creation and pose observation, not pure pose CPU.',
                      'First/final chunk waits include native work, queues, OS and transport. Do not subtract absolute clocks or add component percentiles.',
                      'The bounded stderr diagnostic can perturb scheduling. Native requestP95 changes between separate runs do not establish a production improvement.',
                  ], hashes={str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in files})
    out = path.parent/'input-native-stages-analysis.json'
    assert not out.exists()
    out.write_text(json.dumps(record, indent=2)+'\n', encoding='utf8')
    print(json.dumps(dict(result=str(out), nativeSummary=native_summary, clientSummary=client_summary, overlaps=len(overlaps), negativeControls=negative)))
