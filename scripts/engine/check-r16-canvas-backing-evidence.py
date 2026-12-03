"""Independent recorded Canvas intervention comparison; never performance acceptance."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

base = Path('artifacts/engine-functional/r16-canvas-backing-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
inputs = [Path(__file__), Path('docs/testing/R16-CANVAS-BACKING-DIAGNOSTIC.json')]
cases, summaries, pixels = [], [], {}

def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()

for receipt_path in map(Path, sys.argv[1:]):
    try:
        receipt = json.loads(receipt_path.read_text(encoding='utf8'))
        inputs.append(receipt_path)
        assert receipt['status'] == 'PASS' and not receipt['changedInputs']
        root = Path(receipt['cases'][0]['details']['output'])
        for path, expected in (receipt['hashes'] | receipt['artifactHashes']).items():
            resolved = Path(path)
            if resolved.name == 'check-r16-canvas-backing.ts' and sha(resolved) != expected:
                resolved = root/'runner-before-scope-wording.ts'
                inputs.append(resolved)
            assert sha(resolved) == expected, path
        analysis_path = root/'native-memory-analysis.json'
        analysis = json.loads(analysis_path.read_text(encoding='utf8'))
        inputs.append(analysis_path)
        assert analysis['status'] == 'ANALYZED' and len(analysis['samples']) == 6
        for path, expected in analysis['hashes'].items():
            assert sha(path) == expected, path
        canvas = json.loads((root/'canvas-backing.json').read_text())
        mode = canvas['mode']
        assert mode not in pixels
        for kind in ['glyphs', 'surface']:
            row = canvas[kind]
            assert row['calls'] > 0
            request = mode in [kind, 'both']
            assert row['requested'] == (row['calls'] if request else 0)
            assert sum(row['attributes'].values()) == row['calls']
            assert all(json.loads(a)['willReadFrequently'] == request for a in row['attributes'])
        cycles = json.loads((root/'cycles.json').read_text())
        assert len(cycles) == 6 and [c['cycle'] for c in cycles] == list(range(6))
        parents = {(c['afterCloseTree']['rootPid'], c['afterCloseTree']['rootBirth']) for c in cycles}
        assert len(parents) == 1
        for c in cycles:
            assert c['completedFrames'] == len(c['frames']) == 120
            assert len({f['captureSha256'] for f in c['frames']}) == 120
            assert c['committedTicks'] >= 120
            assert all(f['dpi'] == [1, 1.5, 2][(c['cycle'] + (f['frame'] >= 60)) % 3] for f in c['frames'])
            assert c['audioReady']['starts'] == (c['cycle']+1)*32
            assert c['audioReady']['decodes'] == (c['cycle']+1)*4
            assert c['audioReady']['liveCursors'] == 32
            assert c['audioClosed']['liveCursors'] == 0 and not c['audioClosed']['contexts']
            for tree in [c['beforeCloseTree'], c['afterCloseTree']]:
                assert tree['status'] == 'MEASURED' and tree['version'] == 'owned-process-tree/2'
                assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
        observations = json.loads((root/'process-observations.json').read_text())
        assert len(observations) == 19
        unavailable = 0
        for observation in observations:
            attempts = observation['attempts']
            assert 1 <= len(attempts) <= 3
            assert all(a['error'] for a in attempts[:-1])
            assert not attempts[-1]['error']
            assert json.loads(attempts[-1]['stdout'])['status'] == 'MEASURED'
            unavailable += len(attempts)-1
        pixels[mode] = {}
        for dpi in ['1', '1.5', '2']:
            with Image.open(root/f'capture-pair-{dpi}-cdp.png') as im:
                pixels[mode][dpi] = (im.size, im.convert('RGBA').tobytes())
        warm = cycles[0]['afterCloseTree']['rssBytes']
        growth = [(c['afterCloseTree']['rssBytes']-warm)/1048576 for c in cycles]
        summary = {'mode': mode, 'root': str(root), 'canvas': canvas, 'growthMiB': growth,
                   'unavailableAttempts': unavailable, 'completedFrames': 720,
                   'committedTicks': sum(c['committedTicks'] for c in cycles),
                   'allocatorSamples': [{'label': s['label'], 'processes': [
                       {'pid': r['pid'], 'type': r['type'], 'rssMiB': r['rssBytes']/1048576,
                        'separateOverlappingBucketsMiB': {name: r['allocators'].get(name, {}).get('size', 0)/1048576
                            for name in ['gpu/shared_images', 'skia', 'v8/main/heap/new_space', 'blink_gc', 'malloc']}}
                       for r in s['rows'] if r['type'] in ['GPU', 'Tab']]} for s in analysis['samples']]}
        summaries.append(summary)
        cases.append({'id': mode+'-recorded-intervention-and-lifetime', 'status': 'PASS'})
    except Exception as error:
        cases.append({'id': str(receipt_path), 'status': 'FAIL', 'error': repr(error)})
try:
    assert 'baseline' in pixels and len(pixels) >= 2
    assert all(values == pixels['baseline'] for values in pixels.values()), 'Composed static row pixels changed'
    cases.append({'id': 'three-DPR-static-composed-pixels-byte-equal-across-modes', 'status': 'PASS'})
except Exception as error:
    cases.append({'id': 'three-DPR-static-composed-pixels-byte-equal-across-modes', 'status': 'FAIL', 'error': repr(error)})
report = {'identity': 'r16-canvas-backing-evidence/1', 'status': 'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
          'qualification': 'NOT_RUN', 'scope': 'Six-cycle intervention and composed pixel integrity only. Tracing perturbs RSS; getContextAttributes does not establish backing implementation.',
          'cases': cases, 'summaries': summaries, 'hashes': {str(p):sha(p) for p in inputs}}
(out/'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'path': str(out/'result.json'), 'status': report['status'], 'cases': cases, 'summaries': summaries}))
sys.exit(0 if report['status']=='PASS' else 1)
