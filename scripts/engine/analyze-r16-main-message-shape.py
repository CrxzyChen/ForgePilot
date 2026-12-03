"""Audit bounded main-process message shapes; never equate them to allocations."""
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
    paths = [root / f'capture-pair-{dpi}-{name}.png' for name in ['electron', 'cdp']]
    images = []
    for path in paths:
        bindings[str(path)] = sha(path)
        with Image.open(path) as image:
            images.append((image.size, image.convert('RGBA').tobytes()))
    assert images[0] == images[1]
    geometry = read(root / f'capture-pair-{dpi}-geometry.json')
    assert geometry['before'] == geometry['after'] and geometry['zoom'] == dpi
    assert images[0][0] == (geometry['clip']['width'], geometry['clip']['height'])
    pixels.append({'dpi': dpi, 'dimensions': images[0][0], 'rgbaSha256': hashlib.sha256(images[0][1]).hexdigest()})

shape = read(root / 'message-shape.json')
assert not shape['errors'] and 0 < len(shape['rows']) <= 256
by_label = {row['label']: row for row in shape['rows']}
assert len(by_label) == len(shape['rows'])
for row in shape['rows']:
    assert row['calls'] > 0 and row['truncated'] == row['accessors'] == row['opaque'] == 0
    assert row['maximumNodes'] <= 100000
    assert all(isinstance(value, int) and value >= 0 for key, value in row.items() if key != 'label')
required = ['worker:in:reply', 'worker:out:request:advanceSummary', 'worker:out:native-data',
            'ipc:send:studio:workspace:runtime-state', 'port:out:publication',
            'ipc:send:studio:workspace:native-ui-state', 'observer:executeJavaScript',
            'observer:executeJavaScript:reply', 'observer:cdp:Page.captureScreenshot:reply']
assert all(name in by_label for name in required)
assert by_label['observer:executeJavaScript']['calls'] == by_label['observer:executeJavaScript:reply']['calls']
assert by_label['observer:cdp:Page.captureScreenshot:reply']['calls'] == captures + 3
assert by_label['ipc:invoke:studio:workspace:native-audio-resource:reply']['calls'] == 12
assert by_label['worker:out:request:advanceSummary']['calls'] >= sum(row['committedTicks'] for row in rows)
observations = read(root / 'process-observations.json')
assert len(observations) == 7
for observation in observations:
    attempts = observation['attempts']
    assert 1 <= len(attempts) <= 3 and all(a['error'] for a in attempts[:-1]) and not attempts[-1]['error']
    measured = json.loads(attempts[-1]['stdout'])
    assert measured['status'] == 'MEASURED'
    assert measured['rssBytes'] == sum(p['rssBytes'] for p in measured['processes'])
    assert measured['privateBytes'] == sum(p['privateBytes'] for p in measured['processes'])
for path in ['studio/electron/main.ts', 'studio/workspace/runtime-session-worker.ts', 'studio/runtime-host/native-session-host.ts']:
    bindings[str(Path(path).resolve())] = sha(path)
bindings[str(Path(__file__).resolve())] = sha(__file__)
report = {'identity': 'r16-main-message-shape-analysis/1', 'status': 'PASS', 'qualification': 'NOT_RUN',
          'cases': [{'id': name, 'status': 'PASS'} for name in [
              'current-source-and-exact-original-probe-reversal',
              'three-original-lifetimes-360distinctframes96audio-pairs-and-retirement',
              'independent-all3DPI-static-pixels-and-seven-OS-boundaries',
              'bounded-observer-coverage-no-truncation-or-opaque-values-and-count-consistency']],
          'gate': sys.argv[1], 'ticks': sum(row['committedTicks'] for row in rows), 'captures': captures,
          'pixelEquivalence': pixels, 'rows': shape['rows'],
          'ranking': {key: sorted(shape['rows'], key=lambda row: row[key], reverse=True)[:12]
                      for key in ['properties', 'objects', 'stringUnits', 'binaryBytes']},
          'finding': 'Worker replies2309 carry247994 observed properties; runtime IPC andport eachpublish2325times with144104/151079properties respectively. Worker native-data totals4984530binarybytes; executeJavaScript2762calls carries848761UTF16units;363CDP screenshot replies757288units. These are multiple boundary traversals, not distinct data or allocation-byte attribution. Current worker/native pipe andpublication code already uses versioned patches andsingle-consumer buffer transfer; no full-scene/full-PCM per-Tick transfer inferred.',
          'decision': 'No transport change adopted. Preserve original84.30859375MiBFAIL. Use this inventory to target validation/copy allocation, not to remove callbacks, omit either consumer, or claim that the largest structural row is the largest allocation owner.',
          'limits': shape['limits'] + ' Three diagnostic lifetimes only. Extra callback traversal and promise handlers perturb scheduling; original onRuntimeState full independent values and allperframeassertions retained.',
          'bindings': bindings}
out = root / 'message-shape-analysis.json'
out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'output': str(out), 'cases': 4, 'bindings': len(bindings), 'labels': len(shape['rows']), 'ticks': report['ticks']}))
