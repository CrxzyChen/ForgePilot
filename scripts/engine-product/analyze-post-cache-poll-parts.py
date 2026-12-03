"""Partition existing cache-to-poll intervals by matched native callback/timer IDs."""
import copy
import hashlib
import json
import pathlib
import statistics
import sys


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf8'))


def sha(p):
    with pathlib.Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def analyze(prior, trace):
    renderer = (prior['renderer']['pid'], prior['renderer']['tid'])
    thread = [e for e in trace['traceEvents'] if (e.get('pid'), e.get('tid')) == renderer]
    fires = [e for e in thread if e.get('name') in ('TimerFire', 'FireAnimationFrame') and e.get('ph') == 'X']
    installs = [e for e in thread if e.get('name') == 'TimerInstall']
    tasks = [e for e in thread if e.get('name') == 'ThreadControllerImpl::RunTask' and e.get('ph') == 'X']
    assert fires and installs and tasks
    rows, excluded = [], []
    for segment in prior['segments']:
        start, end = segment['cacheTaskEnd'], segment['observedPollAt']
        assert end >= start and abs((end-start)/1000-segment['permissionToPollMs']) < 1e-5
        hits = [e for e in fires if e['ts'] <= end <= e['ts']+e['dur']]
        if len(hits) != 1:
            hits = [e for e in fires if e['ts']-110 <= end <= e['ts']+e['dur']+110]
        if len(hits) != 1:
            excluded.append(dict(**segment, reason='No unique callback at scalar clock resolution', matches=len(hits)))
            continue
        event = hits[0]
        callback_start = min(end, max(start, event['ts']))
        before_request = timer_delay = timer_lateness = raf_wait = 0
        metadata = {}
        if event['name'] == 'TimerFire':
            data = event['args']['data']
            matching = [e for e in installs if e['ts'] <= event['ts'] and
                        e['args']['data']['timerId'] == data['timerId'] and
                        e['args']['data']['frame'] == data['frame']]
            assert len(matching) == 1
            install = matching[0]
            assert install['args']['data']['singleShot']
            native = [e for e in tasks if e['ts'] <= event['ts'] <= e['ts']+e['dur']]
            assert len(native) == 1
            declared = install['args']['data']['timeout']
            annotated = native[0].get('args', {}).get('chrome_task_annotator', {}).get('task_delay_us', 0)/1000
            assert declared in (0, 4) and 0 <= annotated <= 4.1
            delay = max(declared, annotated)
            due = install['ts'] + delay*1000
            requested_at = max(start, min(callback_start, install['ts']))
            due_at = max(requested_at, min(callback_start, due))
            before_request = (requested_at-start)/1000
            timer_delay = (due_at-requested_at)/1000
            timer_lateness = (callback_start-due_at)/1000
            metadata = dict(timerId=data['timerId'], declaredDelayMs=declared,
                            annotatedDelayMs=annotated, installAt=install['ts'], estimatedDueAt=due)
            kind = 'task'+str(declared)
        else:
            raf_wait = (callback_start-start)/1000
            kind = 'RAF'
        in_callback = (end-callback_start)/1000
        parts = dict(beforeTimerRequestMs=before_request, remainingTimerDelayMs=timer_delay,
                     afterTimerDueMs=timer_lateness, waitForRafCallbackMs=raf_wait,
                     callbackBeforePollMs=in_callback)
        assert all(v >= 0 for v in parts.values())
        assert abs(sum(parts.values())-segment['permissionToPollMs']) < 1e-5
        rows.append(dict(fence=segment['fence'], role=segment['role'], kind=kind,
                         start=start, end=end, callbackStart=event['ts'],
                         totalMs=segment['permissionToPollMs'], **parts, **metadata))
    assert len(rows)+len(excluded) == len(prior['segments']) == 79
    groups = {}
    for role in (0, 1):
        for kind in ('task0', 'task4', 'RAF'):
            selected = [r for r in rows if r['role'] == role and r['kind'] == kind]
            if not selected:
                continue
            fields = ['totalMs', 'beforeTimerRequestMs', 'remainingTimerDelayMs', 'afterTimerDueMs',
                      'waitForRafCallbackMs', 'callbackBeforePollMs']
            groups[f'{role}:{kind}'] = dict(count=len(selected), fields={k: dict(
                sum=sum(r[k] for r in selected), median=statistics.median(r[k] for r in selected),
                maximum=max(r[k] for r in selected)) for k in fields})
    return dict(rows=rows, excluded=excluded, groups=groups)


p = pathlib.Path(sys.argv[1]).resolve()
prior = read(p)
trace_path = p.parent / 'gpu-service-trace.json'
trace = read(trace_path)
for name, h in prior['hashes'].items():
    assert sha(name) == h, name
result = analyze(prior, trace)
negative = []
for name, mutate in [
    ('negative-interval', lambda a, t: a['segments'][0].__setitem__('observedPollAt', 0)),
    ('duration-corruption', lambda a, t: a['segments'][0].__setitem__('permissionToPollMs', 500)),
    ('missing-timers', lambda a, t: t.__setitem__('traceEvents', [e for e in t['traceEvents'] if e.get('name') != 'TimerInstall'])),
    ('wrong-renderer', lambda a, t: a['renderer'].__setitem__('tid', -1)),
]:
    a, t = copy.deepcopy(prior), copy.deepcopy(trace)
    mutate(a, t)
    try:
        analyze(a, t)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
record = dict(identity='n08-post-cache-poll-parts/1', status='CALLBACK_TIMER_IDS_AND_PARTITION_VALIDATED',
              qualification='NOT_RUN', **result, negativeControls=negative,
              originalExcludedFences=prior['excludedFences'],
              limitations=['Reuse of first8input diagnostic, not newordinaryqualification.',
                           'Timer due is estimated fromTimerInstall plusmax(declared,nativeannotateddelay); trace rounding is bounded, not an exactOS deadline.',
                           'After-due wall includes scheduling/otherwork, not solelyCPUbusy. RAF scheduling gaps have no inferredtimerdeadline.',
                           'Partitions sum perinterval; medians must not be added.'],
              hashes={**prior['hashes'], str(p): sha(p), str(trace_path): sha(trace_path), str(pathlib.Path(__file__).resolve()): sha(__file__)})
out = p.parent / 'post-cache-poll-parts.json'
with out.open('x', encoding='utf8') as f:
    json.dump(record, f, indent=2)
print(json.dumps(dict(result=str(out), accepted=len(result['rows']), excluded=result['excluded'], groups=result['groups'], negativeControls=negative)))
