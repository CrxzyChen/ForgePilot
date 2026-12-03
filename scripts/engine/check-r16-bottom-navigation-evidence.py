"""Verify native-call diagnosis and navigation reuse; preserve any RSS failure."""
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT / 'artifacts/engine-functional/r16-bottom-navigation'))
bindings = {}
cases = []
OLD = ROOT / 'artifacts/engine-functional/r16-bottom-navigation/original-workbench.tsx'
WORKBENCH = ROOT / 'studio/electron/renderer/Workbench.tsx'


def is_workbench(path):
    return os.path.normcase(os.path.abspath(ROOT / path)) == os.path.normcase(os.path.abspath(WORKBENCH))


def bind(path, expected=None):
    path = ROOT / path
    with path.open('rb') as stream:
        actual = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or actual == expected, str(path)
    bindings[str(path)] = actual
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))


def gate(path, count, status='PASS', historical=False):
    result = read(path)
    assert result['status'] == status and len(result['cases']) == count
    assert result['changedInputs'] == result['skips'] == []
    assert result['failures'] == [c for c in result['cases'] if c['status'] == 'FAIL']
    for source, expected in result['hashes'].items():
        snapshot = result.get('sourceSnapshots', {}).get(source)
        actual = Path(path).parent / snapshot if historical and snapshot else source
        if historical and is_workbench(source):
            actual = OLD
        bind(actual, expected)
    for source, expected in result['artifactHashes'].items():
        bind(source, expected)
    return result


def event_work():
    g = gate('artifacts/engine-functional/R16/native-event-work/run-tX8lXJ/result.json', 1, historical=True)
    folder = Path(g['cases'][0]['details']['output'])
    spec = read(g['cases'][0]['details']['specialization'])
    original = bind(spec['original'], spec['originalSha256']).read_bytes().decode('utf-8')
    for edit in spec['edits']:
        assert original.count(edit['before']) == 1
        original = original.replace(edit['before'], edit['after'])
    assert original == bind(spec['candidate'], spec['candidateSha256']).read_bytes().decode('utf-8')
    assert spec['productChange'] is False
    analysis = read(folder / 'event-work-analysis.json')
    for path, expected in analysis['hashes'].items():
        bind(OLD if is_workbench(path) else path, expected)
    totals = {}
    for phase in analysis['phases']:
        raw = read(folder / f"event-work-{phase['phase']}-{phase['cycle']}.json")
        assert not raw['overflow'] and len(raw['rows']) == len(phase['rows'])
        assert phase['calls'] == sum(r['calls'] for r in raw['rows'])
        for before, after in zip(raw['rows'], phase['rows']):
            assert {k: after[k] for k in before} == before
            assert len(before['targets']) <= before['calls']
            if phase['phase'].startswith('steady'):
                key = (before['operation'], before['event'], before['targetKind'])
                totals[key] = totals.get(key, 0) + before['calls']
    assert totals == {tuple(r['key']): r['calls'] for r in analysis['steadyTotals']}
    assert totals[('set-function', 'onclick', 'html')] == 50254
    assert totals[('set-function', 'onclick', 'canvas')] == 4715
    installed = read(folder / 'event-probe-installed.json'); restored = read(folder / 'event-probe-restored.json')
    assert installed['selfCheck'] == {'calls': 2, 'captureReads': 1}
    assert restored['restored'] and not restored['overflow']
    assert restored['descriptors'] == len(installed['slots']) + 2
    cycles = read(folder / 'cycles.json')
    assert len(cycles) == 6
    for i, c in enumerate(cycles):
        assert c['cycle'] == i and c['completedFrames'] == len(c['frames']) == 120
        assert len({f['captureSha256'] for f in c['frames']}) == 120
        assert c['committedTicks'] == c['lastTick'] - c['firstTick'] >= 120
        assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (i + 1) * 32
        assert c['audioClosed']['contexts'] == [] and c['audioClosed']['liveCursors'] == 0
    return {'cycles': 6, 'frames': 720, 'ticks': sum(c['committedTicks'] for c in cycles), 'audioPairs': 192,
            'steadyTotals': analysis['steadyTotals'], 'restoredDescriptors': restored['descriptors'],
            'scope': 'Main-world successful calls, not live listeners or RSS. Historical Workbench source is hash-verified.'}


