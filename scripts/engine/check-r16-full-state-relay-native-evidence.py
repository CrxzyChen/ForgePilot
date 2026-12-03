"""Reconstruct all thirty allocator dumps; diagnostic evidence, not qualification."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT / 'artifacts/engine-functional/r16-full-state-relay-native-memory'))
bindings = {}
cases = []


def bind(path, expected=None):
    p = ROOT / path
    with p.open('rb') as stream:
        actual = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or actual == expected, str(p)
    bindings[str(p)] = actual
    return p


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


gate = read(sys.argv[1])
folder = Path(gate['cases'][0]['details']['output'])
analysis = read(folder / 'native-memory-analysis.json')
dumps = read(folder / 'memory-dumps.json')


def closure():
    assert gate['status'] == 'PASS' and len(gate['cases']) == 1
    assert gate['changedInputs'] == gate['skips'] == gate['failures'] == []
    for p, h in (gate['hashes'] | gate['artifactHashes']).items():
        bind(p, h)
    for p, h in analysis['hashes'].items():
        bind(p, h)
    spec = read(folder / 'specialization.json')
    original = bind(spec['original'], spec['originalSha256']).read_bytes().decode('utf8')
    candidate = bind(spec['candidate'], spec['candidateSha256']).read_bytes().decode('utf8')
    for edit in spec['edits']:
        assert original.count(edit['before']) == 1
        original = original.replace(edit['before'], edit['after'], 1)
    assert original == candidate and spec['productChange'] is False
    assert candidate.count('workspace.onRuntimeState(s=>{window.lifecycleRuntime=') == 1
    assert "deterministic:false,levelOfDetail:'detailed'" in candidate
    assert not any(s in candidate for s in ['HeapProfiler.collectGarbage', 'HeapProfiler.takeHeapSnapshot', 'window.gc(', 'EmptyWorkingSet'])
    source = read(spec['source'])
    assert source['status'] == 'FAIL' and source['cases'][0]['status'] == 'PASS'
    for p, h in (source['hashes'] | source['artifactHashes']).items():
        bind(p, h)
    result = read(folder / 'trace-result.json')
    assert result['forcedGc'] is False and result['status'] == 'COLLECTED'
    assert result['memoryDumps'] == dumps and len(dumps) == 30
    assert result['bytes'] == (folder / 'native-memory-trace.json').stat().st_size < 128 * 1024**2
    assert read(folder / 'process.json')['exit'] == 0
    return {'receipt': sys.argv[1], 'source': spec['source'], 'traceBytes': result['bytes'], 'exactProbeReconstruction': True, 'originalFailedQualificationPreserved': True}


def workload():
    raw = read(folder / 'workbench-result.json')
    rows = read(folder / 'cycles.json')
    assert raw['status'] == 'PASS' and raw['errors'] == [] and raw['cycles'] == len(rows) == 30
    identities = set()
    for i, row in enumerate(rows):
        assert row['cycle'] == i and row['completedFrames'] == len(row['frames']) == 120
        assert len({f['captureSha256'] for f in row['frames']}) == 120
        assert row['committedTicks'] == row['lastTick'] - row['firstTick'] >= 120
        assert all(f['dpi'] == [1, 1.5, 2][(i + (f['frame'] >= 60)) % 3] for f in row['frames'])
        assert row['audioReady']['liveCursors'] == 32
        assert row['audioClosed']['starts'] == row['audioClosed']['stops'] == (i + 1) * 32
        assert row['audioClosed']['contexts'] == [] and row['audioClosed']['liveCursors'] == 0
        for tree in [row['afterCloseTree'], dumps[i]['tree']]:
            identities.add((tree['rootPid'], tree['rootBirth']))
            assert tree['status'] == 'MEASURED' and tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
            assert not tree['uncertainAncestry'] and not tree['rejectedAncestry']
            assert all(p['snapshotBirth'] == p['birthFileTime100ns'] for p in tree['processes'])
            assert not any(p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe'] for p in tree['processes'])
        assert dumps[i]['geometry']['dpi'] == [1.5, 2, 1][i % 3]
        assert dumps[i]['geometry']['audio'] == row['audioClosed']
    assert len(identities) == 1
    return {'cycles': 30, 'distinctFrames': 3600, 'ticks': sum(r['committedTicks'] for r in rows), 'audioPairs': 960, 'parent': list(identities)[0]}


def allocators():
    trace = read(folder / 'native-memory-trace.json')
    groups = {}
    for event in trace['traceEvents']:
        if 'allocators' in event.get('args', {}).get('dumps', {}):
            groups.setdefault((event['ts'], event['id']), []).append(event)
    assert len(groups) == len(analysis['samples']) == len(dumps) == 30
    ordered = sorted(groups)
    offsets = [int(d['tree']['beforeUnixNs']) / 1000 - key[0] for d, key in zip(dumps, ordered)]
    assert max(offsets) - min(offsets) < 100000
    rows = []
    identities = {}
    for i, (dump, sample, key) in enumerate(zip(dumps, analysis['samples'], ordered)):
        assert sample['label'] == dump['label'] == f'closed-{i}' and dump['result']['success']
        assert (sample['traceTimestamp'], sample['exportedId']) == key
        assert sample['requestedGuid'] == dump['result']['dumpGuid']
        assert dump['stageDom']['nodes'] == 1421 and dump['stageDom']['documents'] == 3
        pids = {p['pid']: p for p in dump['tree']['processes']}
        metrics = {m['pid']: m for m in dump['metrics']}
        rebuilt = {}
        for event in groups[key]:
            pid = event['pid']
            if pid not in pids:
                continue
            target = rebuilt.setdefault(pid, {})
            for name, value in event['args']['dumps']['allocators'].items():
                attrs = {k: int(v['value'], 16) for k, v in value.get('attrs', {}).items() if v.get('units') == 'bytes' and v.get('type') == 'scalar'}
                if attrs:
                    assert name not in target
                    target[name] = attrs
        assert set(rebuilt) == {r['pid'] for r in sample['rows']}
        for row in sample['rows']:
            pid = row['pid']
            assert row['allocators'] == rebuilt[pid]
            assert row['rssBytes'] == pids[pid]['rssBytes'] and row['privateBytes'] == pids[pid]['privateBytes']
            assert row['type'] == metrics[pid]['type']
            identity = (pids[pid]['birthFileTime100ns'], metrics[pid]['creationTime'], row['type'])
            assert identities.setdefault(pid, identity) == identity
        renderer = next(r for r in sample['rows'] if r['type'] == 'Tab')
        gpu = next(r for r in sample['rows'] if r['type'] == 'GPU')
        tracing = next(m for m in dump['metrics'] if m.get('serviceName') == 'tracing.mojom.TracingService')
        ra, ga = renderer['allocators'], gpu['allocators']
        rows.append({'cycle': i + 1, 'dpi': dump['geometry']['dpi'], 'dom': dump['stageDom'], 'heap': dump['stageHeap'],
                     'rendererRssBytes': renderer['rssBytes'], 'gpuRssBytes': gpu['rssBytes'], 'tracingRssBytes': pids[tracing['pid']]['rssBytes'],
                     'newSpace': ra['v8/main/heap/new_space'], 'oldSpace': ra['v8/main/heap/old_space'],
                     'blink': ra['blink_gc/main/heap'], 'gpuMalloc': ga['malloc'], 'gpuSharedImages': ga['gpu/shared_images'],
                     'gpuSharedImageMailboxes': sum(n.startswith('gpu/shared_images/client_') and n.count('/') == 3 for n in ga),
                     'gpuTransferCache': ga['gpu/transfer_cache']})
    comparisons = []
    for dpi in [1, 1.5, 2]:
        same = [r for r in rows if r['dpi'] == dpi]
        assert len(same) == 10
        comparisons.append({'dpi': dpi, 'first': same[0], 'last': same[-1],
                            'heapUsedRange': [min(r['heap']['usedSize'] for r in same), max(r['heap']['usedSize'] for r in same)]})
    return {'analysis': str(folder / 'native-memory-analysis.json'), 'samples': rows, 'sameDpi': comparisons,
            'associationOffsetSpreadUs': max(offsets) - min(offsets),
            'limits': 'Tracing changes memory and scheduling. Hierarchical/shared aliases overlap; do not sum them into RSS. Sampled used bytes do not prove post-GC reachability or absence of leaks. Not qualification.'}


for name, function in [('source-build-and-exact-specialization', closure), ('original-thirty-cycle-workload', workload), ('raw-trace-reconstruction-and-equal-dpi', allocators)]:
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': function()})
    except Exception:
        cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})
bind(__file__)
report = {'identity': 'r16-full-state-relay-native-evidence/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'hashes': bindings, 'qualification': 'NOT_RUN'}
(OUT / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(report['status'], OUT / 'result.json')
for c in cases:
    if c['status'] == 'FAIL':
        print(c['error'])
sys.exit(0 if report['status'] == 'PASS' else 1)
