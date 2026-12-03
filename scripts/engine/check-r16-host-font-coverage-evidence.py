"""Audit allocation work and the current Studio diagnostic without promoting RSS."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT / 'artifacts/engine-functional/r16-host-font-coverage-reuse'))
bindings = {}
cases = []


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected=None):
    path = ROOT / path
    actual = digest(path)
    assert expected is None or actual == expected, str(path)
    bindings[str(path)] = actual
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))


def gate(path, count, status='PASS', historical=False):
    receipt = read(path)
    assert receipt['status'] == status
    assert len(receipt['cases']) == count
    assert receipt['skips'] == receipt['changedInputs'] == []
    assert receipt['failures'] == [c for c in receipt['cases'] if c['status'] == 'FAIL']
    if status == 'PASS':
        assert not receipt['failures']
        assert all(c['status'] == 'PASS' for c in receipt['cases'])
    for source, expected in receipt['hashes'].items():
        if historical and source in receipt['sourceSnapshots']:
            bind(Path(path).parent / receipt['sourceSnapshots'][source], expected)
        else:
            bind(source, expected)
    for source, expected in receipt['artifactHashes'].items():
        bind(source, expected)
    return receipt


def artifact(receipt, name):
    matches = [p for p in receipt['artifactHashes'] if Path(p).name == name]
    assert len(matches) == 1, (name, matches)
    return read(matches[0])


def baseline_and_candidate():
    before = gate('artifacts/engine-functional/R16/host-font-coverage-reuse/run-oWY2bf/result.json', 3, 'FAIL', True)
    after = gate('artifacts/engine-functional/R16/host-font-coverage-reuse/run-c0WO1Y/result.json', 3)
    assert len(before['failures']) == 3
    assert '30 !== 1' in before['failures'][0]['error']
    changed = [p for p, h in before['hashes'].items() if digest(ROOT / p) != h]
    assert changed == ['studio/compiler/native-ui-font-v2.ts'], changed
    assert [c['id'] for c in before['cases']] == [c['id'] for c in after['cases']]
    old_rows = artifact(before, 'thirty-admissions.json')
    rows = artifact(after, 'thirty-admissions.json')
    assert old_rows == [{'requested': 17834601, 'after': 0}] * 30
    assert rows == [{'requested': 17834601, 'after': 0}] + [{'requested': 65536, 'after': 0}] * 29
    details = after['cases'][0]['details']
    assert details['unicodeScalars'] == 1112064 and details['coverageBytes'] == 13656
    assert details['allocations'] == rows
    assert all(after['cases'][1]['details'].values())
    negatives = artifact(after, 'warm-negatives.json')
    assert [r['bytes'] for r in negatives] == [17834600, 17834599, 17834601]
    assert negatives[0]['allocations'] == [{'requested': 65536, 'after': 0}]
    assert negatives[1]['allocations'] == negatives[2]['allocations'] == []
    entry = artifact(after, 'single-entry.json')
    assert entry['first'] == entry['second'] == rows[:1]
    assert entry['warm'] == rows[1:2]
    return {'baseline': '0/3 expected FAIL', 'candidate': '3/3 PASS',
            'allocationRequestBytesBefore': sum(r['requested'] for r in old_rows),
            'allocationRequestBytesAfter': sum(r['requested'] for r in rows),
            'admissions': 30, 'unicodeScalars': 1112064,
            'scope': 'Buffer allocation requests, not RSS or proof of a leak cause.'}


def integration():
    paths = [
        ('artifacts/engine-functional/R16/font-scratch-retirement/run-jXVWlz/result.json', 3),
        ('artifacts/engine-functional/R16/font-profile-v2/run-i6qB0l/result.json', 3),
        ('artifacts/engine-functional/R16/ui-resources-v2/run-vIlEKM/result.json', 5),
        ('artifacts/engine-functional/R16/ui-resource-host-v2/run-GMH9ns/result.json', 3),
        ('artifacts/engine-functional/R16/public-audio2-delivery/run-1MGlPW/result.json', 6),
        ('artifacts/engine-functional/R16/project10-ui-delivery/run-9TlHLS/result.json', 5),
    ]
    for path, count in paths:
        gate(path, count)
    return {'currentCases': sum(count for _, count in paths), 'receipts': [p for p, _ in paths],
            'scope': 'Original admission, parser, host and public delivery assertions. Not a refreshed full Player/Studio matrix.'}


def studio(path, count):
    receipt = read(path)
    gate(path, 2, receipt['status'])
    assert receipt['cases'][0]['status'] == 'PASS'
    raw_path = Path(receipt['cases'][0]['details']['receipt'])
    raw = read(raw_path)
    assert raw['status'] == 'PASS' and raw['cycles'] == count and raw['errors'] == []
    cycles = read(raw_path.parent / 'cycles.json')
    budgets = read(raw_path.parent / 'cycle-budgets.json')
    assert len(cycles) == len(budgets['measurements']) == count
    assert budgets['postCycleGrowthBudgetMiB'] == 32 and budgets['closeBudgetMs'] == 2000
    warm = cycles[0]['afterCloseTree']
    growth = []
    processes = []
    initial = {(p['pid'], p['birthFileTime100ns']): p for p in warm['processes']}
    for i, c in enumerate(cycles):
        assert c['cycle'] == i and c['completedFrames'] == len(c['frames']) == 120
        assert len({f['captureSha256'] for f in c['frames']}) == 120
        assert c['committedTicks'] == c['lastTick'] - c['firstTick'] >= 120
        tree = c['afterCloseTree']
        assert (tree['rootPid'], tree['rootBirth']) == (warm['rootPid'], warm['rootBirth'])
        assert all(p['status'] == 'MEASURED' for p in tree['processes'])
        assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
        assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == (i + 1) * 32
        assert c['audioClosed']['contexts'] == [] and c['audioClosed']['liveCursors'] == 0
        growth.append((tree['rssBytes'] - warm['rssBytes']) / 1048576)
        assert budgets['measurements'][i]['growthMiB'] == growth[-1]
        assert budgets['measurements'][i]['closeMs'] == c['closeMs']
        roles = {p['pid']: p for p in c['afterClose']}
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
    old = read('artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/run-CPBI1P/result.json')
    assert old['status'] == 'FAIL' and old['cases'][1]['status'] == 'FAIL'
    process_path = OUT / f'process-growth-{count}.json'
    process_path.write_text(json.dumps(processes, indent=2) + '\n', encoding='utf-8')
    bind(process_path)
    return {'receipt': path, 'status': receipt['status'], 'cycles': count, 'completedFrames': count * 120,
            'committedTicks': sum(c['committedTicks'] for c in cycles), 'audioCursorPairs': count * 32,
            'growthMiB': growth, 'maximumGrowthMiB': max(growth),
            'maximumCloseMs': max(c['closeMs'] for c in cycles), 'budgetPass': passed,
            'firstOverBudgetCycle': next((i + 1 for i, g in enumerate(growth) if g > 32), None),
            'processGrowth': str(process_path),
            'scope': 'All original boundaries; no budget changes, forced GC or exclusions. Six-cycle diagnostic and designated first 30-cycle repetition remain separate. Prior long FAIL retained; no 30x3 acceptance or causal RSS benefit claim.'}


actions = [('preserved-baseline-and-current-allocation-work', baseline_and_candidate),
           ('current-original-integration-cases', integration),
           ('current-studio-diagnostic-and-preserved-long-failure', lambda: studio(sys.argv[1], 6))]
if len(sys.argv) > 2:
    actions.append(('current-original-thirty-cycle-first-repetition', lambda: studio(sys.argv[2], 30)))
for name, action in actions:
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': action()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': str(error), 'traceback': traceback.format_exc()})
bind(Path(__file__).resolve())
result = {'identity': 'r16-host-font-coverage-evidence/1',
          'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'bindings': bindings, 'qualification': 'NOT_RUN'}
target = OUT / 'result.json'
target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({k: result[k] for k in ['status', 'cases']}, ensure_ascii=False))
print(target)
sys.exit(0 if result['status'] == 'PASS' else 1)
