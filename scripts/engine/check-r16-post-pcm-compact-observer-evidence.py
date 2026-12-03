"""Compare the current full-state and compact-observer parents without qualification."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT / 'artifacts/engine-functional/r16-post-pcm-compact-observer'))
BASELINE = 'artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/run-oDhAz8/result.json'
bindings = {}
cases = []
receipts = {}


def bind(path, expected=None):
    path = ROOT / path
    with path.open('rb') as stream:
        value = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or value == expected, str(path)
    bindings[str(path)] = value
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))


def current(path):
    receipt = read(path)
    assert receipt['changedInputs'] == receipt['skips'] == []
    assert len(receipt['cases']) == 2 and receipt['cases'][0]['status'] == 'PASS'
    assert receipt['failures'] == [c for c in receipt['cases'] if c['status'] == 'FAIL']
    assert (receipt['status'] == 'PASS') == (not receipt['failures'])
    for key in ['hashes', 'artifactHashes']:
        for source, expected in receipt[key].items():
            bind(source, expected)
    return receipt


def specialization():
    receipts['baseline'] = current(BASELINE)
    receipts['candidate'] = current(sys.argv[1])
    assert receipts['baseline']['status'] == 'FAIL'
    spec = read(receipts['candidate']['cases'][0]['details']['specialization'])
    assert spec['baseline'] == BASELINE and spec['productChange'] is False
    original = bind(spec['original'], spec['originalSha256']).read_bytes().decode('utf-8')
    candidate = bind(spec['candidate'], spec['candidateSha256']).read_bytes().decode('utf-8')
    assert original.count(spec['oldPaths']) == original.count(spec['oldSubscription']) == 1
    assert candidate == original.replace(spec['oldPaths'], spec['newPaths']).replace(spec['oldSubscription'], spec['newSubscription'])
    assert spec['oldSubscription'] == 'onRuntimeState(s=>{window.lifecycleRuntime={tick:s.tick,status:s.status,sessionId:s.sessionId,generation:s.generation}})'
    assert spec['newSubscription'] == 'onRuntimePublication(p=>{const s=p.runtime;window.lifecycleRuntime={tick:s.tick,status:s.status,sessionId:s.sessionId,generation:s.generation}})'
    return {'sameProductBuild': spec['productBuild'], 'originalProbeAssertions': 'BYTE_IDENTICAL',
            'change': 'Only output/fixture paths and measurement telemetry subscription.',
            'limits': 'Complete temporal observation equivalence is not implied by identical scalar field names.'}


def lifetime_and_budgets():
    results = {}
    for label, receipt in receipts.items():
        raw_path = Path(receipt['cases'][0]['details']['receipt'])
        raw = read(raw_path)
        assert raw['status'] == 'PASS' and raw['cycles'] == 30 and raw['errors'] == []
        cycles = read(raw_path.parent / 'cycles.json')
        observations = read(raw_path.parent / 'process-observations.json')
        budgets = read(raw_path.parent / 'cycle-budgets.json')
        assert len(cycles) == len(budgets['measurements']) == 30 and len(observations) == 61
        assert budgets['postCycleGrowthBudgetMiB'] == 32 and budgets['closeBudgetMs'] == 2000
        warm = cycles[0]['afterCloseTree']
        before = {(p['pid'], p['birthFileTime100ns']): p for p in warm['processes']}
        growth = []
        process_rows = []
        for i, c in enumerate(cycles):
            assert c['cycle'] == i and c['completedFrames'] == len(c['frames']) == 120
            assert len({f['captureSha256'] for f in c['frames']}) == 120
            assert c['committedTicks'] == c['lastTick'] - c['firstTick'] >= 120
            assert [f['dpi'] for f in c['frames']] == [[1, 1.5, 2][i % 3]] * 60 + [[1, 1.5, 2][(i + 1) % 3]] * 60
            assert c['audioReady']['liveCursors'] == 32
            assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (i + 1) * 32
            assert c['audioClosed']['contexts'] == [] and c['audioClosed']['liveCursors'] == 0
            tree = c['afterCloseTree']
            assert (tree['rootPid'], tree['rootBirth']) == (warm['rootPid'], warm['rootBirth'])
            assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
            assert all(p['status'] == 'MEASURED' for p in tree['processes'])
            assert not any(p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe'] for p in tree['processes'])
            growth.append((tree['rssBytes'] - warm['rssBytes']) / 1048576)
            assert budgets['measurements'][i]['growthMiB'] == growth[-1]
            assert budgets['measurements'][i]['closeMs'] == c['closeMs']
            roles = {p['pid']: p for p in c['afterClose']}
            per_process = []
            for p in tree['processes']:
                role = roles.get(p['pid'])
                if role:
                    unix_ms = int(p['birthFileTime100ns']) / 10000 - 11644473600000
                    assert abs(role['creationTime'] - unix_ms) < 2
                initial = before.get((p['pid'], p['birthFileTime100ns']))
                per_process.append({'pid': p['pid'], 'birth': p['birthFileTime100ns'],
                                    'role': role['type'] if role else 'UNAVAILABLE',
                                    'growthMiB': (p['rssBytes'] - initial['rssBytes']) / 1048576 if initial else None})
            process_rows.append({'cycle': i + 1, 'growthMiB': growth[-1], 'processes': per_process})
            for prefix, key, index in [('before-close-', 'beforeCloseTree', 1 + 2 * i), ('after-close-', 'afterCloseTree', 2 + 2 * i)]:
                observation = observations[index]
                assert observation['label'] == prefix + str(i)
                assert 1 <= len(observation['attempts']) <= 3
                for j, attempt in enumerate(observation['attempts']):
                    assert attempt['attempt'] == j
                    if j == len(observation['attempts']) - 1:
                        assert attempt['exit'] == 0 and attempt['error'] is None and not attempt['killed']
                        assert json.loads(attempt['stdout']) == c[key]
                    else:
                        assert attempt['error'] or attempt['exit'] != 0 or json.loads(attempt['stdout'])['status'] != 'MEASURED'
        passed = max(growth) <= 32 and max(c['closeMs'] for c in cycles) <= 2000
        assert (receipt['cases'][1]['status'] == 'PASS') == passed
        output = OUT / f'{label}-process-growth.json'
        output.write_text(json.dumps(process_rows, indent=2) + '\n', encoding='utf-8')
        bind(output)
        results[label] = {'status': receipt['status'], 'cycles': 30, 'distinctFrames': 3600,
                          'ticks': sum(c['committedTicks'] for c in cycles), 'audioPairs': 960,
                          'processBoundaries': len(observations), 'growthMiB': growth,
                          'maximumGrowthMiB': max(growth), 'finalGrowthMiB': growth[-1],
                          'maximumCloseMs': max(c['closeMs'] for c in cycles),
                          'firstOverBudgetCycle': next((i + 1 for i, g in enumerate(growth) if g > 32), None),
                          'processGrowth': str(output), 'budgetPass': passed}
    return results


def static_pixels():
    decoded = {}
    for label, receipt in receipts.items():
        folder = Path(receipt['cases'][0]['details']['receipt']).parent
        decoded[label] = {}
        for dpi in [1, 1.5, 2]:
            geometry = read(folder / f'capture-pair-{dpi}-geometry.json')
            assert geometry['before'] == geometry['after'] and geometry['before']['dpi'] == dpi
            pairs = []
            for mode in ['electron', 'cdp']:
                with Image.open(bind(folder / f'capture-pair-{dpi}-{mode}.png')) as image:
                    image = image.convert('RGBA')
                    assert image.size == (int(200 * dpi), int(24 * dpi))
                    pairs.append(image.tobytes())
            assert pairs[0] == pairs[1]
            decoded[label][dpi] = pairs[0]
    assert decoded['baseline'] == decoded['candidate'], 'SAME_BUILD_STATIC_PIXELS_DIFFER'
    return {'dpr': [1, 1.5, 2], 'pngs': 12, 'withinParentPairs': 'BYTE_EXACT',
            'acrossParentPixels': 'BYTE_EXACT', 'scope': 'Static row equivalence, not exact timing or full matrix qualification.'}


for name, action in [('same-build-single-variable-specialization', specialization),
                     ('both-complete-lifetimes-and-original-budgets', lifetime_and_budgets),
                     ('all-three-dpr-static-capture-equivalence', static_pixels)]:
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': action()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': str(error), 'traceback': traceback.format_exc()})
bind(Path(__file__).resolve())
result = {'identity': 'r16-post-pcm-compact-observer-evidence/1',
          'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'bindings': bindings, 'qualification': 'NOT_RUN'}
target = OUT / 'result.json'
target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k: result[k] for k in ['status', 'cases']}, ensure_ascii=False))
print(target)
sys.exit(0 if result['status'] == 'PASS' else 1)
