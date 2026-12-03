"""Resolve exclusive callback wall intervals using already validated trace clocks."""
import ast
import json
import pathlib
import sys

source = pathlib.Path('scripts/engine-product/analyze-native-execution-cpu.py').resolve()
code = source.read_text(encoding='utf8')
before = "label=category(e)[1];name=e['name']"
assert code.count(before) == 1
code = code.replace(before, "label=category(e)[1];name=json.dumps(dict(name=e['name'],args=e.get('args',{})),sort_keys=True)")
tree = ast.parse(code)
ns = {}
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom, ast.FunctionDef))], type_ignores=[]), str(source), 'exec'), ns)
read, sha = ns['read'], ns['sha']
folder = pathlib.Path(sys.argv[1]).resolve()
a = read(folder / 'retained-native-tasks-analysis.json')
for p, h in a['hashes'].items():
    assert sha(p) == h, p
n = read(folder / 'native-message-tasks-analysis.json')
f = read(folder / 'fence-callback-analysis.json')
t = read(folder / 'gpu-service-trace.json')
start, end = a['windowUs']
thread = [e for e in t['traceEvents'] if (e.get('pid'), e.get('tid')) == (a['renderer']['pid'], a['renderer']['tid'])]
marks = {e['name']: e['ts'] for e in thread if e.get('name', '').startswith('native-data-')}
spans = [e for e in thread if e.get('ph') == 'X' and e.get('dur', 0) > 0 and e['ts'] < end and e['ts']+e['dur'] > start]
for r in n['reads']:
    lo, hi = [marks[p+str(r['index'])] for p in ('native-data-start:', 'native-data-end:')]
    spans.append(dict(name='measured-message-data-getter', ts=lo, dur=hi-lo))
base_category = ns['category']


def category(e):
    tag = e.get('args', {}).get('chrome_mojo_event_info', {}).get('mojo_interface_tag', '')
    return (-1, 'devtools_protocol_scope_not_product_work') if tag in ('blink.mojom.DevToolsSession', 'blink.mojom.DevToolsAgent') else base_category(e)


ns['category'] = category
waits = ns['union']([[s['cacheTaskEnd']-s['cacheWaitMs']*1000, s['cacheTaskEnd']] for s in f['segments']])
waits = ns['intersect'](waits, [[start, end]])
result = ns['partition'](waits, spans)
for k, v in result['exclusiveMs'].items():
    assert abs(v-a['cacheWait']['exclusiveMs'][k]) < .00001
result['details'] = [dict(r, category='js-callback-scope-not-native-self') for r in result['details'] if r['category'] == 'callback_residual_not_native_self']
result['exclusiveMs']['js-callback-scope-not-native-self'] = result['exclusiveMs']['callback_residual_not_native_self']
paths = [folder / name for name in ('retained-native-tasks-analysis.json', 'native-message-tasks-analysis.json', 'fence-callback-analysis.json', 'gpu-service-trace.json')]+[source, pathlib.Path(__file__).resolve()]
report = dict(identity='n08-retained-native-callback-details/1', qualification='NOT_RUN', cacheWaitUnion=result, hashes={str(p): sha(p) for p in paths})
with (folder / 'native-wait-partition-analysis.json').open('x', encoding='utf8') as out:
    json.dump(report, out, indent=2)
    out.write('\n')
print(json.dumps(dict(callbackMs=result['exclusiveMs']['js-callback-scope-not-native-self'], details=len(result['details']))))
