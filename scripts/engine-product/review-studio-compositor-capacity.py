"""Actual compositor policy, unchanged visible work and cross-arm static pixels."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


hashes, arms, cases = {}, {}, []


def bind(path):
    path = Path(path).resolve()
    hashes[str(path)] = sha(path)
    return read(path)


def verify(bindings):
    for path, expected in bindings.items():
        assert sha(path) == expected, path
        hashes[str(Path(path).resolve())] = expected


def check(identity, fn):
    try:
        cases.append(dict(id=identity, status='PASS', details=fn()))
    except Exception as error:
        cases.append(dict(id=identity, status='FAIL', error=repr(error)))


pair_path = Path(sys.argv[1]).resolve()
pair = bind(pair_path)
assert pair['identity'] == 'studio-compositor-mechanism-pair/1' and pair['status'] == 'COLLECTED_NOT_REVIEWED'
assert [r['mode'] for r in pair['arms']] == ['default', 'selected']


def arm(row):
    assert row['exit'] == 0
    report = bind(row['result'])
    assert report['identity'] == 'studio-compositor-mechanism/1' and report['status'] == 'COLLECTED_DIAGNOSTIC'
    assert report['workloadStatus'] == 'PASS' and report['completedCycles'] == 3 and report['changedInputs'] == []
    verify(report['hashes']); verify(report['artifactHashes'])
    directory = Path(row['result']).parent
    actor, cycles, method = [bind(directory / name) for name in ['workbench-result.json', 'cycles.json', 'method.json']]
    assert actor['status'] == 'PASS' and actor.get('failure') is None and actor['errors'] == actor['consoleErrors'] == []
    assert method['assertions'] == 40 and method['cycles'] == 3
    assert len(cycles) == 3 and sum(c['completedFrames'] for c in cycles) == 360
    for index, cycle in enumerate(cycles):
        assert cycle['cycle'] == index and cycle['completedFrames'] == len(cycle['frames']) == 120
        assert len({frame['captureSha256'] for frame in cycle['frames']}) == 120
        assert cycle['lastTick'] - cycle['firstTick'] == cycle['committedTicks'] >= 120
        assert cycle['closeMs'] <= 2000
        assert cycle['audioReady']['liveCursors'] == 32
        assert cycle['audioClosed']['liveCursors'] == 0 and cycle['audioClosed']['contexts'] == []
        assert cycle['audioClosed']['starts'] == cycle['audioClosed']['stops'] == (index + 1) * 32
        assert cycle['retiredObserver'] == dict(width=0, height=0)
        assert not any(p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe'] for p in cycle['afterCloseTree']['processes'])
    attribution = bind(report['attribution'])
    assert attribution['status'] == 'COLLECTED_DIAGNOSTIC' and attribution['selected'] == [0, 1, 2]
    assert report['startup']['compositorMiB'] == ('128' if row['mode'] == 'selected' else '')
    samples = []
    for record in attribution['rows']:
        assert record['status'] == 'SEALED' and record['dump']['success'] and not record['seal'].get('dataLossOccurred')
        trace_path = directory / ('native-memory-' + str(record['cycle']) + '-trace.json')
        assert trace_path.stat().st_size == record['bytes']
        trace = bind(trace_path)
        events = [e for e in trace['traceEvents'] if 'allocators' in e.get('args', {}).get('dumps', {})]
        assert len({(e['ts'], e['id']) for e in events}) == 1
        renderer = next(m['pid'] for m in record['metrics'] if m['type'] == 'Tab')
        gpu = next(m['pid'] for m in record['metrics'] if m['type'] == 'GPU')
        assert any(e['pid'] == gpu for e in events)
        allocators = {name: value for e in events if e['pid'] == renderer for name, value in e['args']['dumps']['allocators'].items()}
        tiles = [value for name, value in allocators.items() if re.fullmatch(r'cc/tile_memory/provider_[^/]+/resource_\d+', name)]
        assert tiles
        values = [{key: int(value['attrs'][key]['value'], 16) for key in ['size', 'free_size', 'busy_size']} for value in tiles]
        assert all(v['free_size'] in [0, v['size']] and v['busy_size'] in [0, v['size']] and v['free_size'] + v['busy_size'] <= v['size'] for v in values)
        totals = {key: sum(v[key] for v in values) for key in ['size', 'free_size', 'busy_size']}
        assert totals['size'] == int(allocators['cc/tile_memory']['attrs']['size']['value'], 16)
        totals['inUse'] = totals['size'] - totals['free_size'] - totals['busy_size']
        samples.append(dict(cycle=record['cycle'], dpi=record['geometry']['dpi'], geometry=record['geometry'], tiles=len(tiles), bytes=totals))
    assert [s['dpi'] for s in samples] == [1.5, 2, 1]
    arms[row['mode']] = dict(directory=str(directory), samples=samples, cycles=3, frames=360)
    return arms[row['mode']]


for row in pair['arms']:
    check(row['mode'] + '-original-work-and-native-dumps', lambda row=row: arm(row))


def pixels():
    assert set(arms) == {'default', 'selected'}
    for dpi in [1, 1.5, 2]:
        for method in ['cdp', 'electron']:
            paths = [Path(arms[mode]['directory']) / f'capture-pair-{dpi}-{method}.png' for mode in ['default', 'selected']]
            with Image.open(paths[0]) as before, Image.open(paths[1]) as after:
                assert before.size == after.size == (200*dpi, 24*dpi)
                assert before.convert('RGBA').tobytes() == after.convert('RGBA').tobytes(), (dpi, method)
            for path in paths:
                hashes[str(path)] = sha(path)
    return dict(exactCrossPolicyPngs=6, dpi=[1, 1.5, 2])


check('six-cross-policy-static-pixel-pairs', pixels)


def capacity():
    assert set(arms) == {'default', 'selected'}
    for before, after in zip(arms['default']['samples'], arms['selected']['samples']):
        assert before['geometry'] == after['geometry']
        assert before['bytes']['inUse'] == after['bytes']['inUse']
        assert after['bytes']['size'] <= 128 * 1048576
    default = next(s for s in arms['default']['samples'] if s['dpi'] == 2)
    selected = next(s for s in arms['selected']['samples'] if s['dpi'] == 2)
    assert default['bytes']['size'] > 128 * 1048576
    assert selected['bytes']['size'] < default['bytes']['size']
    return dict(defaultDpi2=default['bytes'], selectedDpi2=selected['bytes'], visibleInUseUnchanged=True,
        scope='Actual installed compositor resource owner only; no claim of whole-GPU/process numeric qualification')


check('installed-policy-capacity-with-unchanged-visible-working-set', capacity)
for path in [Path(__file__).resolve(), ROOT / 'docs/development/contracts/N08-STUDIO-COMPOSITOR-CAPACITY.json']:
    hashes[str(path)] = sha(path)
verify(dict(hashes))
out = Path(tempfile.mkdtemp(prefix='compositor-capacity-review-', dir=ROOT / 'artifacts/engine-product/N08')) / 'result.json'
result = dict(identity='studio-compositor-capacity-review/1', status='PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
    pair=str(pair_path), cases=cases, failures=[c for c in cases if c['status'] != 'PASS'], skips=[], changedInputs=[], hashes=hashes,
    qualification='INSTALLED_MECHANISM_ONLY', ordinarySourceIntegration='NOT_RUN',
    limitations=['Two diagnostic arms each run only the first three original lifetimes, not a numerical window.',
        'Policy is applied before startup in the selected actor; ordinary product wiring still requires implementation and a new built-candidate check.',
        'Native allocator, driver, Skia and aggregate peaks remain separate. No whole-engine, frame/input or long-run acceptance.'])
out.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status=result['status'], cases=[dict(id=c['id'], status=c['status'], error=c.get('error')) for c in cases])))
sys.exit(0 if result['status'] == 'PASS' else 1)