def component():
    before = gate('artifacts/engine-functional/R16/bottom-navigation/run-DY6cjW/result.json', 2, 'FAIL', True)
    after = gate('artifacts/engine-functional/R16/bottom-navigation/run-FtMxYW/result.json', 2)
    assert before['cases'][0]['status'] == 'PASS' and len(before['failures']) == 1
    assert '4800 !== 0' in before['failures'][0]['error']
    assert [c['id'] for c in before['cases']] == [c['id'] for c in after['cases']]
    for path in ['scripts/engine/check-r16-bottom-navigation.ts', 'scripts/engine/r16-bottom-navigation-probe.tsx']:
        assert before['hashes'][path] == after['hashes'][path]
    a, b = [g['cases'][0]['details'] for g in [before, after]]
    assert a['result']['steady']['assignments'] == 4800 and b['result']['steady']['assignments'] == 0
    for key in ['html', 'geometry', 'buttons']:
        assert a['result']['steady'][key] == b['result']['steady'][key]
    pixels = []
    for row in [a, b]:
        assert row['result']['focus'] and row['result']['dpi'] == 1.5
        assert row['result']['retirement'] == {'restored': True, 'empty': True}
        with Image.open(bind(Path(row['output']) / 'initial.png')) as image:
            pixels.append((image.size, image.convert('RGBA').tobytes()))
    assert pixels[0] == pixels[1]
    original = bind(OLD).read_text(encoding='utf-8')
    current = bind(WORKBENCH).read_text(encoding='utf-8')
    items = original[original.index('const bottomItems:'):original.index('const changeSetStatusLabels')]
    start = original.index('<nav aria-label="底部工具">')
    jsx = original[start:original.index('</nav>', start) + 6]
    replacement = '''<WorkbenchBottomNavigation
            selected={bottomPanel}
            problems={Object.values(editorDiagnostics).flat().length +
              runtimeDiagnostics.length + (runtimeInputError ? 1 : 0)}
            onSelect={setBottomPanel}
            onHeight={setBottomHeight}
          />'''
    expected = "import { WorkbenchBottomNavigation } from './WorkbenchBottomNavigation.tsx';\n" + original.replace(items, '').replace(jsx, replacement)
    assert expected == current
    component = bind('studio/electron/renderer/WorkbenchBottomNavigation.tsx').read_text(encoding='utf-8')
    assert items in component
    assert jsx.replace('Object.values(editorDiagnostics).flat().length +\n                      runtimeDiagnostics.length + (runtimeInputError ? 1 : 0)', 'problems') in component
    return {'unchangedUpdates': 600, 'nativeAssignmentsBefore': 4800, 'nativeAssignmentsAfter': 0,
            'exactMarkupGeometryAndPixels': True, 'mouseSpaceEnterLatestCallbackFocusAndRetirement': True,
            'onlyWorkbenchChange': 'Navigation extraction, import and scalar/setter wiring.'}


def studio(path, count):
    g = read(path); gate(path, 2, g['status'])
    assert g['cases'][0]['status'] == 'PASS'
    folder = Path(g['cases'][0]['details']['receipt']).parent
    raw = read(folder / 'workbench-result.json'); cycles = read(folder / 'cycles.json'); budget = read(folder / 'cycle-budgets.json')
    assert raw['status'] == 'PASS' and raw['cycles'] == len(cycles) == count and raw['errors'] == []
    assert budget['postCycleGrowthBudgetMiB'] == 32 and budget['closeBudgetMs'] == 2000
    growth = []; warm = cycles[0]['afterCloseTree']
    for i, c in enumerate(cycles):
        assert c['cycle'] == i and c['completedFrames'] == len(c['frames']) == 120
        assert len({f['captureSha256'] for f in c['frames']}) == 120
        assert c['committedTicks'] == c['lastTick'] - c['firstTick'] >= 120
        assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (i + 1) * 32
        assert c['audioClosed']['contexts'] == [] and c['audioClosed']['liveCursors'] == 0
        tree = c['afterCloseTree']
        assert tree['status'] == 'MEASURED' and (tree['rootPid'], tree['rootBirth']) == (warm['rootPid'], warm['rootBirth'])
        assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
        growth.append((tree['rssBytes'] - warm['rssBytes']) / 1048576)
        assert budget['measurements'][i]['growthMiB'] == growth[-1] and budget['measurements'][i]['closeMs'] == c['closeMs']
    passed = max(growth) <= 32 and max(c['closeMs'] for c in cycles) <= 2000
    assert (g['cases'][1]['status'] == 'PASS') == passed
    return {'receipt': path, 'status': g['status'], 'cycles': count, 'frames': count * 120,
            'ticks': sum(c['committedTicks'] for c in cycles), 'audioPairs': count * 32, 'growthMiB': growth,
            'maxGrowthMiB': max(growth), 'maxCloseMs': max(c['closeMs'] for c in cycles),
            'firstOverBudgetCycle': next((i + 1 for i, g in enumerate(growth) if g > 32), None),
            'scope': 'Full current Studio workload; six-cycle diagnostic and first30cycle repetition separate. Original long failure retained. Not30x3qualification.'}


actions = [('historical-event-work-and-exact-probe-closure', event_work),
           ('original-failure-current-component-and-exact-extraction', component),
           ('current-studio-six-cycle-original-budgets', lambda: studio(sys.argv[1], 6))]
if len(sys.argv) > 2:
    actions.append(('current-original-thirty-cycle-first-repetition', lambda: studio(sys.argv[2], 30)))
for name, action in actions:
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': action()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': str(error), 'traceback': traceback.format_exc()})
bind(Path(__file__).resolve())
result = {'identity': 'r16-bottom-navigation-evidence/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'bindings': bindings, 'qualification': 'NOT_RUN'}
path = OUT / 'result.json'; path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k: result[k] for k in ['status', 'cases']}, ensure_ascii=False)); print(path)
sys.exit(0 if result['status'] == 'PASS' else 1)
