"""Verify target-selection work, original component behavior and current Studio scope."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT / 'artifacts/engine-functional/r16-viewport-resource-targets'))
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


def gate(path, count, status='PASS'):
    r = read(path)
    assert r['status'] == status and len(r['cases']) == count
    assert r['changedInputs'] == r['skips'] == []
    assert r['failures'] == [c for c in r['cases'] if c['status'] == 'FAIL']
    for source, expected in r['hashes'].items():
        snapshot = r.get('sourceSnapshots', {}).get(source)
        bind(Path(path).parent / snapshot if snapshot else source, expected)
    for source, expected in r['artifactHashes'].items():
        bind(source, expected)
    return r


def component():
    broad = gate('artifacts/engine-functional/R16/viewport-resource-targets/run-zrXRFQ/result.json', 2, 'FAIL')
    before = gate('artifacts/engine-functional/R16/viewport-resource-targets/run-0fVFp4/result.json', 2, 'FAIL')
    after = gate('artifacts/engine-functional/R16/viewport-resource-targets/run-pSYgeM/result.json', 2)
    assert broad['cases'][0]['details']['probe']['repeatedTargetFilters'] == 4197
    assert before['cases'][0]['details']['probe']['repeatedTargetFilters'] == 3597
    assert after['cases'][0]['details']['probe']['repeatedTargetFilters'] == 0
    assert [c['id'] for c in before['cases']] == [c['id'] for c in after['cases']]
    probe_key = 'scripts/engine/r16-viewport-resource-target-probe.tsx'
    assert before['hashes'][probe_key] == after['hashes'][probe_key]
    images = []
    for receipt, function in [(before, 'EngineViewport'), (after, 'computeViewportResourceTargets')]:
        details = receipt['cases'][0]['details']; p = details['probe']
        assert p['snapshots'] == 600 and p['dpi'] == 1.5 and p['decoders'] == 8
        assert p['pixel'] == [0, 0, 255, 255] and p['draws'] == 609
        assert p['repeatedAssignments'] == 0 and p['sameCallbackAcrossSnapshots']
        assert details['retirement'] == {'retired': 8, 'staleDraws': 0}
        folder = Path(details['receipt']).parent
        lines = bind(folder / 'renderer.js').read_text(encoding='utf-8').splitlines()
        sites = [site for site in p['targetCallsites'] if 'at ' + function + ' (' in site]
        assert len(sites) == 3
        for site in sites:
            line = int(re.search(r':(\d+):\d+\)$', site).group(1))
            assert 'snapshot.payload.drawables.filter' in lines[line - 1], site
        with Image.open(bind(folder / 'viewport.png')) as image:
            images.append((image.size, image.convert('RGBA').tobytes()))
    assert images[0] == images[1]
    return {'broadObserverFailurePreserved': 4197, 'correctedBeforeTargetScans': 3597,
            'afterTargetScans': 0, 'tickUpdates': 600, 'exactTargetCallsites': 3,
            'draws': 609, 'decodersRetired': 8, 'fullScreenshotPixels': 'BYTE_EXACT',
            'limits': 'All-call totals include subsequent lifecycle steps; only repeatedTargetFilters is the hot600-update measurement.'}


def source_and_semantics():
    path = 'artifacts/engine-functional/R16/viewport-resource-targets/run-zrXRFQ/result.json'
    r = read(path)
    file = 'studio/electron/renderer/EngineViewport.tsx'
    original = bind(Path(path).parent / r['sourceSnapshots'][file], r['hashes'][file]).read_text(encoding='utf-8')
    helper = bind('studio/electron/renderer/viewport-resource-targets.ts').read_text(encoding='utf-8')
    expected = original.replace('  animationResourceKey,\n', '')
    expected = expected.replace('import { frozenData }', "import { createViewportResourceTargets } from './viewport-resource-targets.ts';\nimport { frozenData }")
    for name in ['objTargets', 'animationTargets', 'modelTargets']:
        start = expected.index('  const ' + name + ' = JSON.stringify(')
        end = expected.index('  useEffect(', start)
        assert expected[start:end] in helper
        expected = expected[:start] + expected[end:]
    needle = '  const viewportVisible = useViewportVisibility(canvasRef);'
    expected = expected.replace(needle, needle + '\n  const [selectResourceTargets] = useState(createViewportResourceTargets);\n  const { objTargets, animationTargets, modelTargets } =\n    selectResourceTargets(snapshot, viewportVisible, projectRoot);')
    assert expected == bind(file).read_text(encoding='utf-8')
    semantic = gate('artifacts/engine-functional/R16/viewport-target-selection/run-9Zdtoc/result.json', 4)
    original_image = gate('artifacts/engine-functional/R16/viewport-image-owner/run-dDSIXb/result.json', 2)
    assert original_image['cases'][0]['details']['probe']['snapshots'] == 600
    return {'exactOriginalSelectorExpressions': True, 'onlyComponentWiringChanged': True,
            'semanticCases': len(semantic['cases']), 'originalImageCases': 2,
            'scope': 'Original expression oracle, mutable/accessor/error cases and bounded identity invalidation. Tick/draw/input effects untouched.'}


def studio():
    r = read(sys.argv[1]); gate(sys.argv[1], 2, r['status'])
    assert r['cases'][0]['status'] == 'PASS'
    raw_path = Path(r['cases'][0]['details']['receipt'])
    raw = read(raw_path); assert raw['status'] == 'PASS' and raw['cycles'] == 6
    cycles = read(raw_path.parent / 'cycles.json'); budgets = read(raw_path.parent / 'cycle-budgets.json')
    assert len(cycles) == len(budgets['measurements']) == 6
    assert budgets['postCycleGrowthBudgetMiB'] == 32 and budgets['closeBudgetMs'] == 2000
    warm = cycles[0]['afterCloseTree']; growth = []
    for i, c in enumerate(cycles):
        assert c['cycle'] == i and c['completedFrames'] == len(c['frames']) == 120
        assert len({f['captureSha256'] for f in c['frames']}) == 120
        assert c['committedTicks'] == c['lastTick'] - c['firstTick'] >= 120
        assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (i + 1) * 32
        assert c['audioClosed']['contexts'] == [] and c['audioClosed']['liveCursors'] == 0
        tree = c['afterCloseTree']; assert tree['rootBirth'] == warm['rootBirth'] and tree['rootPid'] == warm['rootPid']
        assert all(p['status'] == 'MEASURED' for p in tree['processes'])
        assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
        growth.append((tree['rssBytes'] - warm['rssBytes']) / 1048576)
        assert budgets['measurements'][i]['growthMiB'] == growth[-1]
    passed = max(growth) <= 32 and max(c['closeMs'] for c in cycles) <= 2000
    assert (r['cases'][1]['status'] == 'PASS') == passed
    return {'receipt': sys.argv[1], 'status': r['status'], 'cycles': 6, 'frames': 720,
            'ticks': sum(c['committedTicks'] for c in cycles), 'audioPairs': 192,
            'growthMiB': growth, 'maxGrowthMiB': max(growth), 'maxCloseMs': max(c['closeMs'] for c in cycles),
            'scope': 'Current six-cycle diagnostic only. Original141.285MiB and compact137.766MiB long failures remain.'}


for name, action in [('corrected-original-and-current-component-work', component),
                     ('exact-extraction-invalidation-and-original-image-regression', source_and_semantics),
                     ('current-full-studio-diagnostic-with-unchanged-budgets', studio)]:
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': action()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': str(error), 'traceback': traceback.format_exc()})
bind(Path(__file__).resolve())
result = {'identity': 'r16-viewport-target-evidence/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'bindings': bindings, 'qualification': 'NOT_RUN'}
output = OUT / 'result.json'; output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k: result[k] for k in ['status', 'cases']}, ensure_ascii=False)); print(output)
sys.exit(0 if result['status'] == 'PASS' else 1)
