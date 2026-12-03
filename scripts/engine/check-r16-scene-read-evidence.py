"""Audit fresh scene ownership and current integration without promoting RSS."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT / 'artifacts/engine-functional/r16-scene-read-ownership'))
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


def gate(path, count, status='PASS', historical=False):
    result = read(path)
    assert result['status'] == status and len(result['cases']) == count
    assert result['changedInputs'] == result['skips'] == []
    assert result['failures'] == [c for c in result['cases'] if c['status'] == 'FAIL']
    for source, expected in result['hashes'].items():
        snapshot = result.get('sourceSnapshots', {}).get(source)
        bind(Path(path).parent / snapshot if historical and snapshot else source, expected)
    for source, expected in result['artifactHashes'].items():
        bind(source, expected)
    return result


def copy_work():
    before_path = 'artifacts/engine-functional/R16/scene-read-ownership/run-GFDspV/result.json'
    before = gate(before_path, 4, 'FAIL', historical=True)
    after = gate('artifacts/engine-functional/R16/scene-read-ownership/run-xDfVtA/result.json', 4)
    assert len(before['failures']) == 1 and '100 !== 0' in before['failures'][0]['error']
    assert [c['id'] for c in before['cases']] == [c['id'] for c in after['cases']]
    driver = 'scripts/engine/check-r16-scene-read-ownership.ts'
    assert before['hashes'][driver] == after['hashes'][driver]
    source = 'studio/workspace/scene-authoring-service.ts'
    original_path = Path(before_path).parent / before['sourceSnapshots'][source]
    original = bind(original_path).read_bytes().decode('utf-8')
    current = bind(source).read_bytes().decode('utf-8')
    old = '    return structuredClone(value as SceneDocument);'
    new = '    // This parse owns a fresh JSON tree; no service state or other reader shares\n    // it. Returning it preserves caller isolation without a second full copy.\n    return value as SceneDocument;'
    # apply_patch preserves the source's existing CRLF convention.
    replacement = new.replace('\n', '\r\n') if '\r\n' in original else new
    assert original.count(old) == 1 and original.replace(old, replacement) == current
    rows = []
    for receipt in [before, after]:
        matches = [p for p in receipt['artifactHashes'] if Path(p).name == 'copy-work.json']
        assert len(matches) == 1
        row = read(matches[0]); assert row['reads'] == 100
        rows.append(row)
    assert rows[0]['calls'] == 100 and rows[1]['calls'] == 0
    assert rows[0]['objectsPerScene'] == rows[1]['objectsPerScene']
    assert rows[0]['copiedObjects'] == 100 * rows[0]['objectsPerScene'] and rows[1]['copiedObjects'] == 0
    return {'before': rows[0], 'after': rows[1], 'independentNestedTrees': 100,
            'onlyReadSceneSecondCopyRemoved': True,
            'scope': 'Synchronous copy work and ownership assertions; no cache or measured RSS benefit claim.'}


def integration():
    paths = [
        ('artifacts/engine-functional/R16/authoring-apply-audit/run-wBiopD/result.json', 5),
        ('artifacts/engine-functional/R16/public-audio2-authoring/run-D99fW2/result.json', 3),
        ('artifacts/engine-functional/R16/public-audio2-delivery/run-FwoJ2K/result.json', 6),
    ]
    for path, count in paths:
        gate(path, count)
    return {'cases': 14, 'receipts': [p for p, _ in paths],
            'scope': 'Original public authoring, approval/apply audit, restore and compiler/SDK/Player admission assertions. Not whole R16 acceptance.'}


def studio(path, count):
    receipt = read(path); gate(path, 2, receipt['status'])
    assert receipt['cases'][0]['status'] == 'PASS'
    folder = Path(receipt['cases'][0]['details']['receipt']).parent
    raw = read(folder / 'workbench-result.json')
    cycles = read(folder / 'cycles.json'); budget = read(folder / 'cycle-budgets.json')
    assert raw['status'] == 'PASS' and raw['cycles'] == len(cycles) == count and raw['errors'] == []
    assert len(budget['measurements']) == count
    assert budget['postCycleGrowthBudgetMiB'] == 32 and budget['closeBudgetMs'] == 2000
    warm = cycles[0]['afterCloseTree']; growth = []; processes = []
    initial = {(p['pid'], p['birthFileTime100ns']): p for p in warm['processes']}

    def tree_valid(tree):
        assert tree['status'] == 'MEASURED' and tree['uncertainAncestry'] == []
        assert (tree['rootPid'], tree['rootBirth']) == (warm['rootPid'], warm['rootBirth'])
        assert all(p['status'] == 'MEASURED' and p['snapshotBirth'] == p['birthFileTime100ns'] for p in tree['processes'])
        assert len({p['pid'] for p in tree['processes']}) == len(tree['processes'])
        assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])

    tree_valid(read(folder / 'initial-process-tree.json'))
    for i, cycle in enumerate(cycles):
        assert cycle['cycle'] == i and cycle['completedFrames'] == len(cycle['frames']) == 120
        assert len({f['captureSha256'] for f in cycle['frames']}) == 120
        assert cycle['committedTicks'] == cycle['lastTick'] - cycle['firstTick'] >= 120
        assert cycle['audioClosed']['starts'] == cycle['audioClosed']['stops'] == 32 * (i + 1)
        assert cycle['audioClosed']['contexts'] == [] and cycle['audioClosed']['liveCursors'] == 0
        tree = cycle['afterCloseTree']
        tree_valid(cycle['beforeCloseTree']); tree_valid(tree)
        growth.append((tree['rssBytes'] - warm['rssBytes']) / 1048576)
        assert budget['measurements'][i]['growthMiB'] == growth[-1]
        assert budget['measurements'][i]['closeMs'] == cycle['closeMs']
        roles = {p['pid']: p for p in cycle['afterClose']}
        rows = []
        for p in tree['processes']:
            before = initial.get((p['pid'], p['birthFileTime100ns']))
            role = roles.get(p['pid'])
            if role:
                unix_ms = int(p['birthFileTime100ns']) / 10000 - 11644473600000
                assert abs(role['creationTime'] - unix_ms) < 2
            rows.append({'pid': p['pid'], 'birth': p['birthFileTime100ns'],
                         'role': role['type'] if role else 'UNAVAILABLE',
                         'growthMiB': (p['rssBytes'] - before['rssBytes']) / 1048576 if before else None})
        processes.append({'cycle': i + 1, 'growthMiB': growth[-1], 'processes': rows})
    passed = max(growth) <= 32 and max(c['closeMs'] for c in cycles) <= 2000
    assert (receipt['cases'][1]['status'] == 'PASS') == passed
    process_path = OUT / f'process-growth-{count}.json'
    process_path.write_text(json.dumps(processes, indent=2) + '\n', encoding='utf-8')
    bind(process_path)
    return {'receipt': path, 'status': receipt['status'], 'cycles': count, 'frames': count * 120,
            'ticks': sum(c['committedTicks'] for c in cycles), 'audioPairs': count * 32, 'growthMiB': growth,
            'maxGrowthMiB': max(growth), 'maxCloseMs': max(c['closeMs'] for c in cycles),
            'firstOverBudgetCycle': next((i + 1 for i, g in enumerate(growth) if g > 32), None),
            'processBoundaries': count * 2 + 1, 'processGrowth': str(process_path),
            'scope': 'Original budgets and every recorded cycle, with no forced GC or exclusions. Six-cycle diagnostic and first 30-cycle repetition remain separate; no 30x3 qualification or causal RSS improvement claim.'}


actions = [('original-failure-current-copy-work-and-exact-change', copy_work),
           ('current-public-authoring-approval-audit-and-delivery', integration),
           ('current-studio-diagnostic-with-original-budgets', lambda: studio(sys.argv[1], 6))]
if len(sys.argv) > 2:
    actions.append(('current-original-thirty-cycle-first-repetition', lambda: studio(sys.argv[2], 30)))
for name, action in actions:
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': action()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': str(error), 'traceback': traceback.format_exc()})
bind(Path(__file__).resolve())
result = {'identity': 'r16-scene-read-evidence/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'bindings': bindings, 'qualification': 'NOT_RUN'}
output = OUT / 'result.json'; output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k: result[k] for k in ['status', 'cases']}, ensure_ascii=False)); print(output)
sys.exit(0 if result['status'] == 'PASS' else 1)
