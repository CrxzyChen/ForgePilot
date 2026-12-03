"""Separate profiler setup from observed cache waits; never label Mojo as decode."""
import collections, hashlib, json, pathlib, sys

root = pathlib.Path.cwd()
folder = pathlib.Path(sys.argv[1]).resolve()
source = root / 'artifacts/engine-product/N08/stable-cache-cpu-analysis-909v7jnq/native-work.py'
# Reuse the already checked union, sample exclusions, and exclusive trace priority.
# Execute only definitions and input validation; preserve the original output.
namespace = {'__file__': str(source)}
prefix = source.read_text(encoding='utf8').split('\nraw=[]\n')[0]
assert 'def partition(windows):' in prefix
exec(compile(prefix, str(source), 'exec'), namespace)
prior = namespace['prior']
intersect, union, partition = (namespace[k] for k in ('intersect', 'union', 'partition'))
start, end = prior['clockBrackets']['start'][1], prior['clockBrackets']['end'][0]
assert start < end
steady = [[start, end]]
waits = intersect(namespace['waits'], steady)
program = intersect(namespace['program'], steady)
cpu = namespace['cpu']
rows = {n['id']: n for n in prior['ranked']}
weights = collections.defaultdict(lambda: [0., 0.])
cursor = high = cpu['startTime']
anomalies = []
def length(windows):
    return sum(b-a for a, b in windows)/1000
for index, (sample, delta) in enumerate(zip(cpu['samples'], cpu['timeDeltas'])):
    nxt = cursor + delta
    if nxt < cursor or cursor < high:
        anomalies.append(index)
    else:
        clipped = intersect([[cursor, nxt]], steady)
        row = rows[sample]
        key = ((row.get('mapped') or {}).get('source') or row['frame']['functionName'],
               (row.get('mapped') or {}).get('line'))
        weights[key][0] += length(clipped)
        weights[key][1] += length(intersect(clipped, waits))
    high = max(high, nxt)
    cursor = nxt
assert len(anomalies) == len(prior['timestampAnomalies'])
grouped = [dict(source=k[0], line=k[1], sampledMs=v[0], cacheSelfMs=v[1])
           for k, v in sorted(weights.items(), key=lambda item: -item[1][1])]
assert abs(sum(r['cacheSelfMs'] for r in grouped if r['source']=='(program)')-length(program))<.001
assert intersect([[0, 5], [7, 12]], [[3, 9]]) == [[3, 5], [7, 9]]
assert intersect([[0, 3], [9, 12]], [[3, 9]]) == []
setup = [e for e in namespace['es'] if e['name']=='Receive mojo message'
         and e.get('args', {}).get('chrome_mojo_event_info', {}).get('mojo_interface_tag')=='blink.mojom.DevToolsSession'
         and e['dur'] > 100000]
assert len(setup)==1 and setup[0]['ts'] >= prior['clockBrackets']['start'][0]
assert setup[0]['ts']+setup[0]['dur'] <= start
files = [source, pathlib.Path(__file__).resolve(), folder/'cache-task-cpu-analysis.json',
         folder/'gpu-service-trace.json', folder/'cache-task.cpuprofile', folder/'fence-callback-analysis.json']
result = dict(identity='n08-cache-steady-native/1', qualification='NOT_RUN',
    status='PROFILER_STARTUP_SEPARATED_NOT_ORDINARY_PERFORMANCE',
    clockBrackets=prior['clockBrackets'], steadyWindowUs=[start,end], windowMs=(end-start)/1000,
    excludedSetupTask=dict(ts=setup[0]['ts'], wallMs=setup[0]['dur']/1000, threadCpuMs=setup[0].get('tdur',0)/1000),
    originalSampledCacheWaitMs=prior['sampledCacheWaitMs'],
    sampledCacheWaitMs=sum(r['cacheSelfMs'] for r in grouped),
    sampledMs=sum(r['sampledMs'] for r in grouped),
    retainedTimestampAnomalyIndices=anomalies, groupedSelf=grouped,
    cacheWait=partition(waits), programSamples=partition(program),
    explicitDeserializationEvents=sum(namespace['category'](e)[1]=='explicit-deserialization' for e in namespace['es']),
    checks=['source hashes verified by original analysis', 'sample exclusions preserved',
            'clipped program sample checksum', 'disjoint clipping', 'boundary-only overlap empty',
            'largest DevTools task completely inside startup bracket'],
    limitations=['Startup clipping removes a measured setup interval, not all profiler or trace overhead.',
      'Exclusive categories are trace scope attribution, not exact native instruction cost. Mojo dispatch residual is not deserialization.',
      'GC, browser, and JS sampling remain instrumented estimates; do not compare them directly to ordinary input qualification.',
      'Absence of explicit deserialize events does not prove zero decode cost.'],
    hashes={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in files})
out=folder/'cache-steady-native-analysis.json'
with out.open('x',encoding='utf8') as f: json.dump(result,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),windowMs=result['windowMs'],cacheMs=result['sampledCacheWaitMs'],
                     program=result['programSamples']['exclusiveMs'],hot=grouped[:16])))
