"""Partition current-source inter-draw gaps against a sealed renderer trace."""
import collections
import copy
import hashlib
import importlib.util
import json
import math
import pathlib
import statistics
import sys

base_path = pathlib.Path('scripts/engine-product/analyze-browser-task-trace.py').resolve()
spec = importlib.util.spec_from_file_location('browser_intervals', base_path)
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
read, union, clipped, length, stats = base.read, base.union, base.clipped, base.length, base.stats


def analyze(raw, trace, seal, queue):
    assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
    scalar = raw['presentationInputTrace']
    assert scalar['version'] == 'n08-current-presentation-queue/1'
    assert scalar['overflow'] == 0 and 0 < len(scalar['rows']) <= 32768
    assert seal['status'] == 'SEALED' and not seal['dataLossOccurred']
    assert 0 < seal['bytes'] <= 33554432 and len(seal['usage']) <= 64
    assert all(math.isfinite(x['percentFull']) and 0 <= x['percentFull'] < .95 for x in seal['usage'])
    events = trace['traceEvents']
    expected = {'n08-task-start', 'n08-task-end'} | {'n08-task-input:' + str(i) for i in range(1, 21)}
    marks = [e for e in events if e.get('name', '').startswith('n08-task-')]
    assert len(marks) == 22 and {e['name'] for e in marks} == expected
    assert len(seal['markers']['names']) == 22 and set(seal['markers']['names']) == expected
    assert seal['markers']['inputs'] == 20
    first = next(e for e in marks if e['name'] == 'n08-task-start')
    last = next(e for e in marks if e['name'] == 'n08-task-end')
    renderer = (first['pid'], first['tid'])
    names = [e['args']['name'] for e in events if e.get('name') == 'thread_name' and (e['pid'], e['tid']) == renderer]
    assert names == ['CrRendererMain']
    offsets = []
    for event in marks:
        assert (event['pid'], event['tid']) == renderer and event['cat'] == 'blink.user_timing' and event['ph'] == 'I'
        data = event['args']['data']
        detail = json.loads(data['detail'])
        offsets.append(event['ts'] - data['startTime'] * 1000)
        if event['name'].startswith('n08-task-input:'):
            index = int(event['name'].split(':')[1])
            assert detail == dict(inputSequence=index)
            assert raw['inputs'][index - 1]['ack']['inputSequence'] == index
            assert abs(data['startTime'] - raw['inputRendererTimes'][index - 1]['started']) < 1e-5
            assert first['ts'] < event['ts'] < last['ts']
        elif event is first:
            assert detail == dict(firstRow=seal['markers']['firstRow'])
        else:
            assert detail == dict(lastRow=seal['markers']['lastRow'], inputs=20)
    assert max(offsets) - min(offsets) <= 2
    offset = statistics.median(offsets)
    lo, hi = first['ts'], last['ts']
    assert lo < hi
    assert 0 <= seal['markers']['firstRow'] <= seal['markers']['lastRow'] < len(scalar['rows'])
    local = [e for e in events if (e['pid'], e['tid']) == renderer]
    assert not [e for e in local if e['ph'] in ['B', 'E'] and lo <= e['ts'] <= hi]
    spans = []
    for event in local:
        if event['ph'] != 'X':
            continue
        assert math.isfinite(event['ts']) and math.isfinite(event['dur']) and event['dur'] >= 0
        if event['ts'] < hi and event['ts'] + event['dur'] > lo:
            spans.append(event)
    assert spans
    groups = dict(gc=[], preparationCallback=[], script=[], styleLayoutPaint=[], otherObserved=[])
    functions, other_names = collections.defaultdict(list), collections.defaultdict(list)
    for event in spans:
        name = event['name']
        interval = (event['ts'], event['ts'] + event['dur'])
        group = ('gc' if name in {'MinorGC', 'MajorGC'} or name.startswith('V8.GC') else
                 'script' if name in {'FunctionCall', 'RunMicrotasks', 'EvaluateScript', 'EvaluateModule'} else
                 'styleLayoutPaint' if name in {'UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'Layerize', 'UpdateLayerTree'} else 'otherObserved')
        groups[group].append(interval)
        if name == 'FunctionCall':
            data = event['args'].get('data', {})
            key = (data.get('url', ''), data.get('lineNumber'), data.get('columnNumber'), data.get('functionName', ''))
            functions[key].append(interval)
        if group == 'otherObserved':
            other_names[name].append(interval)
    draws, preparations = [], []
    active = None
    previous = -math.inf
    for kind, at, ident, value, extra in scalar['rows']:
        assert math.isfinite(at) and at >= previous
        previous = at
        if kind in [5, 7]:
            assert active is None
            active = (kind, at * 1000 + offset)
        elif kind in [6, 8]:
            assert active is not None and active[0] == kind - 1
            interval = (active[1], at * 1000 + offset)
            assert interval[0] <= interval[1]
            (draws if kind == 6 else preparations).append(interval)
            active = None
    assert active is None
    groups['preparationCallback'] = preparations
    groups = {key: union(value) for key, value in groups.items()}

    def partition(start, end):
        assert lo <= start <= end <= hi
        covered, result = [], {}
        for name, intervals in groups.items():
            combined = union(covered + clipped(intervals, start, end))
            result[name + 'Ms'] = (length(combined) - length(covered)) / 1000
            covered = combined
        result['uncoveredMs'] = ((end - start) - length(covered)) / 1000
        result['waitMs'] = (end - start) / 1000
        assert all(value >= -1e-7 for value in result.values())
        assert abs(sum(value for key, value in result.items() if key != 'waitMs') - result['waitMs']) < 1e-7
        return result

    gaps = [(previous_draw[1], draw[0]) for previous_draw, draw in zip(draws, draws[1:]) if lo <= previous_draw[1] <= draw[0] <= hi]
    assert len(gaps) >= 20
    assert abs(length(union(gaps)) - sum(b - a for a, b in gaps)) < 1e-7
    gap_rows = [dict(startMs=(a-offset)/1000, endMs=(b-offset)/1000, **partition(a, b)) for a, b in gaps]
    jobs, excluded = [], collections.Counter()
    identifiers = set()
    for job in queue['finished']:
        assert job['id'] not in identifiers
        identifiers.add(job['id'])
        a, b = job['queuedAt'] * 1000 + offset, job['terminalAt'] * 1000 + offset
        assert a <= b
        if job['terminal'] != 'entered':
            excluded['canceled'] += 1
            continue
        if not lo <= a <= b <= hi:
            excluded['outsideSealedWindow'] += 1
            continue
        jobs.append(dict(id=job['id'], kind=job['kind']+str(job['requestedDelayMs']), **partition(a, b)))
    assert jobs
    fields = ['waitMs'] + [key+'Ms' for key in groups] + ['uncoveredMs']

    def summary(rows):
        return dict(count=len(rows), distributions={key: stats([row[key] for row in rows]) for key in fields},
                    totalsMs={key: sum(row[key] for row in rows) for key in fields})

    def in_gaps(intervals):
        return sum(length(clipped(intervals, a, b)) for a, b in gaps) / 1000

    function_rows = [dict(url=k[0], line=k[1], column=k[2], name=k[3], intersectGapMs=in_gaps(v)) for k, v in functions.items()]
    return dict(windowMs=(hi-lo)/1000, renderer=dict(pid=renderer[0], tid=renderer[1]),
                markMapping=dict(offsetUs=offset, spreadUs=max(offsets)-min(offsets)),
                interDrawGaps=summary(gap_rows), longestGaps=sorted(gap_rows, key=lambda r:r['waitMs'], reverse=True)[:10],
                jobs={kind: summary([row for row in jobs if row['kind']==kind]) for kind in sorted({row['kind'] for row in jobs})},
                excludedJobs=dict(excluded), trailingPending=queue['trailingPending'], wholeWindow=partition(lo, hi),
                functionsInGaps=sorted(function_rows, key=lambda r:r['intersectGapMs'], reverse=True)[:20],
                otherSpanIntersectionsMs=sorted([(key, in_gaps(value)) for key,value in other_names.items()],key=lambda x:x[1],reverse=True),
                spanNames=dict(collections.Counter(e['name'] for e in spans)))


path = pathlib.Path(sys.argv[1]).resolve()
raw = read(path)
trace_path, seal_path = path.parent/'browser-task-trace.json', path.parent/'browser-task-result.json'
queue_path = path.parent/'current-presentation-queue-analysis.json'
trace, seal, queue_report = read(trace_path), read(seal_path), read(queue_path)
assert seal['bytes'] == trace_path.stat().st_size
assert len(queue_report['negativeControls']) == 6 and len(queue_report['queueNegativeControls']) == 8
queue = queue_report['queue']
result = analyze(raw, trace, seal, queue)
negative = []
marker = lambda t: next(e for e in t['traceEvents'] if e.get('name') == 'n08-task-input:1')
span = lambda t: next(e for e in t['traceEvents'] if e.get('ph') == 'X' and (e['pid'],e['tid']) == (result['renderer']['pid'],result['renderer']['tid']))
for name, mutate in [
    ('missing-mark', lambda r,t,s,q: t['traceEvents'].remove(marker(t))),
    ('wrong-clock', lambda r,t,s,q: marker(t).__setitem__('ts', marker(t)['ts']+10)),
    ('wrong-thread', lambda r,t,s,q: marker(t).__setitem__('tid', -1)),
    ('trace-loss', lambda r,t,s,q: s.__setitem__('dataLossOccurred',True)),
    ('scalar-overflow', lambda r,t,s,q: r['presentationInputTrace'].__setitem__('overflow',1)),
    ('negative-duration', lambda r,t,s,q: span(t).__setitem__('dur',-1)),
    ('trace-capacity', lambda r,t,s,q: s.__setitem__('bytes',33554433)),
    ('duplicate-job', lambda r,t,s,q: q['finished'].append(copy.deepcopy(q['finished'][0]))),
    ('unclosed-draw', lambda r,t,s,q: r['presentationInputTrace']['rows'].remove(next(e for e in r['presentationInputTrace']['rows'] if e[0]==6))),
]:
    r,t,s,q = copy.deepcopy(raw),copy.deepcopy(trace),copy.deepcopy(seal),copy.deepcopy(queue)
    mutate(r,t,s,q)
    try:
        analyze(r,t,s,q)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
assert union([(0,10),(2,4),(9,12),(12,15),(20,25)]) == [(0,15),(20,25)]
assert length(clipped([(0,10),(2,4),(9,12),(12,15),(20,25)],3,22)) == 14
hashes = {}
for file in [path,trace_path,seal_path,queue_path,base_path,pathlib.Path(__file__).resolve(),pathlib.Path('docs/development/contracts/N08-GL-SERVICE-FOCUSED.json').resolve()]:
    hashes[str(file)] = hashlib.sha256(file.read_bytes()).hexdigest()
for file,digest in queue_report['hashes'].items():
    assert hashlib.sha256(pathlib.Path(file).read_bytes()).hexdigest() == digest
    hashes[file] = digest
def mark_uncollected(value):
    if isinstance(value,dict):
        return {k:None if k in {'gcMs','scriptMs','styleLayoutPaintMs'} else mark_uncollected(v) for k,v in value.items()}
    if isinstance(value,list):return [mark_uncollected(v) for v in value]
    return value
result = mark_uncollected(result)
config_path = path.parent/'browser-task-config.json'
assert set(read(config_path)['categories']) == {'toplevel','blink.user_timing','gpu'}
hashes[str(config_path)] = hashlib.sha256(config_path.read_bytes()).hexdigest()
record = dict(identity='n08-focused-browser-queue-analysis/1',status='SEALED_FOCUSED_SERVICE_TRACE_GC_SCRIPT_LAYOUT_NOT_COLLECTED',qualification='NOT_RUN',
              raw=str(path),negativeControls=negative,**result,
              limitations=['Diagnostic first20inputs only; no CPU profiler. Trace still adds overhead; not ordinary performance qualification.',
                           'GC/script/layout categories NOT_COLLECTED, corresponding fields null. Remaining observed scopes are not pure CPU; generic parent tasks and uncovered gaps do not identify native deserialization, GPU execution, OS scheduling or idle.',
                           'Adjacent draw gaps are disjoint. RAF and timer queue cohorts can overlap and must not be added together.',
                           'Function keys and other span name intersections may nest; do not add them as exclusive CPU time.',
                           'A queued RAF wait is not proof of missed vsync; capturePage/GL publication is not physical scanout.'],hashes=hashes)
out = path.parent/'focused-browser-queue-analysis.json'
with out.open('x',encoding='utf8') as stream:
    json.dump(record,stream,indent=2)
print(json.dumps(dict(path=str(out),windowMs=result['windowMs'],gaps=result['interDrawGaps'],functions=result['functionsInGaps'][:6],negativeControls=negative)))
