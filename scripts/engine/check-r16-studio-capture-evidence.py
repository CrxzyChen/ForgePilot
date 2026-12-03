"""Audit fixed-sequence screenshot diagnostics; never qualify their RSS samples."""
from pathlib import Path
import hashlib
import json
import sys
import tempfile
import traceback
from PIL import Image

base = Path('artifacts/engine-functional/r16-studio-capture-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
report = {'identity': 'r16-studio-capture-evidence/1', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'memoryComparison': 'NOT_RUN', 'cases': [], 'hashes': {}}

def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))

def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def bind(path):
    report['hashes'][str(path)] = sha(path)

def difference(a, b):
    assert a.size == b.size
    return sum(p != q for p, q in zip(a.convert('RGBA').get_flattened_data(),
                                    b.convert('RGBA').get_flattened_data()))

try:
    assert len(sys.argv) == 4, 'Pass geometry, adjacent, and preserved failed compact gate receipts'
    for path in map(Path, sys.argv[1:]):
        gate = read(path)
        assert not gate['changedInputs'] and not gate['skips']
        for p, h in (gate['hashes'] | gate['artifactHashes']).items():
            assert sha(p) == h, p
            report['hashes'][p] = h
        bind(path)
    report['cases'].append({'id': 'current-source-artifact-closure-and-preserved-original-failure', 'status': 'PASS'})
    old = read(sys.argv[3])
    assert old['status'] == 'FAIL' and len(old['failures']) == 2
    summaries = []
    for receipt in map(Path, sys.argv[1:3]):
        gate = read(receipt)
        assert gate['cases'][0]['status'] == 'PASS'
        root = Path(gate['cases'][0]['details']['receipt']).parent
        result = read(root / 'workbench-result.json')
        assert result['status'] == 'PASS' and result['cycles'] == 3 and not result['errors']
        assert not [e for e in result['consoleErrors'] if e['level'] >= 3]
        cycles = read(root / 'cycles.json')
        assert len(cycles) == 3
        for i, c in enumerate(cycles):
            assert c['cycle'] == i and c['completedFrames'] == len(c['frames']) == 120
            assert c['committedTicks'] >= 120
            assert len({f['captureSha256'] for f in c['frames']}) == 120
            for n, frame in enumerate(c['frames']):
                dpi = [1, 1.5, 2][(i + (n >= 60)) % 3]
                assert frame['frame'] == n and frame['dpi'] == dpi
                assert frame['physical'] == [200 * dpi, 24 * dpi]
            assert c['audioReady']['liveCursors'] == 32
            assert c['audioClosed']['contexts'] == [] and c['audioClosed']['liveCursors'] == 0
            assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == 32 * (i + 1)
            assert c['retiredObserver'] == {'width': 0, 'height': 0}
            for p in c['beforeCloseTree']['processes']:
                if p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe']:
                    assert not any(q['pid'] == p['pid'] and q['birthFileTime100ns'] == p['birthFileTime100ns']
                                   for q in c['afterCloseTree']['processes'])
        report['cases'].append({'id': gate['task'] + '-three-original-workloads-retired',
                                'status': 'PASS', 'distinctFrames': 360, 'audioPairs': 96})
        pixels = []
        for i, dpi in enumerate([1.5, 2, 1]):
            g = read(root / f'capture-pair-{dpi}-geometry.json')
            assert g['cycle'] == i and g['before'] == g['after'] and g['zoom'] == dpi
            clip = g['clip']
            box = (clip['x'], clip['y'], clip['x'] + clip['width'], clip['y'] + clip['height'])
            names = ['cdp', 'electron', 'electron-full-immediate', 'electron-after-two-raf',
                     'electron-full-after-two-raf', 'cdp-full-last']
            assert [o['name'] for o in g['observations']] == names
            images = {n: Image.open(root / f'capture-pair-{dpi}-{n}.png').convert('RGBA') for n in names}
            for n, o in zip(names, g['observations']):
                assert list(images[n].size) == o['physical']
                assert o['started'] <= o['completed'] and o['scales'] == [1]
                if 'geometry' in o:
                    assert o['geometry'] == g['before']
            for prev, nxt in zip(g['observations'], g['observations'][1:]):
                assert prev['completed'] <= nxt['started']
            assert g['observations'][2]['completed'] <= g['waitStarted'] <= g['waitCompleted'] <= g['observations'][3]['started']
            assert images['cdp'].size == (200 * dpi, 24 * dpi)
            counts = {}
            for n in names[1:]:
                candidate = images[n]
                if 'full' in n:
                    assert candidate.size == (2000 * dpi, 1600 * dpi)
                    candidate = candidate.crop(box)
                counts[n] = difference(images['cdp'], candidate)
            assert g['originalPairEqual'] == (counts['electron'] == 0)
            assert g['afterTwoRafEqual'] == (counts['electron-after-two-raf'] == 0)
            pixels.append({'dpi': dpi, 'differentPixels': counts})
        equal = all(p['differentPixels']['electron'] == 0 for p in pixels)
        assert gate['cases'][1]['status'] == ('PASS' if equal else 'FAIL')
        summaries.append({'receipt': str(receipt), 'pixels': pixels})
        report['cases'].append({'id': gate['task'] + '-exact-full-crop-and-clip-comparisons',
                                'status': 'PASS', 'originalImmediatePairsPass': equal})
    report['observations'] = summaries
    report['scope'] = ('Evidence integrity only. First diagnostic inserts PNG saving and geometry reads between captures; '
                       'second preserves adjacent original calls. Later samples follow a full capture plus two RAF, '
                       'so recovery cannot be attributed solely to RAF. Extra full captures invalidate memory comparison. '
                       'No pixel tolerance, pass-selected retry, product rendering fix, or formal acceptance.')
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
bind(__file__)
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'path': str(out / 'result.json'),
                  'cases': report['cases'], 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
