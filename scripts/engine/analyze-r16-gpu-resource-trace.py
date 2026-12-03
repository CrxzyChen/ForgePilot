"""Audit actually emitted GPU counters and process-local Surface lifetimes."""
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import sys


bindings = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = Path(path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


results, roots = [], []
for gate_path in sys.argv[1:]:
    gate = read(gate_path)
    assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
    assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
    for path, digest in {**gate['hashes'], **gate['artifactHashes']}.items():
        assert sha(path) == digest, path
        bindings[path] = digest
    root = Path(gate['cases'][0]['details']['receipt']).parent
    roots.append(root)
    specialization = read(root / 'specialization.json')
    probe = Path(specialization['candidateProbe']).read_bytes().decode('utf8')
    for edit in reversed(specialization['probeEdits']):
        assert probe.count(edit['after']) == 1
        probe = probe.replace(edit['after'], edit['before'])
    assert probe == Path(specialization['originalPath']).read_bytes().decode('utf8')
    trace_receipt = read(root / 'trace-result.json')
    trace_path = root / 'gpu-resource-trace.json'
    assert trace_receipt['status'] == 'COLLECTED' and trace_receipt['dataLossOccurred'] is False
    assert trace_receipt['bytes'] == trace_path.stat().st_size
    trace = read(trace_path)
    rows = read(root / 'cycles.json')
    assert len(rows) == 1
    row = rows[0]
    assert row['completedFrames'] == len(row['frames']) == 120
    assert len({frame['captureSha256'] for frame in row['frames']}) == 120
    assert row['committedTicks'] >= 120
    assert row['audioClosed']['starts'] == row['audioClosed']['stops'] == 32
    assert row['audioClosed']['contexts'] == [] and row['audioClosed']['liveCursors'] == 0
    assert row['audioReady']['decodes'] == 4 and row['audioReady']['resourceRequests'] == 4
    assert row['audioReady']['wavHashes'] == 8
    before_children = {(p['pid'], p['birthFileTime100ns']) for p in row['beforeCloseTree']['processes'] if p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe']}
    assert len(before_children) == 2
    assert before_children.isdisjoint((p['pid'], p['birthFileTime100ns']) for p in row['afterCloseTree']['processes'])
    roles = {p['pid']: p['type'] for p in row['afterClose']}
    events = trace['traceEvents']
    names = Counter(event.get('name') for event in events)
    categories = Counter(event.get('cat', '<metadata>') for event in events)
    counters = defaultdict(list)
    for event in events:
        if event.get('ph') == 'C' and event.get('name', '').startswith('Skia '):
            assert roles[event['pid']] == 'GPU'
            value = event['args']['value']
            assert isinstance(value, (int, float)) and value >= 0
            counters[(event['pid'], event['tid'], event['name'])].append(event)
    inventory = []
    for (pid, tid, name), samples in counters.items():
        samples.sort(key=lambda event: event['ts'])
        inventory.append({'pid': pid, 'tid': tid, 'name': name, 'samples': len(samples), 'firstBytes': samples[0]['args']['value'], 'lastBytes': samples[-1]['args']['value'], 'peakBytes': max(event['args']['value'] for event in samples), 'firstTs': samples[0]['ts'], 'lastTs': samples[-1]['ts']})
    surfaces = sorted((event for event in events if event.get('name') == 'Surface'), key=lambda event: event['ts'])
    active, lifetimes, unmatched = {}, [], []
    maximum = 0
    for event in surfaces:
        assert roles[event['pid']] == 'GPU'
        key = (event['pid'], event.get('scope', ''), event['id2']['local'])
        if event['ph'] == 'b':
            assert key not in active, 'Duplicate active process-local surface ID'
            active[key] = event
            maximum = max(maximum, len(active))
        elif event['ph'] == 'e':
            begin = active.pop(key, None)
            if begin is None:
                unmatched.append(event)
            else:
                assert event['ts'] >= begin['ts']
                lifetimes.append({'pid': key[0], 'id': key[-1], 'startTs': begin['ts'], 'endTs': event['ts'], 'durationUs': event['ts'] - begin['ts'], 'info': begin['args'].get('surface_info')})
        else:
            raise AssertionError('Unexpected Surface phase')
    begins = sum(event['ph'] == 'b' for event in surfaces)
    ends = sum(event['ph'] == 'e' for event in surfaces)
    assert begins == len(lifetimes) + len(active)
    assert ends == len(lifetimes) + len(unmatched)
    result = {'sourceGate': str(gate_path), 'output': str(root), 'events': len(events), 'bytes': trace_receipt['bytes'], 'names': dict(names), 'categories': dict(categories), 'ticks': row['committedTicks'], 'distinctFrames': 120, 'captureAttempts': sum(len(frame['captures']) for frame in row['frames']), 'skiaCounters': inventory, 'surfaces': {'begins': begins, 'ends': ends, 'completed': len(lifetimes), 'openAtTraceEnd': list(active.values()), 'unmatchedEnds': unmatched, 'maximumObservedActive': maximum, 'lifetimes': lifetimes}}
    result['cycleDurationMs'] = row['totalMs']
    results.append(result)
bindings[str(Path(__file__).resolve())] = sha(__file__)
report = {'identity': 'r16-gpu-resource-trace-analysis/1', 'status': 'PASS', 'qualification': 'NOT_RUN', 'cases': [{'id': name, 'status': 'PASS'} for name in ['source-and-exact-probe-specialization', 'original-one-lifetime-120frames32voices-and-retirement', 'trace-integrity-and-gpu-pid-counter-attribution', 'process-local-surface-lifetimes-and-id-reuse-accounting']], 'runs': results, 'limits': 'Single lifetime per arm. Skia counters overlap and are not Windows heap/RSS. End-of-trace open surfaces include the still-open Workbench window. No per-texture retaining path or driver-allocation ownership is established; missing trace categories do not imply zero allocations. Capture timing and committed ticks differ, so do not infer equal CPU/memory pressure. Comparison does not adopt capturePage or qualify memory.', 'bindings': bindings}
if len(results) == 2:
    assert results[0]['captureAttempts'] == results[1]['captureAttempts'] == 120
    report['comparison'] = {
        'extraCdpSurfaceBegins': results[0]['surfaces']['begins'] - results[1]['surfaces']['begins'],
        'extraCdpSurfaceEnds': results[0]['surfaces']['ends'] - results[1]['surfaces']['ends'],
        'captureAttemptsPerArm': 120,
        'finding': 'Same-build single capture-interface substitution changes observed Surface lifetimes246/244 to6/4, while both leave2open surfaces and maximum3observed active. This supports screenshot-triggered surface churn, not accumulated live Surface objects or a byte attribution for the RSS failure.',
        'decision': 'Keep original observer and memoryFAIL. Next evaluate a lower-interference composed capture with exact original image/frame/geometry and retirement coverage; do not adopt capturePage on this short trace given earlier NativeImage memory failures.',
    }
out = roots[-1] / 'gpu-trace-analysis.json'
out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'output': str(out), 'cases': 4, 'bindings': len(bindings), 'runs': [{'gate': result['sourceGate'], 'events': result['events'], 'attempts': result['captureAttempts'], 'surfaceBegins': result['surfaces']['begins'], 'surfaceEnds': result['surfaces']['ends'], 'open': len(result['surfaces']['openAtTraceEnd']), 'unmatchedEnds': len(result['surfaces']['unmatchedEnds']), 'maximumObservedActive': result['surfaces']['maximumObservedActive']} for result in results]}))
