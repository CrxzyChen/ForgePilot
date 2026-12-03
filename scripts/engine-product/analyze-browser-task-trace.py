"""Attribute bounded queue intervals to unioned renderer wall spans, not CPU cycles."""
import collections, copy, hashlib, json, math, pathlib, statistics, sys

read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))

def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def stats(values):
    a = sorted(values)
    return dict(samples=len(a), p50=statistics.median(a), p95=a[math.ceil(len(a)*.95)-1], maximum=a[-1]) if a else dict(samples=0)

def one(rows):
    assert len(rows) == 1, ('unique identity', len(rows))
    return rows[0]

def union(intervals):
    merged = []
    for a, b in sorted(intervals):
        assert math.isfinite(a) and math.isfinite(b) and a <= b
        if a == b:
            continue
        if merged and a <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(b, merged[-1][1]))
        else:
            merged.append((a, b))
    return merged

def clipped(intervals, lo, hi):
    return union((max(a, lo), min(b, hi)) for a, b in intervals if b > lo and a < hi)

def length(intervals):
    return sum(b-a for a, b in intervals)

def analyze(raw, trace, seal):
    assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
    scalar = raw['presentationInputTrace']
    assert scalar['version'] == 'n08-presentation-fence-timeline/2' and scalar['overflow'] == 0 and len(scalar['rows']) <= 16384
    queue = scalar['callbackQueue']
    assert queue['version'] == 'n08-callback-queue/1' and queue['capacity'] == 4096 and queue['overflow'] == 0
    assert seal['status'] == 'SEALED' and not seal['dataLossOccurred'] and 0 < seal['bytes'] <= 33554432
    assert len(seal['usage']) <= 64 and all(math.isfinite(x['percentFull']) and 0 <= x['percentFull'] < .95 for x in seal['usage'])
    events = trace['traceEvents']
    marks = [e for e in events if e.get('name', '').startswith('n08-task-')]
    expected = {'n08-task-start', 'n08-task-end'} | {'n08-task-input:'+str(i) for i in range(1, 21)}
    assert len(marks) == len(expected) == 22 and {e['name'] for e in marks} == expected
    assert len(seal['markers']['names']) == 22 and set(seal['markers']['names']) == expected
    assert seal['markers']['version'] == 'n08-task-marks/1' and seal['markers']['inputs'] == 20
    first = one([e for e in marks if e['name'] == 'n08-task-start'])
    last = one([e for e in marks if e['name'] == 'n08-task-end'])
    renderer = (first['pid'], first['tid'])
    assert one([e for e in events if e.get('name') == 'thread_name' and (e['pid'], e['tid']) == renderer])['args']['name'] == 'CrRendererMain'
    assert one([e for e in events if e.get('name') == 'process_name' and e['pid'] == renderer[0]])['args']['name'] == 'Renderer'
    offsets = []
    for e in marks:
        assert (e['pid'], e['tid']) == renderer and e['cat'] == 'blink.user_timing' and e['ph'] == 'I'
        data = e['args']['data']; detail = json.loads(data['detail']); start = data['startTime']
        assert math.isfinite(start) and math.isfinite(e['ts'])
        offsets.append(e['ts']-start*1000)
        if e['name'].startswith('n08-task-input:'):
            seq = int(e['name'].split(':')[1])
            assert detail == dict(inputSequence=seq) and raw['inputs'][seq-1]['ack']['inputSequence'] == seq
            assert abs(start-raw['inputRendererTimes'][seq-1]['started']) < 1e-5
            assert first['ts'] < e['ts'] < last['ts']
        elif e is first:
            assert detail == dict(firstRow=seal['markers']['firstRow'])
        else:
            assert detail == dict(lastRow=seal['markers']['lastRow'], inputs=20)
    assert max(offsets)-min(offsets) <= 2
    offset = statistics.median(offsets); lo, hi = first['ts'], last['ts']
    assert lo < hi and 0 <= seal['markers']['firstRow'] <= seal['markers']['lastRow'] < len(scalar['rows'])
    # performance.now values are quantized; retain 0.11 ms containment tolerance.
    # The explicit mark offset itself has the stricter 2 microsecond check above.
    tolerance = 110
    thread_events = [e for e in events if (e['pid'], e['tid']) == renderer]
    assert not [e for e in thread_events if e['ph'] in ['B', 'E'] and lo <= e['ts'] <= hi], 'Unimplemented synchronous span encoding'
    spans = []
    for e in thread_events:
        if e['ph'] != 'X':
            continue
        assert math.isfinite(e['ts']) and math.isfinite(e['dur']) and e['dur'] >= 0
        if e['ts'] < hi and e['ts']+e['dur'] > lo:
            spans.append(e)
    assert spans
    script_names = {'FunctionCall', 'RunMicrotasks', 'EvaluateScript', 'EvaluateModule'}
    render_names = {'UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'Layerize', 'UpdateLayerTree'}
    groups = dict(gc=[], script=[], styleLayoutPaint=[], otherObserved=[])
    functions = collections.defaultdict(list)
    for e in spans:
        name = e['name']; interval = (max(lo, e['ts']), min(hi, e['ts']+e['dur']))
        group = 'gc' if name in {'MinorGC', 'MajorGC'} or name.startswith('V8.GC') else 'script' if name in script_names else 'styleLayoutPaint' if name in render_names else 'otherObserved'
        groups[group].append(interval)
        if name == 'FunctionCall':
            d = e['args'].get('data', {}); key = (d.get('url', '<unattributed>'), d.get('lineNumber'), d.get('columnNumber'), d.get('functionName', ''))
            functions[key].append(interval)
    groups = {k: union(v) for k, v in groups.items()}
    all_spans = union([x for spans_ in groups.values() for x in spans_])

    def partition(a, b):
        # Priority is explicit: GC, then script, then rendering, other spans,
        # uncovered. Nested parent/child durations are NEVER added together.
        result = {}; covered = []
        for name, intervals in groups.items():
            current = clipped(intervals, a, b)
            combined = union(covered+current)
            result[name+'Ms'] = (length(combined)-length(covered))/1000
            covered = combined
        result['uncoveredMs'] = ((b-a)-length(covered))/1000
        result['waitMs'] = (b-a)/1000
        assert all(v >= -1e-8 for v in result.values())
        assert abs(sum(v for k, v in result.items() if k != 'waitMs')-result['waitMs']) < 1e-7
        return result

    jobs = []; excluded = collections.Counter(); bindings = collections.Counter(); seen = set()
    for job in queue['rows']:
        assert job['id'] not in seen; seen.add(job['id'])
        if 'endedAt' not in job:
            excluded['notCompleted'] += 1; continue
        a, b, end = [job[k]*1000+offset for k in ['queuedAt', 'startedAt', 'endedAt']]
        assert a <= b <= end
        if not lo <= a <= b <= end <= hi:
            excluded['outsideSealedWindow'] += 1; continue
        kind = job['kind']+str(job['delay'])
        assert kind in ['frame0', 'task0', 'task4']
        name = 'FireAnimationFrame' if job['kind'] == 'frame' else 'TimerFire'
        matches = [e for e in spans if e['name'] == name and e['ts']-tolerance <= b <= end <= e['ts']+e['dur']+tolerance]
        # A passive timestamp record does not expose native timer/RAF IDs.
        # Retain ambiguous matches explicitly instead of inventing an identity.
        bindings[len(matches)] += 1
        jobs.append(dict(id=job['id'], kind=kind, queuedAt=job['queuedAt'], startedAt=job['startedAt'], matchingBrowserCallbacks=len(matches), **partition(a, b)))
    assert jobs and all(any(j['kind'] == k for j in jobs) for k in ['frame0', 'task0', 'task4'])
    summary = {}
    for kind in ['frame0', 'task0', 'task4']:
        selected = [j for j in jobs if j['kind'] == kind]
        summary[kind] = {k: stats(j[k] for j in selected) for k in ['waitMs', 'gcMs', 'scriptMs', 'styleLayoutPaintMs', 'otherObservedMs', 'uncoveredMs']}
        summary[kind]['totalsMs'] = {k: sum(j[k] for j in selected) for k in ['waitMs', 'gcMs', 'scriptMs', 'styleLayoutPaintMs', 'otherObservedMs', 'uncoveredMs']}
    zero_windows = union((j['queuedAt']*1000+offset, j['startedAt']*1000+offset) for j in jobs if j['kind'] == 'task0')
    function_rows = []
    for key, values in functions.items():
        ms = sum(length(clipped(values, a, b)) for a, b in zero_windows)/1000
        if ms:
            function_rows.append(dict(url=key[0], line=key[1], column=key[2], functionName=key[3], withinZeroDelayQueueMs=ms))
    return dict(events=len(events), renderer=dict(pid=renderer[0], tid=renderer[1]), marks=len(marks), windowMs=(hi-lo)/1000,
                markMapping=dict(offsetUs=offset, maximumSpreadUs=max(offsets)-min(offsets)), completedJobsInWindow=len(jobs), excluded=dict(excluded),
                callbackContainment=dict(toleranceUs=tolerance, matches=dict(bindings), scope='Temporal containment only; native task IDs are not recorded by the passive observer.'),
                summary=summary, wholeWindow=partition(lo, hi), longestZeroDelay=sorted([j for j in jobs if j['kind'] == 'task0'], key=lambda j: j['waitMs'], reverse=True)[:10],
                functionsWithinZeroDelay=sorted(function_rows, key=lambda f: f['withinZeroDelayQueueMs'], reverse=True)[:15],
                functionScope='Each function key is unioned independently; different keys may nest and MUST NOT be summed.',
                spanNames=dict(collections.Counter(e['name'] for e in spans)), observedUnionMs=length(all_spans)/1000)

if __name__ == '__main__':
    path = pathlib.Path(sys.argv[1]).resolve(); raw = read(path)
    tracepath = path.parent/'browser-task-trace.json'; sealpath = path.parent/'browser-task-result.json'
    trace, seal = read(tracepath), read(sealpath)
    assert seal['bytes'] == tracepath.stat().st_size
    result = analyze(raw, trace, seal); negative = []
    marker = lambda t: next(e for e in t['traceEvents'] if e.get('name') == 'n08-task-input:1')
    span = lambda t: next(e for e in t['traceEvents'] if e.get('ph') == 'X' and e['pid'] == result['renderer']['pid'] and e['tid'] == result['renderer']['tid'])
    for name, mutate in [
        ('missing-mark', lambda r,t,s: t['traceEvents'].remove(marker(t))),
        ('duplicate-mark', lambda r,t,s: t['traceEvents'].append(copy.deepcopy(marker(t)))),
        ('wrong-input-time', lambda r,t,s: marker(t)['args']['data'].__setitem__('startTime', 0)),
        ('wrong-thread', lambda r,t,s: marker(t).__setitem__('tid', 0)),
        ('wrong-clock', lambda r,t,s: marker(t).__setitem__('ts', marker(t)['ts']+10)),
        ('trace-loss', lambda r,t,s: s.__setitem__('dataLossOccurred', True)),
        ('scalar-overflow', lambda r,t,s: r['presentationInputTrace'].__setitem__('overflow', 1)),
        ('queue-overflow', lambda r,t,s: r['presentationInputTrace']['callbackQueue'].__setitem__('overflow', 1)),
        ('negative-duration', lambda r,t,s: span(t).__setitem__('dur', -1)),
        ('unsealed-capacity', lambda r,t,s: s.__setitem__('bytes', 33554433)),
        ('duplicate-job', lambda r,t,s: r['presentationInputTrace']['callbackQueue']['rows'].append(copy.deepcopy(r['presentationInputTrace']['callbackQueue']['rows'][0]))),
    ]:
        r,t,s = copy.deepcopy(raw),copy.deepcopy(trace),copy.deepcopy(seal); mutate(r,t,s)
        try:
            analyze(r,t,s)
        except AssertionError:
            negative.append(name)
        else:
            raise AssertionError(name)
    # Deliberate nested/overlapping intervals verify the aggregation operator.
    assert union([(0,10),(2,4),(9,12),(12,15),(20,25)]) == [(0,15),(20,25)]
    assert length(clipped([(0,10),(2,4),(9,12),(12,15),(20,25)], 3, 22)) == 14
    hashes = {}
    for p in [path, tracepath, sealpath, path.parent/'browser-task-config.json', pathlib.Path(__file__).resolve(), pathlib.Path('docs/development/contracts/N08-BROWSER-TASK-QUEUE-TRACE.json').resolve()]:
        hashes[str(p)] = sha(p)
    for name in ['input-latency-analysis', 'input-tail-stage-analysis', 'input-gpu-timing-analysis', 'callback-queue-analysis']:
        p = path.parent/(name+'.json'); analysis = read(p); hashes[str(p)] = sha(p)
        for file, h in analysis['hashes'].items():
            assert sha(file) == h; hashes[file] = h
    record = dict(identity='n08-browser-task-queue-analysis/1', status='BOUNDED_RENDERER_WALL_INTERVALS_VALIDATED', qualification='NOT_RUN', raw=str(path), negativeControls=negative, **result,
                  limitations=['First20 diagnostic inputs only; original120 input budget still FAIL. No ordinary performance acceptance.',
                               'Exclusive union partition priority GC/script/render/other; synchronous rendering within a script is assigned to script. CPU cycle time, OS scheduling, timer clamping and GPU service causes are not established.',
                               'Uncovered time is unobserved wall time, not proof of idle. RAF wait includes vsync and task4 includes requested delay. Overlapping jobs must not be summed across kinds.',
                               'Trace does not bind browser compositor completion or physical scanout. Function coordinates refer to the immutable diagnostic bundle.'], hashes=hashes)
    out = path.parent/'browser-task-analysis.json'
    with out.open('x', encoding='utf8') as f:
        json.dump(record, f, indent=2)
    print(json.dumps({k: record[k] for k in ['status','windowMs','markMapping','completedJobsInWindow','callbackContainment','summary','wholeWindow','functionsWithinZeroDelay','negativeControls']}))
