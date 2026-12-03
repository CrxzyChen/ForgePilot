"""Audit independent renderer arms; a signal is neither adoption nor qualification."""
import hashlib
import json
from pathlib import Path
import statistics
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-glyph-context-native-control'
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base))
read = lambda p: json.loads((root / p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256((root / p).read_bytes()).hexdigest()
spec = read('docs/testing/R16-GLYPH-CONTEXT-NATIVE-CONTROL.json')
bindings, cases, arms = {}, [], []


def check(name, fn):
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': repr(error)})


def gate(path, historical=False):
    r = read(path)
    assert r['skips'] == r['changedInputs'] == []
    bindings[str(path)] = sha(path)
    for p, expected in {**r['hashes'], **r['artifactHashes']}.items():
        actual = p
        if historical and p.replace('\\', '/').endswith('scripts/engine/check-r16-glyph-context-native-control.ts'):
            actual = base / 'hidden-window-driver.ts'
        if historical and p.replace('\\', '/').endswith('docs/testing/R16-GLYPH-CONTEXT-NATIVE-CONTROL.json'):
            actual = base / 'hidden-window-contract.json'
        assert sha(actual) == expected, str(actual)
        bindings[str(actual)] = expected
    return r


def integrity():
    assert sha(spec['product']) == sha(spec['baseline']) == spec['baselineSha256']
    assert sha(spec['candidate']) == spec['candidateSha256']
    old = gate('artifacts/engine-functional/R16/glyph-context-native-control/run-k9iJJt/result.json', True)
    assert old['status'] == 'FAIL' and len(old['failures']) == 7
    failure = read(base / 'hidden-window-failure.json')
    assert failure['frames'] == 120 and failure['cycleMs'] >= 100000
    assert failure['process']['elapsedMs'] >= 180000
    smoke = read(base / 'visible-smoke/result.json')
    assert smoke['status'] == 'PASS' and len(smoke['cycles']) == 1
    assert smoke['cycles'][0]['frame']['frames'] == 120
    g = gate(sys.argv[1])
    assert g['status'] == 'PASS' and len(g['cases']) == 7
    assert all(c['status'] == 'PASS' for c in g['cases'])
    for case in g['cases'][:6]:
        r = read(case['details']['receipt']); r['raw'] = str(Path(case['details']['receipt']).parent); arms.append(r)
    assert [a['mode'] for a in arms] == spec['arms']
    assert len({(a['pid'], a['rootBirth']) for a in arms}) == 6
    return {'parents': 6, 'order': spec['arms'], 'productUnchanged': True,
            'hiddenTimeoutPreserved': True, 'smokeIsNotMeasurementArm': True}


def samples():
    comparisons = 0
    raw_attempts = 0
    summaries = []
    for arm in arms:
        path = Path(arm['raw']); cycles = read(path / 'cycles.json')
        assert cycles == arm['cycles'] and len(cycles) == 30
        obs = read(path / 'process-observations.json')
        assert len(obs) == 31
        by_label = {}
        for observation in obs:
            attempts = observation['attempts']; raw_attempts += len(attempts)
            assert 1 <= len(attempts) <= 3
            assert all(a['error'] for a in attempts[:-1]) and not attempts[-1]['error']
            tree = json.loads(attempts[-1]['stdout']); by_label[observation['label']] = tree
            assert tree['status'] == 'MEASURED' and tree['version'] == 'owned-process-tree/2'
            assert (tree['rootPid'], tree['rootBirth']) == (arm['pid'], arm['rootBirth'])
            assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
            assert tree['privateBytes'] == sum(p['privateBytes'] for p in tree['processes'])
            assert all(p['snapshotBirth'] == p['birthFileTime100ns'] for p in tree['processes'])
        for i, c in enumerate(cycles):
            assert c['cycle'] == i and c['tree'] == by_label['closed-' + str(i)]
            p = next(p for p in c['tree']['processes'] if p['pid'] == arm['rendererPid'])
            assert p['birthFileTime100ns'] == arm['rendererBirth'] == c['renderer']['birth']
            assert p['rssBytes'] == c['renderer']['rssBytes'] and p['privateBytes'] == c['renderer']['privateBytes']
            f = c['frame']; assert f['frames'] == 120 and f['remainingCanvases'] == 0
            assert f['finalDpi'] == [1, 1.5, 2][(i + 1) % 3]
            assert f['dimensions'] == [480 * f['finalDpi']] * 2
            assert f['nativeContexts'] == (2 if arm['mode'] == 'candidate' else (i + 1) * 2)
            assert all(f['closed'][k] == 0 for k in ['entries', 'bytes', 'leases', 'measurementPixels'])
            assert sha(path / ('cycle-' + str(i) + '.png')) == c['pngSha256'] == arms[0]['cycles'][i]['pngSha256']
            for key in ['frames', 'finalDpi', 'dimensions', 'logicalWidthSum', 'live', 'closed', 'remainingCanvases']:
                assert f[key] == arms[0]['cycles'][i]['frame'][key]
            comparisons += 1
        summaries.append({'pid': arm['pid'], 'mode': arm['mode'], 'cycles': len(cycles),
                          'rafDrawIterations': sum(c['frame']['frames'] for c in cycles),
                          'lastNativeContexts': cycles[-1]['frame']['nativeContexts']})
    assert comparisons == 180
    return {'arms': summaries, 'exactPngComparisons': comparisons, 'boundaries': 186,
            'rawAttempts': raw_attempts, 'scope': 'Component drawing/rAF iterations, not wholeWorkbench composed-frame qualification'}


def signal():
    rows = []
    for arm in arms:
        cycles = arm['cycles']; warm = cycles[0]
        rss = [(c['renderer']['rssBytes'] - warm['renderer']['rssBytes']) / 1048576 for c in cycles]
        private = [(c['renderer']['privateBytes'] - warm['renderer']['privateBytes']) / 1048576 for c in cycles]
        rows.append({'mode': arm['mode'], 'pid': arm['pid'], 'peakRendererMiB': max(rss),
                     'finalRendererMiB': rss[-1], 'peakRendererPrivateMiB': max(private),
                     'peakTreeMiB': max((c['tree']['rssBytes'] - warm['tree']['rssBytes']) / 1048576 for c in cycles)})
    med = {mode: statistics.median(r['peakRendererMiB'] for r in rows if r['mode'] == mode)
           for mode in ['baseline', 'candidate']}
    pairs_lower = all(next(r['peakRendererMiB'] for r in rows[i:i+2] if r['mode'] == 'candidate') <
                      next(r['peakRendererMiB'] for r in rows[i:i+2] if r['mode'] == 'baseline') for i in [0, 2, 4])
    detected = med['baseline'] > 0 and med['baseline'] - med['candidate'] >= 2 and med['candidate'] <= med['baseline'] * .8 and pairs_lower
    g = read(sys.argv[1]); a = g['cases'][6]['details']
    assert a['baselineMedian'] == med['baseline'] and a['candidateMedian'] == med['candidate']
    assert a['pairsLower'] == pairs_lower and a['diagnosticSignal'] == detected
    assert a['productAdopted'] is False and a['qualification'] == 'NOT_RUN'
    return {'rows': rows, 'medianRendererPeakGrowthMiB': med, 'pairsLower': pairs_lower,
            'diagnosticSignal': detected, 'productAdopted': False,
            'limits': 'Renderer RSS includes JS/Blink/native storage. No exclusive native allocation attribution; no fullWorkbench or engine qualification.'}


check('current-frozen-sources-independent-parents-and-preserved-startup-failure', integrity)
check('all180-cycles-exact-drawing-work-images-and-complete-process-accounting', samples)
check('predeclared-memory-signal-recomputed-with-all-arms-and-no-adoption', signal)
for p in [Path(__file__), 'docs/testing/R16-GLYPH-CONTEXT-NATIVE-CONTROL.json', base / 'hidden-window-failure.json', base / 'visible-smoke/result.json']:
    bindings[str(p)] = sha(p)
r = {'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
     'scope': 'INDEPENDENT_RENDERER_DIAGNOSTIC_INTEGRITY_NOT_QUALIFICATION', 'cases': cases,
     'hashes': bindings, 'skips': [], 'qualification': 'NOT_RUN'}
(out / 'result.json').write_text(json.dumps(r, indent=2), encoding='utf8')
print(json.dumps({'status': r['status'], 'cases': cases, 'bindings': len(bindings), 'result': str(out / 'result.json')}, indent=2))
sys.exit(0 if r['status'] == 'PASS' else 1)
