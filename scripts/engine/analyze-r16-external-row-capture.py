"""Audit external desktop RGB, observer ownership and emitted Surface lifetimes."""
from collections import Counter
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import sys

from PIL import Image

bindings = {}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(path):
    path = Path(path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


gate = read(sys.argv[1])
assert gate['status'] == 'PASS' and not gate['changedInputs'] and not gate['skips']
assert len(gate['cases']) == 1 and gate['cases'][0]['status'] == 'PASS'
for path, digest in {**gate['hashes'], **gate['artifactHashes']}.items():
    assert sha(path) == digest, path
    bindings[path] = digest
root = Path(gate['cases'][0]['details']['receipt']).parent
specialization = read(root / 'specialization.json')
assert specialization['count'] == 3 and not specialization['productChanged']
probe = Path(specialization['candidateProbe']).read_bytes().decode('utf8')
for edit in reversed(specialization['probeEdits']):
    assert probe.count(edit['after']) == 1
    probe = probe.replace(edit['after'], edit['before'])
assert probe == Path(specialization['originalPath']).read_bytes().decode('utf8')
raw = read(root / 'workbench-result.json')
assert raw['status'] == 'PASS' and not raw['errors']
assert not [e for e in raw['consoleErrors'] if e['level'] >= 3]
rows = read(root / 'cycles.json')
assert len(rows) == 3
captures = 0
roles = {}
for index, row in enumerate(rows):
    assert row['cycle'] == index and row['completedFrames'] == len(row['frames']) == 120
    assert len({frame['captureSha256'] for frame in row['frames']}) == 120
    assert row['committedTicks'] >= 120
    assert row['audioClosed']['starts'] == row['audioClosed']['stops'] == (index + 1) * 32
    assert row['audioClosed']['contexts'] == [] and row['audioClosed']['liveCursors'] == 0
    assert row['audioReady']['decodes'] == 4
    assert row['audioReady']['resourceRequests'] == (index + 1) * 4
    assert row['audioReady']['wavHashes'] == (index + 1) * 8
    children = {(p['pid'], p['birthFileTime100ns']) for p in row['beforeCloseTree']['processes']
                if p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe']}
    assert len(children) == 2
    assert children.isdisjoint((p['pid'], p['birthFileTime100ns']) for p in row['afterCloseTree']['processes'])
    roles.update({p['pid']: p['type'] for p in row['afterClose']})
    for frame in row['frames']:
        assert frame['dpi'] in [1, 1.5, 2]
        assert frame['physical'][0] == round(200 * frame['dpi'])
        captures += len(frame['captures'])
pixels = []
for dpi in [1, 1.5, 2]:
    paths = [root / f'capture-pair-{dpi}-{name}.png' for name in ['electron', 'cdp', 'external']]
    images = []
    for path in paths:
        bindings[str(path)] = sha(path)
        with Image.open(path) as image:
            images.append((image.size, image.convert('RGBA').tobytes()))
    assert images[0] == images[1] == images[2]
    geometry = read(root / f'capture-pair-{dpi}-geometry.json')
    assert geometry['before'] == geometry['after'] and geometry['zoom'] == dpi
    assert images[0][0] == (geometry['clip']['width'], geometry['clip']['height'])
    pixels.append({'dpi': dpi, 'dimensions': images[0][0], 'rgbaSha256': hashlib.sha256(images[0][1]).hexdigest()})
metadata = read(root / 'external-captures.json')
ready = read(root / 'observer-ready.json')
closed = read(root / 'observer-closed.json')
assert closed['exit'] == 0 and not closed['stderr']
assert closed['identity'] == ready['identity'] and closed['observerPid'] == ready['observerPid']
assert len(metadata) == closed['captures']
assert [r['id'] for r in metadata] == list(range(1,len(metadata)+1))
position = 0
static_counts = []
for row in rows:
    for frame in row['frames']:
        for attempt in frame['captures']:
            entry = metadata[position]; position += 1
            assert entry['pngSha256'] == attempt['sha256']
            assert [entry['rect']['width'],entry['rect']['height']] == frame['physical']
        assert frame['captureSha256'] == frame['captures'][-1]['sha256']
    dpi = row['liveTransitionDpi']
    attempts = read(root / f'capture-pair-{dpi}-external-attempts.json')
    assert 1 <= len(attempts) <= 20
    assert [r['attempt'] for r in attempts] == list(range(len(attempts)))
    assert attempts[-1]['actualRgb'] == attempts[-1]['expectedRgb']
    for attempt in attempts:
        assert attempt['observerId'] == metadata[position]['id']; position += 1
    assert sha(root / f'capture-pair-{dpi}-external.png') == metadata[position-1]['pngSha256']
    static_counts.append({'dpi':dpi,'attempts':len(attempts)})
assert position == len(metadata)
for entry in metadata:
    width, height = entry['client']; clip = entry['rect']
    assert [width,height] in [[2000,1600],[3000,2400],[4000,3200]]
    assert 0 <= clip['x'] < clip['x']+clip['width'] <= width
    assert 0 <= clip['y'] < clip['y']+clip['height'] <= height
    assert 0 < clip['width'] <= 400 and 0 < clip['height'] <= 48
    assert entry['visibilityChecks'] > 0 and int(entry['completedNs']) >= int(entry['startedNs'])
initial = read(root / 'initial-process-tree.json')
observer_ids = set()
for boundary in [initial,*[r[k] for r in rows for k in ['beforeCloseTree','afterCloseTree']]]:
    matches = [p for p in boundary['processes'] if p['pid'] == ready['observerPid']]
    assert len(matches) == 1 and matches[0]['name'].lower() == 'python.exe'
    observer_ids.add((matches[0]['pid'],matches[0]['birthFileTime100ns']))
    assert str(boundary['rootBirth']) == ready['identity']['birth']
assert len(observer_ids) == 1
trace_receipt = read(root / 'trace-result.json')
trace_path = root / 'gpu-resource-trace.json'
assert trace_receipt['status'] == 'COLLECTED' and trace_receipt['dataLossOccurred'] is False
assert trace_receipt['bytes'] == trace_path.stat().st_size
trace = read(trace_path)
events = trace['traceEvents']
surfaces = sorted((e for e in events if e.get('name') == 'Surface'), key=lambda e: e['ts'])
active, completed, unmatched, maximum = {}, [], [], 0
for event in surfaces:
    assert roles[event['pid']] == 'GPU'
    key = (event['pid'], event.get('scope', ''), event['id2']['local'])
    if event['ph'] == 'b':
        assert key not in active
        active[key] = event
        maximum = max(maximum, len(active))
    elif event['ph'] == 'e':
        begin = active.pop(key, None)
        if begin is None:
            unmatched.append(event)
        else:
            assert event['ts'] >= begin['ts']
            completed.append({'pid': event['pid'], 'id': key[-1], 'durationUs': event['ts'] - begin['ts'], 'info': begin['args'].get('surface_info')})
    else:
        raise AssertionError(event['ph'])
begins = sum(e['ph'] == 'b' for e in surfaces)
ends = sum(e['ph'] == 'e' for e in surfaces)
assert begins == len(completed) + len(active) and ends == len(completed) + len(unmatched)


def boundary_summary(samples):
    def identities(row):
        mapping = {p['pid']: p['type'] for p in row['afterClose']}
        return {(p['pid'], p['birthFileTime100ns']): {**p, 'role': mapping.get(p['pid'], p['name'])}
                for p in row['afterCloseTree']['processes']}
    first = identities(samples[0])
    summary = []
    for row in samples:
        current = identities(row)
        growth = defaultdict(int)
        for identity in first.keys() | current.keys():
            previous, now = first.get(identity), current.get(identity)
            if previous and now:
                assert previous['role'] == now['role']
            growth[(now or previous)['role']] += (now['rssBytes'] if now else 0) - (previous['rssBytes'] if previous else 0)
        total = row['afterCloseTree']['rssBytes'] - samples[0]['afterCloseTree']['rssBytes']
        assert total == sum(growth.values())
        summary.append({'cycle': row['cycle'] + 1, 'durationMs': row['totalMs'],
                        'ticks': row['committedTicks'], 'growthMiB': total / 1048576,
                        'byRoleMiB': {role: value / 1048576 for role, value in growth.items()}})
    return summary


original_gate = read(specialization['sourcePath'])
assert original_gate['status'] == 'FAIL'
assert [c['status'] for c in original_gate['cases']] == ['PASS', 'FAIL']
original_rows = read(Path(original_gate['cases'][0]['details']['receipt']).parent / 'cycles.json')
assert len(original_rows) == 30
bindings[str(Path(__file__).resolve())] = sha(__file__)
report = {
    'identity': 'r16-external-capture-analysis/1', 'status': 'PASS', 'qualification': 'NOT_RUN',
    'cases': [{'id': name, 'status': 'PASS'} for name in [
        'current-source-observer-dependencies-and-exact-original-probe-reversal',
        'three-original-lifetimes-360distinct-frames96audio-pairs-and-retirement',
        'all-three-dpi-exact-independent-paused-composed-pixels-and-crop-bounds',
        'complete-trace-and-gpu-process-local-surface-lifetimes',
        'all-three-close-boundaries-and-original-failure-preserved']],
    'gate': sys.argv[1], 'ticks': sum(row['committedTicks'] for row in rows),
    'captureAttempts': captures, 'pixelEquivalence': pixels,
    'observer': closed, 'staticAttempts': static_counts, 'observerBirth': list(observer_ids),
    'events': len(events), 'categories': dict(Counter(e.get('cat', '<metadata>') for e in events)),
    'surfaces': {'begins': begins, 'ends': ends, 'completed': completed, 'openAtTraceEnd': list(active.values()),
                 'unmatchedEnds': unmatched, 'maximumObservedActive': maximum},
    'diagnosticBoundaries': boundary_summary(rows),
    'originalFirstThreeBoundaries': boundary_summary(original_rows[:3]),
    'decision': 'NOT_ADOPTED. External exact-pixel observations establish a separate capture path; close-boundary growth and Surface counts are reported above. Different timing/ticks,visible placement andtrace overhead prevent a causal productRSS comparison. This diagnostic alone does not authorize observer substitution or30cyclequalification.',
    'limits': 'Three lifetimes,not30cyclequalification. Desktop capture adds an owned Python process included in every RSS boundary and uses visible test-window placement. Static retry waits/tick counts and GPU tracing perturb timing. Original84.30859375MiB RSS failure remains; no forcedGC,budgetchange or claim of retained-owner causality.',
    'bindings': bindings,
}
out = root / 'external-capture-analysis.json'
out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'output': str(out), 'cases': len(report['cases']), 'bindings': len(bindings), 'ticks': report['ticks'],
                  'captureAttempts': captures, 'surfaceBegins': begins, 'surfaceEnds': ends,
                  'open': len(active), 'unmatched': len(unmatched), 'maxActive': maximum}))
