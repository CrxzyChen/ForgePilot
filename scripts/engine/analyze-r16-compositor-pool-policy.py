"""Audit compositor pool ownership and a diagnostic budget without qualifying RSS."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
from PIL import Image

def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()

inputs = {__file__: sha(__file__)}
def closure(path):
    gate = read(path); inputs[str(path)] = sha(path)
    assert not gate['changedInputs'] and not gate['skips']
    assert gate['cases'][0]['status'] == 'PASS'
    for p, h in (gate['hashes'] | gate['artifactHashes']).items():
        assert sha(p) == h, p
        inputs[p] = h
    return gate

baseline = closure(sys.argv[1]); candidate = closure(sys.argv[2]); control = closure(sys.argv[3])
roots = [Path(g['cases'][0]['details']['output']) for g in [baseline, candidate]]
control_root = Path(control['cases'][0]['details']['receipt']).parent
assert read(roots[1]/'requested-policy.json')['compositorBudgetMiB'] == '128'
assert read(roots[1]/'requested-policy.json')['jsFlags'] == '--max-semi-space-size=4'
cases = []; reports = []
def check(name, fn):
    try: cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as error: cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})

def ownership(root, expected_labels):
    dumps = read(root/'memory-dumps.json'); trace = read(root/'native-memory-trace.json')
    assert [d['label'] for d in dumps] == expected_labels
    events = [e for e in trace['traceEvents'] if 'allocators' in e.get('args', {}).get('dumps', {})]
    groups = sorted({(e['ts'], e['id']) for e in events}); assert len(groups) == len(dumps)
    offsets = [int(d['tree']['beforeUnixNs'])/1000-g[0] for d, g in zip(dumps, groups)]
    assert max(offsets)-min(offsets) < 100000
    rows = []
    for dump, (_, exported_id) in zip(dumps, groups):
        renderer = next(m['pid'] for m in dump['metrics'] if m['type'] == 'Tab')
        gpu = next(m['pid'] for m in dump['metrics'] if m['type'] == 'GPU')
        nodes = []; edges = {}
        for event in events:
            if event['id'] != exported_id: continue
            data = event['args']['dumps']
            for edge in data.get('allocators_graph', []):
                edges.setdefault(edge['source'], set()).add(edge['target'])
            for name, value in data['allocators'].items():
                attrs = value.get('attrs', {})
                nodes.append({'pid': event['pid'], 'name': name, 'guid': value['guid'],
                              'bytes': {k: int(v['value'], 16) for k, v in attrs.items() if v.get('type') == 'scalar' and v.get('units') == 'bytes'},
                              'strings': {k: v['value'] for k, v in attrs.items() if v.get('type') == 'string'}})
        globals_ = {n['guid'] for n in nodes if n['name'].startswith('global/')}
        def owners(guid):
            seen = set(); pending = [guid]
            while pending:
                current = pending.pop()
                if current in seen: continue
                seen.add(current); pending.extend(edges.get(current, set()))
            return seen & globals_
        tiles = [n for n in nodes if n['pid'] == renderer and re.fullmatch(r'cc/tile_memory/provider_[^/]+/resource_\d+', n['name'])]
        images = [n for n in nodes if n['pid'] == gpu and re.fullmatch(r'gpu/shared_images/client_[^/]+/mailbox_[^/]+', n['name'])]
        assert tiles and images
        for tile in tiles:
            a = tile['bytes']; size = a['size']; free = a['free_size']; busy = a['busy_size']
            assert free in [0, size] and busy in [0, size] and free+busy <= size
            tile['state'] = 'free' if free else 'busy' if busy else 'in-use'
            matching = [image for image in images if owners(tile['guid']) & owners(image['guid'])]
            assert len(matching) <= 1, ('Ambiguous shared image alias', tile['name'])
            if matching:
                assert matching[0]['bytes']['size'] == size
                tile['gpuAlias'] = matching[0]['name']; tile['imageMetadata'] = matching[0]['strings']
                tile['sharedGlobalGuids'] = sorted(owners(tile['guid']) & owners(matching[0]['guid']))
            else:
                tile['gpuAlias'] = None
        totals = {key: sum(n['bytes'][key] for n in tiles) for key in ['size', 'free_size', 'busy_size']}
        totals['inUse'] = totals['size']-totals['free_size']-totals['busy_size']
        aggregate = next(n['bytes']['size'] for n in nodes if n['pid'] == renderer and n['name'] == 'cc/tile_memory')
        assert totals['size'] == aggregate
        swapchains = [n for n in nodes if n['pid'] == gpu and n['strings'].get('type') == 'DXGISwapChain' and n['strings'].get('debug label') == 'RenderPassBacking']
        assert len(swapchains) == 1
        dpi = dump['geometry']['dpi']; width = dump['geometry']['width']; height = dump['geometry']['height']
        assert [width, height] == [2000, 1600]
        assert swapchains[0]['strings']['dimensions'] == f'{int(width*dpi)}x{int(height*dpi)}'
        assert swapchains[0]['strings']['format'] == 'BGRA_8888'
        assert swapchains[0]['bytes']['size'] == width*height*dpi*dpi*4
        rows.append({'label': dump['label'], 'dpi': dpi, 'tileCount': len(tiles), 'poolBytes': totals,
                     'mappedTileCount': sum(t['gpuAlias'] is not None for t in tiles),
                     'unmappedTiles': [t for t in tiles if t['gpuAlias'] is None], 'tiles': tiles,
                     'displaySwapchain': swapchains[0], 'scope': 'Renderer pool is one accounting owner. GPU aliases and swapchain are separate views, never added to infer RSS.'})
    reports.append({'root': str(root), 'rows': rows})
    return [{k: r[k] for k in ['label', 'dpi', 'tileCount', 'mappedTileCount', 'poolBytes']} for r in rows]

check('default-current-long-dump-pool-ownership', lambda: ownership(roots[0], ['closed-0', 'closed-9', 'closed-19', 'closed-29']))
check('candidate-three-DPR-pool-ownership', lambda: ownership(roots[1], ['closed-0', 'closed-1', 'closed-2']))

def workload():
    cycles = read(roots[1]/'cycles.json'); assert len(cycles) == 3
    for i, c in enumerate(cycles):
        assert c['cycle'] == i and c['completedFrames'] == len(c['frames']) == 120
        assert len({f['captureSha256'] for f in c['frames']}) == 120
        assert c['lastTick']-c['firstTick'] == c['committedTicks'] >= 120
        for n, f in enumerate(c['frames']):
            dpi = [1, 1.5, 2][(i+(n >= 60)) % 3]
            assert f['frame'] == n and f['dpi'] == dpi and f['physical'] == [200*dpi, 24*dpi]
            assert f['captures'][-1]['sha256'] == f['captureSha256']
        assert c['audioReady']['liveCursors'] == 32 and c['audioReady']['starts'] == (i+1)*32
        assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (i+1)*32
        assert c['audioClosed']['liveCursors'] == 0 and c['audioClosed']['contexts'] == []
        assert c['retiredObserver'] == {'width': 0, 'height': 0}
        assert not [f for f in c['closedFonts'] if f['family'].startswith('NativeUiPinned')]
        assert not [p for p in c['afterCloseTree']['processes'] if p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe']]
    raw = read(roots[1]/'process-observations.json'); assert len(raw) == 10
    identity = None
    for observation in raw:
        attempts = observation['attempts']; assert 1 <= len(attempts) <= 3
        assert not attempts[-1]['error'] and all(a['error'] for a in attempts[:-1])
        tree = json.loads(attempts[-1]['stdout']); assert tree['status'] == 'MEASURED' and tree['version'] == 'owned-process-tree/2'
        own = (tree['rootPid'], tree['rootBirth']); identity = identity or own; assert identity == own
        nodes = {n['pid']: n for n in tree['processes']}
        for field in ['rssBytes', 'privateBytes']: assert tree[field] == sum(n[field] for n in nodes.values())
        for node in nodes.values():
            assert node['snapshotBirth'] == node['birthFileTime100ns']
            if node['pid'] != tree['rootPid']: assert int(node['birthFileTime100ns']) >= int(nodes[node['parent']]['birthFileTime100ns'])
    for dpi in [1, 1.5, 2]:
        for method in ['cdp', 'electron']:
            with Image.open(roots[1]/f'capture-pair-{dpi}-{method}.png') as a, Image.open(control_root/f'capture-pair-{dpi}-{method}.png') as b:
                assert a.size == b.size == (200*dpi, 24*dpi)
                assert a.convert('RGBA').tobytes() == b.convert('RGBA').tobytes(), (dpi, method)
    return {'cycles': 3, 'distinctCaptures': 360, 'ticks': sum(c['committedTicks'] for c in cycles), 'audioSourcePairs': 96, 'exactCrossPolicyPngs': 6, 'osObservations': 10}
check('actual-workloads-ownership-and-six-control-PNGs', workload)

def capacity():
    assert len(reports) == 2
    row = next(r for r in reports[1]['rows'] if r['dpi'] == 2)
    assert row['poolBytes']['size'] <= 128*1024*1024, 'Measured pool exceeds requested128MiB'
    original = next(r for r in reports[0]['rows'] if r['dpi'] == 2)
    assert row['poolBytes']['size'] < original['poolBytes']['size']
    return {'candidatePoolBytes': row['poolBytes'], 'defaultPoolBytes': original['poolBytes'], 'adopted': False,
            'limit': 'Different cycle indices under tracing. Mechanism evidence only, not RSS, throughput, input or larger-project qualification.'}
check('DPR2-measured-pool-within128MiB-and-below-default', capacity)
base = Path('artifacts/engine-functional/r16-compositor-pool-evidence'); base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))/'result.json'
result = {'identity': 'r16-compositor-pool-evidence/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'qualification': 'NOT_RUN', 'adopted': False, 'cases': cases, 'reports': reports, 'hashes': inputs}
out.write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'path': str(out), 'status': result['status'], 'cases': cases}))
sys.exit(0 if result['status'] == 'PASS' else 1)
