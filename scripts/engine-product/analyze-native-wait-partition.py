"""Disjoint measured cache waits, without interpreting JS enclosure as native CPU."""
import collections, copy, hashlib, json, math, pathlib, statistics, sys

folder = pathlib.Path(sys.argv[1]).resolve()
hashes = {}

def read(path):
    path = pathlib.Path(path).resolve()
    hashes[str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()
    return json.loads(path.read_text(encoding='utf8'))

fence = read(folder/'fence-callback-analysis.json')
native = read(folder/'native-message-tasks-analysis.json')
trace = read(folder/'gpu-service-trace.json')
raw = read(folder/'result.json')
for analysis in (fence, native):
    for path, expected in analysis['hashes'].items():
        assert hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest() == expected, path
        hashes[path] = expected
assert len(fence['negativeControls']) == 9 and len(native['negativeControls']) == 5
assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
assert raw['retirement'] == dict(checked=13, alive=[])
start, end = native['completeWindow']

def union(rows):
    result = []
    for lo, hi in sorted(rows):
        assert lo <= hi
        if lo == hi:
            continue
        if result and lo <= result[-1][1]:
            result[-1][1] = max(result[-1][1], hi)
        else:
            result.append([lo, hi])
    return result

def overlap(rows, lo, hi):
    return sum(max(0, min(b, hi)-max(a, lo)) for a, b in rows)

def category(e):
    name = e['name']
    if name in ('MinorGC', 'MajorGC') or name.startswith('V8.GC') or (name == 'ThreadControllerImpl::RunTask' and any(s in e.get('args', {}).get('src_file', '') for s in ('cppgc', 'v8/src/heap/'))):
        return 0, 'explicit-gc'
    if name == 'SerializedScriptValueFactory::deserialize':
        return 1, 'explicit-deserialize-excluding-gc'
    if name in ('ImplementationBase::WaitForCmd', 'CommandBufferHelper::Finish', 'CommandBufferProxyImpl::WaitForGetOffset'):
        return 2, 'gpu-client-synchronous-wait'
    if name == 'measured-message-data-getter':
        return 3, 'getter-residual-excluding-gc-and-deserialize'
    if name.startswith(('GLES2', 'WebGL', 'CommandBuffer', 'RasterImplementation')):
        return 4, 'gpu-client-other'
    if name in ('Layerize', 'Layout', 'Paint', 'PrePaint', 'UpdateLayoutTree', 'HitTest'):
        return 5, 'browser-layout-paint'
    if name == 'FunctionCall':
        return 6, 'js-callback-scope-not-native-self'
    if name in ('ThreadControllerImpl::RunTask', 'SimpleWatcher::OnHandleReady', 'Receive mojo message', 'Receive mojo reply'):
        return 8, 'dispatch-task-residual-not-deserialize'
    return 7, 'other-browser-scope'

def select_events(events):
    selected = [e for e in events if e.get('pid') == fence['renderer']['pid'] and e.get('tid') == fence['renderer']['tid']]
    for name, timestamp in [('n08-service-start', start), ('n08-service-end', end)]:
        markers = [e for e in selected if e['name'] == name]
        assert len(markers) == 1 and markers[0]['ts'] == timestamp
    spans = [e for e in selected if e.get('ph') == 'X' and e.get('dur', 0) > 0 and e['ts'] < end and e['ts']+e['dur'] > start]
    assert any(e['name'] == 'SerializedScriptValueFactory::deserialize' for e in spans)
    for row in native['reads']:
        points = []
        for prefix in ('native-data-start:', 'native-data-end:'):
            matches = [e for e in selected if e['name'] == prefix+str(row['index'])]
            assert len(matches) == 1
            points.append(matches[0]['ts'])
        lo, hi = points
        assert start <= lo <= hi <= end and abs((hi-lo)/1000-row['ms']) < .002
        spans.append(dict(name='measured-message-data-getter', ts=lo, dur=hi-lo, ph='X', args=dict(index=row['index'], serial=row['serial'])))
    return spans

events = select_events(trace['traceEvents'])

def partition(windows, spans=events):
    windows = union(windows)
    edges = []
    for i, e in enumerate(spans):
        for lo, hi in windows:
            a, b = max(lo, e['ts']), min(hi, e['ts']+e['dur'])
            if a < b:
                edges.extend([(a, 1, i), (b, -1, i)])
    for i, (lo, hi) in enumerate(windows):
        edges.extend([(lo, 1, -i-1), (hi, -1, -i-1)])
    active, inside = set(), set()
    counts, details = collections.defaultdict(float), collections.defaultdict(float)
    pieces = []
    previous = None
    for at, mode, i in sorted(edges):
        if previous is not None and previous < at and inside:
            if active:
                index = min(active, key=lambda j: (category(spans[j])[0], spans[j]['dur'], -spans[j]['ts'], j))
                event = spans[index]
                label = category(event)[1]
                name = event['name']
                # Preserve complete identities for subsequent source-map/task analysis.
                detail = json.dumps(dict(name=name, args=event.get('args', {})), sort_keys=True)
            else:
                label = detail = 'untraced-not-assumed-idle'
            counts[label] += (at-previous)/1000
            details[(label, detail)] += (at-previous)/1000
            pieces.append(dict(start=previous, end=at, category=label))
        target = inside if i < 0 else active
        if mode == 1:
            target.add(i)
        else:
            target.remove(i)
        previous = at
    total = sum(hi-lo for lo, hi in windows)/1000
    assert abs(sum(counts.values())-total) < .00001
    return dict(totalMs=total, exclusiveMs=dict(counts), details=[dict(category=k[0], event=k[1], ms=v) for k,v in sorted(details.items(), key=lambda item:-item[1])]), pieces

waits = []
for row in fence['segments']:
    lo, hi = row['cacheTaskEnd']-row['cacheWaitMs']*1000, row['cacheTaskEnd']
    assert start <= lo <= hi <= end
    waits.append([lo, hi])
cache, pieces = partition(waits)
whole, _ = partition([[start, end]])
individual = []
for row, interval in zip(fence['segments'], waits):
    values = collections.defaultdict(float)
    for piece in pieces:
        values[piece['category']] += max(0, min(interval[1], piece['end'])-max(interval[0], piece['start']))/1000
    assert abs(sum(values.values())-row['cacheWaitMs']) < .00001
    individual.append(dict(**row, start=interval[0], end=interval[1], exclusiveMs={k:v for k,v in values.items() if v>0}))

gc_windows = union([[e['ts'], e['ts']+e['dur']] for e in events if category(e)[0] == 0])
getter_windows = union([[e['ts'], e['ts']+e['dur']] for e in events if e['name']=='measured-message-data-getter'])
decode = []
for e in events:
    if e['name'] != 'SerializedScriptValueFactory::deserialize':
        continue
    lo, hi = max(start, e['ts']), min(end, e['ts']+e['dur'])
    decode.append(dict(start=lo, end=hi, wallMs=(hi-lo)/1000, gcMs=overlap(gc_windows,lo,hi)/1000,
        getterOverlapMs=overlap(getter_windows,lo,hi)/1000,
        cacheWaitOverlapMs=overlap(union(waits),lo,hi)/1000))
assert decode
negative = []
for name, edit in [
    ('missing-deserializer', lambda es: [e for e in es if e['name'] != 'SerializedScriptValueFactory::deserialize']),
    ('foreign-renderer-thread', lambda es: [dict(e, tid=-1) for e in es]),
    ('missing-getter-marker', lambda es: [e for e in es if e['name'] != 'native-data-start:0']),
]:
    try:
        select_events(edit(trace['traceEvents']))
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
try:
    partition([[2, 1]], [])
except AssertionError:
    negative.append('reversed-window')
else:
    raise AssertionError('reversed-window')
synthetic = [dict(name=n, ts=lo, dur=hi-lo) for n,lo,hi in [('FunctionCall',0,10), ('SerializedScriptValueFactory::deserialize',2,8), ('MinorGC',3,5)]]
test, _ = partition([[0,10]], synthetic)
assert test['exclusiveMs'] == {'js-callback-scope-not-native-self':.004, 'explicit-deserialize-excluding-gc':.004, 'explicit-gc':.002}
assert union([[0,5],[2,6],[6,8]]) == [[0,8]]
assert overlap([[0,4],[8,10]],2,9) == 3
assert partition([[3,3]],[])[0]['totalMs'] == 0
checks = ['nested GC subtracted from deserialize', 'callback scope never native self', 'overlap union conservation', 'disjoint clipping', 'zero-duration boundary excluded']

def stats(xs):
    xs=sorted(xs)
    return dict(count=len(xs), meanMs=statistics.mean(xs), p95Ms=xs[math.ceil(.95*len(xs))-1], maxMs=xs[-1], totalMs=sum(xs))

read(pathlib.Path('docs/development/contracts/N08-NATIVE-WAIT-PARTITION.json'))
hashes[str(pathlib.Path(__file__).resolve())] = hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest()
record=dict(identity='n08-native-wait-partition/1', status='EXPLICIT_DESERIALIZE_GC_AND_CACHE_WAIT_PARTITIONED', qualification='NOT_RUN',
    renderer=fence['renderer'], windowUs=[start,end], windowMs=(end-start)/1000,
    cacheWaitUnion=cache, wholeWindow=whole, individualWaits=individual,
    longestWaits=sorted(individual,key=lambda r:-r['cacheWaitMs'])[:10],
    deserialize=dict(spans=decode, wall=stats([r['wallMs'] for r in decode]), excludingGC=stats([r['wallMs']-r['gcMs'] for r in decode]),
        fullyInsideMessageGetter=sum(abs(r['wallMs']-r['getterOverlapMs']) < .002 for r in decode)),
    originalNegativeControls=fence['negativeControls']+native['negativeControls'],negativeControls=negative,checks=checks,
    unassociatedNativeTasks=fence['unassociatedNativeTasks'], excludedFences=fence['excludedFences'],
    boundaryCrossingSpans=sum(e['ts']<start or e['ts']+e['dur']>end for e in events),
    limitations=['Same-thread complete X spans are clipped to original marker bounds; incomplete B/E events are not assigned a fabricated duration.',
        'Priorities produce exclusive wall occupancy, not instruction-level CPU attribution. Callback scope includes JavaScript and uninstrumented native work.',
        'Message data getter includes decode, allocation and observer boundary costs; explicit deserialize spans provide narrower trace evidence, not all transport overhead.',
        'Individual overlapping cache waits are not additive. Cache-wait union is the aggregate denominator.',
        'Tracing and getter instrumentation remain; no counterfactual latency gain or ordinary performance qualification is claimed.'], hashes=hashes)
out=folder/'native-wait-partition-analysis.json'
with out.open('x',encoding='utf8') as file:
    json.dump(record,file,indent=2);file.write('\n')
print(json.dumps(dict(path=str(out),cache=cache['exclusiveMs'],whole=whole['exclusiveMs'],decode=record['deserialize']['excludingGC'],longest=record['longestWaits'][:2],negativeControls=len(negative)+14)))
