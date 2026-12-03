"""Predeclared paired timing reductions; no statistical confidence or RSS allowance."""
import hashlib
import json
import math
import statistics
import sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
hashes = {}
def sha(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def read(path):
    path = Path(path).resolve()
    hashes[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf-8-sig'))
def numeric(values):
    assert values and all(isinstance(x, (int, float)) and math.isfinite(x) for x in values)
    ordered = sorted(values)
    return {'n': len(values), 'p50': ordered[math.ceil(len(values)*.50)-1],
            'p95': ordered[math.ceil(len(values)*.95)-1], 'max': max(values)}
def analyze(directory):
    result = read(directory / 'result.json')
    assert result['status'] == 'PASS_SIX_PAIRED_ARMS'
    assert len(result['windows']) == 6 and not result['notRunArms']
    assert result['environmentStable'] and not result['changedInputs']
    for group in ['hashes', 'artifactHashes']:
        for path, expected in result[group].items():
            assert sha(path) == expected, path
            hashes[str(Path(path).resolve())] = expected
    prepared = read(directory / 'prepared.json')
    schedule = [(r['repetition'], r['mode']) for r in prepared['windows']]
    assert schedule == [(1,'on'),(1,'off'),(2,'off'),(2,'on'),(3,'on'),(3,'off')]
    parents = set()
    by_pair = {}
    for arm in result['windows']:
        assert arm['status'] == 'PASS_PAIRED_ARM'
        launch = arm['launch']
        identity = (launch['pid'], launch['birth'])
        assert identity not in parents and launch['exitCode'] == launch['terminalExitCode'] == 0
        parents.add(identity)
        root = Path(arm['directory'])
        cycles = read(root / 'cycles.json')
        assert len(cycles) == 39 and [c['cycle'] for c in cycles] == list(range(39))
        for cycle in cycles:
            assert cycle['completedFrames'] == len(cycle['frames']) == 120
            assert cycle['committedTicks'] >= 120
            assert cycle['audioReady']['liveCursors'] == 32
            assert cycle['audioClosed']['liveCursors'] == 0
            assert not cycle['audioClosed']['contexts']
        if arm['mode'] == 'on':
            timeline = read(arm['timeline'])
            assert timeline['status'] == 'PASS' and timeline['coverage'] == 'COMPLETE_SAMPLED_WINDOW'
            assert not any(timeline[k] for k in ['unavailableSamples','skippedSlots','lateSamples','overlongSamples','identityFailures','changedInputs'])
        else: assert arm['timeline'] is None
        by_pair.setdefault(arm['repetition'], {})[arm['mode']] = (root, cycles, launch)
    pairs = []
    for repetition, arms in by_pair.items():
        on_root, on, on_parent = arms['on']
        off_root, off, off_parent = arms['off']
        pixel_matches = []
        for dpi in [1, 1.5, 2]:
            for kind in ['cdp','electron']:
                name = f'capture-pair-{dpi}-{kind}.png'
                with Image.open(on_root/name) as a, Image.open(off_root/name) as b:
                    assert a.size == b.size and a.convert('RGBA').tobytes() == b.convert('RGBA').tobytes()
                pixel_matches.append(name)
        groups = []
        for dpi in [1, 1.5, 2]:
            selected = [i for i in range(9,39) if on[i]['liveTransitionDpi'] == dpi]
            assert len(selected) == 10
            assert selected == [i for i in range(9,39) if off[i]['liveTransitionDpi'] == dpi]
            for metric in ['totalMs', 'closeMs']:
                left = [on[i][metric] for i in selected]
                right = [off[i][metric] for i in selected]
                assert all(x > 0 for x in right)
                deltas = [a-b for a,b in zip(left,right)]
                ratios = [a/b for a,b in zip(left,right)]
                groups.append({'finalDpi': dpi, 'metric': metric,
                    'samples': [{'cycle': i, 'on': on[i][metric], 'off': off[i][metric],
                                 'delta': on[i][metric]-off[i][metric], 'ratio': on[i][metric]/off[i][metric],
                                 'onTicks': on[i]['committedTicks'], 'offTicks': off[i]['committedTicks'],
                                 'onCaptureAttempts': sum(len(f['captures']) for f in on[i]['frames']),
                                 'offCaptureAttempts': sum(len(f['captures']) for f in off[i]['frames'])} for i in selected],
                    'on': numeric(left), 'off': numeric(right),
                    'delta': numeric(deltas), 'ratio': numeric(ratios)})
        pairs.append({'repetition': repetition, 'onParent': on_parent, 'offParent': off_parent,
                      'staticPixelMatches': pixel_matches, 'warmupCyclesRetainedPerArm': 9,
                      'measuredCyclesPerArm': 30, 'groups': groups})
    output = {'identity': 'r16-memory-observer-pair-analysis/1',
              'status': 'PASS_PAIRED_MEASUREMENT_NOT_QUALIFICATION',
              'parents': 6, 'cycles': 234, 'distinctCaptureFrames': 28080,
              'pairs': pairs, 'overheadThreshold': None, 'numericGrowthTolerance': None,
              'limits': 'Incremental continuous sampler over existing instrumented workload. Cycles are correlated within parents; no confidence claim, no causal RSS subtraction, no zero-overhead/equivalence claim or retained-memory qualification. Tick/capture-attempt differences remain explicit.',
              'qualification': 'NOT_RUN', 'formalAdmission': False}
    for path in [Path(__file__), ROOT/'docs/testing/R16-MEMORY-OBSERVER-PAIR-v1.json']:
        hashes[str(path.resolve())] = sha(path)
    output['hashes'] = hashes
    path = directory / 'paired-analysis.json'
    path.write_text(json.dumps(output, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    return {'status': output['status'], 'path': str(path), 'bindings': len(hashes)}
if __name__ == '__main__': print(json.dumps(analyze(Path(sys.argv[1]).resolve())))
