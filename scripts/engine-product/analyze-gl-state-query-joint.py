"""Joint selected native-call and browser attribution on the identical sealed cohort."""
import collections
import copy
import hashlib
import importlib.util
import json
import pathlib
import sys

base_path = pathlib.Path('scripts/engine-product/analyze-browser-task-trace.py').resolve()
spec = importlib.util.spec_from_file_location('intervals', base_path)
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
union, clipped, length, read = base.union, base.clipped, base.length, base.read


def analyze(instances, browser, trace):
    offset = browser['markMapping']['offsetUs']
    owner = browser['renderer']
    events = [e for e in trace['traceEvents'] if e.get('pid') == owner['pid'] and e.get('tid') == owner['tid']]
    lo = next(e['ts'] for e in events if e.get('name') == 'n08-task-start')
    hi = next(e['ts'] for e in events if e.get('name') == 'n08-task-end')
    assert abs((hi-lo)/1000-browser['windowMs']) < 1e-7
    native = [e for e in events if e.get('name') == 'SerializedScriptValueFactory::deserialize' and e.get('ph') == 'X' and lo <= e['ts'] <= e['ts']+e['dur'] <= hi]
    assert native, 'NATIVE_DESERIALIZATION_NOT_OBSERVED'
    assert all(e.get('cat') == 'blink' and e['dur'] >= 0 for e in native)
    assert calls and len({r['id'] for r in calls}) == len(calls)
    assert all(lo <= r['startUs'] <= r['endUs'] <= hi for r in calls)
    assert abs(length(union([(r['startUs'],r['endUs']) for r in calls]))-sum(r['endUs']-r['startUs'] for r in calls)) < 1e-5
    groups = dict(gc=[], glError=[], glActivity=[], glStateQuery=[], glOther=[], deserialize=[], serialize=[], script=[], layoutPaint=[], otherObserved=[])
    for r in calls:
        assert r['method'] in {'getBufferParameter', 'getShaderParameter', 'isContextLost', 'getIndexedParameter', 'readPixels', 'getBufferSubData', 'fenceSync', 'isBuffer', 'getAttribLocation', 'getTexParameter', 'getUniformLocation', 'getUniform', 'flush', 'isEnabled', 'isTexture', 'clientWaitSync', 'isProgram', 'getParameter', 'getProgramParameter', 'getError', 'checkFramebufferStatus', 'activity'}
        group='glError' if r['method']=='getError' else 'glActivity' if r['method']=='activity' else 'glOther' if r['method'] in {'getBufferSubData','readPixels','fenceSync','clientWaitSync','flush'} else 'glStateQuery'
        groups[group].append((r['startUs'],r['endUs']))
    functions = collections.defaultdict(list)
    for event in events:
        if event.get('ph') != 'X':
            continue
        a, b, name = event['ts'], event['ts']+event['dur'], event['name']
        assert b >= a
        group = ('gc' if name in {'MinorGC', 'MajorGC'} or name.startswith('V8.GC') else
                 'deserialize' if name == 'SerializedScriptValueFactory::deserialize' else
                 'serialize' if name == 'SerializedScriptValueFactory::create' else
                 'script' if name in {'FunctionCall', 'RunMicrotasks', 'EvaluateScript', 'EvaluateModule'} else
                 'layoutPaint' if name in {'UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'Layerize', 'UpdateLayerTree'} else 'otherObserved')
        groups[group].append((a, b))
        if name == 'FunctionCall':
            data = event['args'].get('data', {})
            key = (data.get('url', ''), data.get('lineNumber'), data.get('columnNumber'), data.get('functionName', ''))
            functions[key].append((a, b))
    groups = {k: union(v) for k, v in groups.items()}
    frames = {f['id']: f for f in instances['frames']}
    incoming = {p['next']: p for p in instances['between']}
    eligible = {ident for ident, f in frames.items() if ident in incoming and
                lo <= incoming[ident]['start']*1000+offset <= f['publishedAt']*1000+offset <= hi}
    assert len(eligible) >= 20
    cycles = [(incoming[i]['start']*1000+offset, frames[i]['publishedAt']*1000+offset) for i in eligible]
    assert abs(length(union(cycles))-sum(b-a for a, b in cycles)) < 1e-5
    selected = [v for v in instances['intervals'] if v['instance'] in eligible]
    phase_ranges = collections.defaultdict(list)
    for ident in eligible:
        parts = sorted((v['start'], v['end']) for v in selected if v['instance'] == ident and v['end'] > v['start'])
        assert parts, 'EMPTY_OR_REVERSED_CYCLE'
        assert parts[0][0] == incoming[ident]['start'] and parts[-1][1] == frames[ident]['publishedAt']
        assert all(abs(a[1]-b[0]) < 1e-7 for a, b in zip(parts, parts[1:]))
    for part in selected:
        a, b = part['start']*1000+offset, part['end']*1000+offset
        assert lo <= a <= b <= hi
        phase_ranges[part['kind']].append((a, b))
    phases = {}
    all_ranges = []
    for kind, spans in phase_ranges.items():
        ranges = union(spans)
        assert abs(length(ranges)-sum(b-a for a, b in spans)) < 1e-5
        covered, categories = [], {}
        for name, source in groups.items():
            intersection = union([v for a, b in ranges for v in clipped(source, a, b)])
            combined = union(covered+intersection)
            categories[name+'Ms'] = (length(combined)-length(covered))/1000
            covered = combined
        categories['uncoveredMs'] = (length(ranges)-length(covered))/1000
        total = length(ranges)/1000
        assert all(v >= -1e-7 for v in categories.values()) and abs(sum(categories.values())-total) < 1e-7
        entries = []
        for (url, line, column, name), source in functions.items():
            wall = sum(length(clipped(source, a, b)) for a, b in ranges)/1000
            if wall > 0:
                entries.append(dict(url=url, line=line, column=column, name=name, intersectGapMs=wall))
        phases[kind] = dict(intervals=len(spans), totalMs=total, exclusiveMs=categories,
                           functions=sorted(entries, key=lambda v: v['intersectGapMs'], reverse=True)[:10])
        all_ranges.extend(ranges)
    assert abs(length(union(all_ranges))-sum(length(v) for v in phase_ranges.values())) < 1e-5
    assert abs(length(union(all_ranges))-length(union(cycles))) < 1e-5
    return dict(cycles=len(eligible), cycleTotalMs=length(union(cycles))/1000,
                nativeDeserialize=dict(events=len(native), grossWallMs=sum(e['dur'] for e in native)/1000,
                  observedThreadCpuMs=sum(e.get('tdur',0) for e in native)/1000,
                  missingThreadDuration=sum('tdur' not in e for e in native),
                  maxWallMs=max(e['dur'] for e in native)/1000,
                  p95WallMs=sorted(e['dur'] for e in native)[int((len(native)-1)*.95)]/1000),
                sealedWindowMs=(hi-lo)/1000, phasePriority=list(groups)+['uncovered'], phases=phases)


folder = pathlib.Path(sys.argv[1]).resolve()
instance_path = folder/'presentation-instances-analysis.json'
browser_path = folder/'retained-browser-queue-analysis.json'
trace_path = folder/'browser-task-trace.json'
instances, browser, trace = read(instance_path), read(browser_path), read(trace_path)
native_path = folder/'gl-state-query-analysis.json'
native_report = read(native_path)
assert len(native_report['negativeControls']) == 8
calls = native_report['rows']
assert instances['status'] == 'ACTUAL_INSTANCE_AND_FENCE_PAIRS_MEASURED'
assert browser['status'] == 'SEALED_CURRENT_SOURCE_GAP_PARTITION'
assert len(instances['negativeControls']) == 10 and len(browser['negativeControls']) == 9
assert instances['raw'] == browser['raw']
hashes = {}
for report in (instances, browser, native_report):
    for name, expected in report['hashes'].items():
        assert hashlib.sha256(pathlib.Path(name).read_bytes()).hexdigest() == expected
        hashes[name] = expected
result = analyze(instances, browser, trace)
negative = []
for name, mutate in [
    ('duplicate-interval', lambda r: r['intervals'].extend(copy.deepcopy(r['intervals']))),
    ('missing-phase', lambda r: r.__setitem__('intervals', [v for v in r['intervals'] if v['kind'] != 'activeStep'])),
    ('reversed-interval', lambda r: [v.__setitem__('end', v['start']-1) for v in r['intervals']]),
    ('wrong-publication-boundary', lambda r: [v.__setitem__('publishedAt', v['publishedAt']+1) for v in r['frames']]),
]:
    broken = copy.deepcopy(instances)
    mutate(broken)
    try:
        analyze(broken, browser, trace)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
def selected_deserialize(e):
    return e.get('name') == 'SerializedScriptValueFactory::deserialize' and e.get('pid') == browser['renderer']['pid'] and e.get('tid') == browser['renderer']['tid']
for name, mutate in [
    ('missing-native-marker', lambda t: t.__setitem__('traceEvents', [e for e in t['traceEvents'] if not selected_deserialize(e)])),
    ('native-wrong-thread', lambda t: [e.__setitem__('tid',-1) for e in t['traceEvents'] if selected_deserialize(e)]),
    ('native-negative-duration', lambda t: [e.__setitem__('dur',-1) for e in t['traceEvents'] if selected_deserialize(e)]),
]:
    broken = copy.deepcopy(trace)
    mutate(broken)
    try:
        analyze(instances, browser, broken)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
original_calls = calls
for name, mutate in [('duplicate-native', lambda a: a.append(copy.deepcopy(a[0]))),
                     ('native-outside-window', lambda a: a[0].__setitem__('startUs',0)),
                     ('unknown-native-method', lambda a: a[0].__setitem__('method','unknown'))]:
    calls = copy.deepcopy(original_calls)
    mutate(calls)
    try:
        analyze(instances, browser, trace)
    except AssertionError:
        negative.append(name)
    else:
        raise AssertionError(name)
calls = original_calls
for path in (native_path, instance_path, browser_path, trace_path, base_path, pathlib.Path(__file__).resolve(), pathlib.Path('docs/development/contracts/N08-GL-STATE-QUERIES.json').resolve()):
    hashes[str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()
record = dict(identity='n08-gl-state-query-joint-attribution/1', status='JOINT_NATIVE_BROWSER_EXCLUSIVE_INSTANCE_PHASES',
              qualification='NOT_RUN', raw=instances['raw'], **result, negativeControls=negative,
              limitations=['Only cycles wholly inside the first20-input browser trace; never subtract this cohort from full120 distributions.',
                           'Deserialize events measure observed Blink structured-value deserialization wall scopes; GC overlap removed in phase partitions. Other native paths may not emit this marker. Script remainder is not pureJS CPU.',
                           'GL spans include marker and argument overhead, not native selfCPU; thread clocks are not partitioned or inferred from wall overlap.',
                           'Generic browser parent spans and uncovered intervals do not prove idle, OS scheduling, GPU execution or completion time.',
                           'Function entry intersections can nest and are not additive self CPU costs.'], hashes=hashes)
out = folder/'gl-state-query-joint-analysis.json'
with out.open('x', encoding='utf-8') as stream:
    json.dump(record, stream, indent=2)
print(json.dumps(dict(path=str(out), cycles=result['cycles'], nativeDeserialize=result['nativeDeserialize'], cycleTotalMs=result['cycleTotalMs'],
                      phases={k: {q: v[q] for q in ('totalMs', 'exclusiveMs')} for k, v in result['phases'].items()}, negativeControls=negative)))
