"""Independently verify current allocation profiles and their limited workload scope."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-current-product-allocation-sampling'
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=BASE))
bindings = {}
cases = []


def bind(path, expected=None):
    path = ROOT / path
    with path.open('rb') as stream:
        actual = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or actual == expected, str(path)
    bindings[str(path)] = actual
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))


gate = read(sys.argv[1])
root = Path(gate['cases'][0]['details']['output'])
analysis = read(root / 'current-allocation-analysis.json')


def closure():
    assert gate['status'] == 'PASS' and len(gate['cases']) == 1
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    for key in ['hashes', 'artifactHashes']:
        for source, expected in gate[key].items():
            bind(source, expected)
    assert analysis['status'] == 'ANALYZED' and analysis['qualification'] == 'NOT_RUN'
    for source, expected in analysis['hashes'].items():
        bind(source, expected)
    spec = read(gate['cases'][0]['details']['specialization'])
    original = bind(spec['original'], spec['originalSha256']).read_bytes().decode('utf-8')
    candidate = bind(spec['candidate'], spec['candidateSha256']).read_bytes().decode('utf-8')
    transformed = original
    assert len(spec['edits']) == 7
    for edit in spec['edits']:
        assert transformed.count(edit['before']) == 1
        transformed = transformed.replace(edit['before'], edit['after'])
    assert transformed == candidate and spec['productChange'] is False
    assert candidate.count('workspace.onRuntimeState(s=>{window.lifecycleRuntime=') == 1
    assert 'HeapProfiler.takeHeapSnapshot' not in candidate
    start = read(root / 'allocation-start.json')
    assert start['sampling'] == {'samplingInterval': 65536, 'stackDepth': 32,
                                 'includeObjectsCollectedByMajorGC': True,
                                 'includeObjectsCollectedByMinorGC': True}
    assert start['rendererReply'] == start['mainReply'] == {}
    return {'sampling': start['sampling'], 'exactCurrentSourceAndMaps': True,
            'probeTransformation': 'BYTE_EXACT', 'qualification': 'NOT_RUN'}


def workload():
    raw = read(root / 'workbench-result.json')
    assert raw['status'] == 'PASS' and raw['cycles'] == 6 and raw['errors'] == []
    cycles = read(root / 'cycles.json')
    assert len(cycles) == 6
    for i, c in enumerate(cycles):
        assert c['cycle'] == i and c['completedFrames'] == len(c['frames']) == 120
        assert len({f['captureSha256'] for f in c['frames']}) == 120
        assert c['committedTicks'] == c['lastTick'] - c['firstTick'] >= 120
        assert all(f['dpi'] == [1, 1.5, 2][(i + (f['frame'] >= 60)) % 3] for f in c['frames'])
        assert c['audioReady']['liveCursors'] == 32 and c['audioReady']['decodes'] == 4 * (i + 1)
        assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == 32 * (i + 1)
        assert c['audioClosed']['contexts'] == [] and c['audioClosed']['liveCursors'] == 0
        assert not any(p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe'] for p in c['afterCloseTree']['processes'])
    identities = {(c['afterCloseTree']['rootPid'], c['afterCloseTree']['rootBirth']) for c in cycles}
    assert len(identities) == 1
    observations = read(root / 'process-observations.json')
    assert len(observations) == 13
    for o in observations:
        last = o['attempts'][-1]
        tree = json.loads(last['stdout'])
        assert last['exit'] == 0 and last['error'] is None and not last['killed']
        assert tree['status'] == 'MEASURED' and (tree['rootPid'], tree['rootBirth']) in identities
    control_gate = read(read(gate['cases'][0]['details']['specialization'])['source'])
    assert control_gate['cases'][0]['status'] == 'PASS'
    for p,h in (control_gate['hashes'] | control_gate['artifactHashes']).items():bind(p,h)
    control = Path(control_gate['cases'][0]['details']['receipt']).parent
    for dpi in [1, 1.5, 2]:
        decoded = []
        for folder in [root, control]:
            for mode in ['electron', 'cdp']:
                with Image.open(bind(folder / f'capture-pair-{dpi}-{mode}.png')) as image:
                    image = image.convert('RGBA')
                    assert image.size == (int(200 * dpi), int(24 * dpi))
                    decoded.append(image.tobytes())
        assert all(value == decoded[0] for value in decoded)
    return {'cycles': 6, 'distinctFrames': 720, 'ticks': sum(c['committedTicks'] for c in cycles),
            'audioPairs': 192, 'processBoundaries': 13, 'exactStaticDpr': [1, 1.5, 2],
            'scope': 'Profiled diagnostic; original long RSS failures remain unchanged.'}


def profiles():
    assert len(analysis['summaries']) == 7
    start = read(root / 'allocation-start.json')
    prior = 0
    result = []
    for i, summary in enumerate(analysis['summaries']):
        role = 'renderer' if i < 6 else 'main'
        if role == 'main':
            prior = 0
        capture = read(root / (f'renderer-allocations-{i}.json' if i < 6 else 'main-allocations.json'))
        assert capture['completed'] >= capture['started'] >= start['samplingStarted']
        assert summary['role'] == role and summary['cycle'] == (i if i < 6 else 5)
        profile = capture['reply']['profile']
        nodes = {}
        def visit(node):
            assert node['id'] not in nodes and node['selfSize'] >= 0
            nodes[node['id']] = node
            for child in node['children']:
                visit(child)
        visit(profile['head'])
        samples = profile['samples']
        ordinals = {s['ordinal'] for s in samples}
        assert len(ordinals) == len(samples) > 0
        assert all(s['nodeId'] in nodes and s['size'] > 0 for s in samples)
        assert summary['treeNodes'] == len(nodes) and summary['samples'] == len(samples)
        assert summary['estimatedSelfBytes'] == sum(n['selfSize'] for n in nodes.values())
        assert summary['estimatedSampleBytes'] == sum(s['size'] for s in samples)
        assert summary['newEstimatedSampleBytes'] == sum(s['size'] for s in samples if s['ordinal'] > prior)
        assert sum(s['estimatedBytes'] for s in summary['bySource']) == summary['estimatedSelfBytes']
        for top in summary['topCallsites']:
            assert top['estimatedSelfBytes'] == nodes[top['id']]['selfSize']
        prior = max(ordinals)
        result.append({'role': role, 'cycle': summary['cycle'], 'estimatedSelfBytes': summary['estimatedSelfBytes'],
                       'sampleWeights': summary['estimatedSampleBytes'], 'samples': len(samples)})
    return {'profiles': result, 'scope': 'Separate cumulative allocation estimates including collected objects; not retained memory, leaks or additive RSS.'}


for name, action in [('current-source-map-and-probe-closure', closure),
                     ('six-original-workload-cycles-and-static-pixels', workload),
                     ('independent-main-and-renderer-profile-folds', profiles)]:
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': action()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': str(error), 'traceback': traceback.format_exc()})
bind(Path(__file__).resolve())
result = {'identity': 'r16-current-product-allocation-evidence/1',
          'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'bindings': bindings, 'qualification': 'NOT_RUN'}
path = OUT / 'result.json'
path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k: result[k] for k in ['status', 'cases']}, ensure_ascii=False))
print(path)
sys.exit(0 if result['status'] == 'PASS' else 1)
