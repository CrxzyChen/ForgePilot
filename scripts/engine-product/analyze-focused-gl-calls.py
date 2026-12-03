"""Pair actual same-thread trace timestamps around unchanged GL expressions."""
import collections
import copy
import hashlib
import importlib.util
import json
import math
import pathlib
import sys

base_path = pathlib.Path('scripts/engine-product/analyze-browser-task-trace.py').resolve()
spec = importlib.util.spec_from_file_location('intervals', base_path)
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
read, union, clipped, length = base.read, base.union, base.clipped, base.length


def stats(values):
    assert values and all(math.isfinite(v) for v in values)
    ordered = sorted(values)
    return dict(samples=len(values), totalMs=sum(values), meanMs=sum(values)/len(values),
                p50Ms=ordered[(len(values)-1)//2], p95Ms=ordered[math.ceil(len(values)*.95)-1],
                minMs=ordered[0], maxMs=ordered[-1])


def analyze(trace, browser, receipt, instances):
    assert receipt['identity'] == 'n08-gl-state-query-marks/1'
    assert receipt['retired'] and receipt['overflow'] == 0 and 0 < receipt['calls'] <= 16384
    owner = browser['renderer']
    all_marks = [e for e in trace['traceEvents'] if e.get('name', '').startswith('n08-gl:')]
    assert len(all_marks) == receipt['calls']*2
    assert all(e.get('pid') == owner['pid'] and e.get('tid') == owner['tid'] for e in all_marks)
    events = [e for e in trace['traceEvents'] if e.get('pid') == owner['pid'] and e.get('tid') == owner['tid']]
    lo = next(e['ts'] for e in events if e.get('name') == 'n08-task-start')
    hi = next(e['ts'] for e in events if e.get('name') == 'n08-task-end')
    gc = union([(e['ts'], e['ts']+e['dur']) for e in events if e.get('ph') == 'X' and
                (e['name'] in {'MinorGC', 'MajorGC'} or e['name'].startswith('V8.GC'))])
    pairs = collections.defaultdict(dict)
    for event in all_marks:
        _, ident, side = event['name'].split(':')
        ident = int(ident)
        assert 1 <= ident <= receipt['calls'] and side in {'b', 'e'} and side not in pairs[ident]
        assert event['ph'] == 'I' and event['cat'] == 'blink.user_timing'
        assert all(isinstance(event.get(k), (int, float)) and math.isfinite(event[k]) for k in ('ts', 'tts'))
        assert lo <= event['ts'] <= hi
        detail = json.loads(event['args']['data']['detail'])
        assert detail['method'] in {'getBufferParameter', 'getShaderParameter', 'isContextLost', 'getIndexedParameter', 'readPixels', 'getBufferSubData', 'fenceSync', 'isBuffer', 'getAttribLocation', 'getTexParameter', 'getUniformLocation', 'getUniform', 'flush', 'isEnabled', 'isTexture', 'clientWaitSync', 'isProgram', 'getParameter', 'getProgramParameter', 'getError', 'checkFramebufferStatus', 'activity'}
        assert isinstance(detail['instance'], int) and 0 <= detail['instance'] <= instances['created']
        pairs[ident][side] = (event, detail)
    assert set(pairs) == set(range(1, receipt['calls']+1))
    rows = []
    for ident, pair in sorted(pairs.items()):
        assert set(pair) == {'b', 'e'}
        (a, detail), (b, end_detail) = pair['b'], pair['e']
        assert detail == end_detail
        wall, thread = (b['ts']-a['ts'])/1000, (b['tts']-a['tts'])/1000
        assert wall >= 0 and thread >= 0
        rows.append(dict(id=ident, **detail, startUs=a['ts'], endUs=b['ts'],
                         wallMs=wall, threadMs=thread, wallMinusThreadMs=wall-thread,
                         gcOverlapMs=length(clipped(gc, a['ts'], b['ts']))/1000))
    ranges = [(r['startUs'], r['endUs']) for r in rows]
    assert abs(length(union(ranges))/1000-sum(r['wallMs'] for r in rows)) < 1e-6, 'OVERLAPPING_NATIVE_CALLS'
    groups = {}
    for key in sorted({r['scope']+':'+r['method'] for r in rows}):
        selected = [r for r in rows if r['scope']+':'+r['method'] == key]
        groups[key] = dict(calls=len(selected), **{k: stats([r[k] for r in selected])
            for k in ('wallMs', 'threadMs', 'wallMinusThreadMs', 'gcOverlapMs')},
            threadExceedsWall=[r['id'] for r in selected if r['threadMs'] > r['wallMs']])
    return dict(windowMs=(hi-lo)/1000, calls=len(rows), groups=groups,
                totals={k: sum(r[k] for r in rows) for k in ('wallMs', 'threadMs', 'wallMinusThreadMs', 'gcOverlapMs')},
                threadExceedsWall=[r for r in rows if r['threadMs'] > r['wallMs']], rows=rows)


folder = pathlib.Path(sys.argv[1]).resolve()
trace_path, browser_path = folder/'browser-task-trace.json', folder/'focused-browser-queue-analysis.json'
receipt_path, instance_path = folder/'gl-native-marks.json', folder/'presentation-instances-analysis.json'
trace, browser, receipt, instances = [read(p) for p in (trace_path, browser_path, receipt_path, instance_path)]
assert len(browser['negativeControls']) == 9 and len(instances['negativeControls']) == 10
result = analyze(trace, browser, receipt, instances)
def first(t, side):
    return next(e for e in t['traceEvents'] if e.get('name') == 'n08-gl:1:'+side)
negative = []
for name, mutate in [
    ('missing-end', lambda t, r: t['traceEvents'].remove(first(t, 'e'))),
    ('duplicate-mark', lambda t, r: t['traceEvents'].append(copy.deepcopy(first(t, 'b')))),
    ('wrong-thread', lambda t, r: first(t, 'e').__setitem__('tid', -1)),
    ('missing-thread-clock', lambda t, r: first(t, 'e').pop('tts')),
    ('backwards-thread-clock', lambda t, r: first(t, 'e').__setitem__('tts', first(t, 'b')['tts']-1)),
    ('mismatched-metadata', lambda t, r: first(t, 'e')['args']['data'].__setitem__('detail', json.dumps(dict(scope='wrong', method='flush', instance=0)))),
    ('unknown-method', lambda t, r: first(t, 'e')['args']['data'].__setitem__('detail', json.dumps(dict(scope='wrong', method='unknown', instance=0)))),
    ('overflow', lambda t, r: r.__setitem__('overflow', 1)),
]:
    broken, broken_receipt = copy.deepcopy(trace), copy.deepcopy(receipt)
    mutate(broken, broken_receipt)
    try:
        analyze(broken, browser, broken_receipt, instances)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
hashes = {}
for report in (browser, instances):
    for path, expected in report['hashes'].items():
        assert hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest() == expected
        hashes[path] = expected
for p in (trace_path, browser_path, receipt_path, instance_path, base_path, pathlib.Path(__file__).resolve(),
          pathlib.Path('docs/development/contracts/N08-GL-SERVICE-FOCUSED.json').resolve()):
    hashes[str(p)] = hashlib.sha256(p.read_bytes()).hexdigest()
def mark_uncollected(value):
    if isinstance(value,dict):return {k:None if k=='gcOverlapMs' else mark_uncollected(v) for k,v in value.items()}
    if isinstance(value,list):return [mark_uncollected(v) for v in value]
    return value
result = mark_uncollected(result)
assert set(read(folder/'browser-task-config.json')['categories']) == {'toplevel','blink.user_timing','gpu'}
record = dict(identity='n08-focused-gl-state-query-analysis/1', status='PAIRED_GL_WALL_AND_THREAD_CLOCKS',
              qualification='NOT_RUN', raw=instances['raw'], **result, negativeControls=negative,
              limitations=['Actual selected GL expressions plus marker/argument overhead, not pure native function self time.',
                           'Thread time is trace tts difference. Signed wall-minus-thread includes blocking/preemption/measurement effects; not exclusively driver orGPU.',
                           'Thread-greater-than-wall anomalies are retained explicitly, never silently clamped or discarded.',
                           'Only selected calls in first20inputs. GC NOT_COLLECTED in this service-focused cohort; every gcOverlapMs field is null. Do not subtract from full120input percentiles.',
                           'No extraGLcalls orCPUprofiler; diagnostic marks still add overhead. No ordinary performance qualification.'], hashes=hashes)
out = folder/'focused-gl-state-query-analysis.json'
with out.open('x', encoding='utf-8') as stream:
    json.dump(record, stream, indent=2)
print(json.dumps(dict(path=str(out), calls=result['calls'], totals=result['totals'],
                      anomalies=len(result['threadExceedsWall']), groups=result['groups'], negativeControls=negative)))
