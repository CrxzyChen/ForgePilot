"""Exclusive wall scopes for the current retained build, without CPU sampling."""
import ast
import copy
import hashlib
import json
import pathlib
import sys

root = pathlib.Path.cwd()
source = root / 'scripts/engine-product/analyze-native-execution-cpu.py'
tree = ast.parse(source.read_text(encoding='utf8'))
pure = ast.Module(body=[n for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom, ast.FunctionDef))], type_ignores=[])
ns = {}
exec(compile(pure, str(source), 'exec'), ns)
read, sha, union, partition = [ns[k] for k in ('read', 'sha', 'union', 'partition')]
folder = pathlib.Path(sys.argv[1]).resolve()
gate_path = pathlib.Path(sys.argv[2]).resolve()
hashes = {}


def bound(p):
    p = pathlib.Path(p).resolve()
    data = read(p)
    hashes[str(p)] = sha(p)
    for key in ('hashes', 'sourceHashes', 'artifactHashes', 'projectHashes'):
        for name, h in data.get(key, {}).items():
            assert sha(name) == h, name
            hashes[str(pathlib.Path(name).resolve())] = h
    return data


raw = bound(folder / 'result.json')
gate = bound(gate_path)
fence = bound(folder / 'fence-callback-analysis.json')
native = bound(folder / 'native-message-tasks-analysis.json')
trace = bound(folder / 'gpu-service-trace.json')
bound(folder.parent / 'prepared.json')
assert gate['status'] == 'PASS' and len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
assert raw['status'] == 'PASS' and len(raw['inputs']) == 120
assert raw['retirement'] == dict(checked=13, alive=[])
assert len(raw['hostInputStages']['rows']) == 720 and raw['hostInputStages']['overflow'] == 0
assert len(fence['negativeControls']) == 9 and len(native['negativeControls']) == 5
for name in ('result.json', 'gpu-service-trace.json', 'gpu-service-result.json'):
    assert gate['artifactHashes'][str(folder / name)] == sha(folder / name)


def make_spans(events, renderer, bounds, reads):
    lo, hi = bounds
    thread = [e for e in events if (e.get('pid'), e.get('tid')) == (renderer['pid'], renderer['tid'])]
    def marker(name):
        found = [e for e in thread if e.get('name') == name]
        assert len(found) == 1
        return found[0]['ts']
    assert marker('n08-service-start') == lo and marker('n08-service-end') == hi
    spans = [e for e in thread if e.get('ph') == 'X' and e.get('dur', 0) > 0 and e['ts'] < hi and e['ts'] + e['dur'] > lo]
    assert any(e['name'] == 'SerializedScriptValueFactory::deserialize' for e in spans)
    assert not any(e.get('name', '').startswith('cache-cpu-') for e in thread)
    for r in reads:
        start = marker('native-data-start:' + str(r['index']))
        end = marker('native-data-end:' + str(r['index']))
        assert lo <= start <= end <= hi and abs((end-start)/1000-r['ms']) < .002
        spans.append(dict(name='measured-message-data-getter', ts=start, dur=end-start))
    return spans


bounds = native['completeWindow']
spans = make_spans(trace['traceEvents'], fence['renderer'], bounds, native['reads'])
base_category = ns['category']


def category(e):
    tag = e.get('args', {}).get('chrome_mojo_event_info', {}).get('mojo_interface_tag', '')
    if tag in ('blink.mojom.DevToolsSession', 'blink.mojom.DevToolsAgent'):
        return -1, 'devtools_protocol_scope_not_product_work'
    return base_category(e)


ns['category'] = category
waits = union([[s['cacheTaskEnd']-s['cacheWaitMs']*1000, s['cacheTaskEnd']] for s in fence['segments']])
waits = ns['intersect'](waits, [bounds])
controls = []
for name, mutate in (
    ('missing-deserializer', lambda es: [e for e in es if e.get('name') != 'SerializedScriptValueFactory::deserialize']),
    ('foreign-thread', lambda es: [dict(e, tid=-1) for e in es]),
    ('missing-getter', lambda es: [e for e in es if e.get('name') != 'native-data-start:0']),
    ('profiler-mixed-in', lambda es: es+[dict(name='cache-cpu-start-before', **fence['renderer'])]),
):
    try:
        make_spans(mutate(copy.deepcopy(trace['traceEvents'])), fence['renderer'], bounds, native['reads'])
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
synthetic = [dict(name=n, ts=a, dur=b-a) for n, a, b in [('FunctionCall', 0, 10), ('SerializedScriptValueFactory::deserialize', 2, 8), ('MinorGC', 3, 5)]]
assert partition([[0, 10]], synthetic)['exclusiveMs'] == dict(callback_residual_not_native_self=.004, deserialize_excluding_gc=.004, gc=.002)
controls.append('nested-decode-gc-exclusive')
assert partition([[1, 2]], [])['exclusiveMs'] == dict(untraced_not_assumed_idle=.001)
controls.append('unknown-not-idle')
assert union([[0, 2], [1, 3]]) == [[0, 3]]
controls.append('overlapping-waits-unioned')
for p in (source, pathlib.Path(__file__).resolve()):
    hashes[str(p)] = sha(p)
bound(root / 'docs/development/contracts/N08-RETAINED-NATIVE-TASKS.json')
record = dict(identity='n08-retained-native-tasks-analysis/1', status='EXCLUSIVE_WALL_SCOPES_VALIDATED', qualification='NOT_RUN',
              window=partition([bounds], spans), cacheWait=partition(waits, spans),
              renderer=fence['renderer'], windowUs=bounds, negativeControls=controls,
              fenceControls=fence['negativeControls'], messageControls=native['negativeControls'],
              excludedFences=fence.get('excludedFences', []), unassociatedNativeTasks=fence['unassociatedNativeTasks'],
              retirement=raw['retirement'],
              limitations=['No CPU sampler. Wall scopes include preemption and observation overhead; callback residual is not native self CPU.',
                           'First8 diagnostic inputs plus original120 input correctness. No physical scanout or end-to-end performance qualification.',
                           'GC enclosure does not establish allocation ownership. Missing and ambiguous fence associations remain excluded, never zero.',
                           'Earlier profiler runs differ in instrumentation and cannot establish a before/after speedup.'], hashes=hashes)
out = folder / 'retained-native-tasks-analysis.json'
with out.open('x', encoding='utf8') as f:
    json.dump(record, f, indent=2)
    f.write('\n')
print(json.dumps(dict(path=str(out), window=record['window'], cacheWait=record['cacheWait'], controls=len(controls))))
