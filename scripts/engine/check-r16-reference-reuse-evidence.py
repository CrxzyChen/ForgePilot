"""Bind click reuse to current product behavior and preserve lifecycle budgets."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='evidence-', dir=ROOT/'artifacts/engine-functional/r16-reference-reuse'))
bindings = {}
cases = []


def bind(path, expected=None):
    path = ROOT / path
    with path.open('rb') as stream:
        sha = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or sha == expected, str(path)
    bindings[str(path)] = sha
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))


def gate(path, count, historical=False):
    g = read(path)
    assert len(g['cases']) == count and g['changedInputs'] == g['skips'] == []
    assert g['failures'] == [c for c in g['cases'] if c['status'] == 'FAIL']
    for source, sha in g['hashes'].items():
        actual = Path(path).parent / g['sourceSnapshots'][source] if historical else source
        bind(actual, sha)
    for source, sha in g['artifactHashes'].items():
        bind(source, sha)
    return g


def component():
    before = gate('artifacts/engine-functional/R16/reference-reuse/run-pHdp6E/result.json', 6)
    after = gate('artifacts/engine-functional/R16/reference-reuse/run-3bhcr4/result.json', 6)
    assert before['status'] == 'FAIL' and after['status'] == 'PASS'
    assert len(before['failures']) == 1 and '120 !== 0' in before['cases'][0]['error']
    assert before['hashes']['scripts/engine/check-r16-reference-reuse.ts'] == after['hashes']['scripts/engine/check-r16-reference-reuse.ts']
    for a, b in zip(before['cases'][1:], after['cases'][1:]):
        assert a == b
    assert after['cases'][0]['details']['queries'] == 30 and after['cases'][0]['details']['sourceParses'] == 0
    spec = read('docs/testing/R16-REFERENCE-REUSE.json')
    bind(spec['source'], spec['sha256'])
    for g, expected in [(before, 120), (after, 0)]:
        path = next(p for p in g['artifactHashes'] if p.endswith('parse-work.json'))
        assert read(path)['sourceParses'] == expected
    return {'queries':30, 'sourceParsesBefore':120, 'sourceParsesAfter':0, 'behaviorCases':5,
            'independentCallerValues':True, 'contentAndExistenceChecked':True,
            'scope':'Source parsing/index reuse only; current byte reads remain and no RSS claim.'}


def regression():
    g = gate('artifacts/engine-functional/R16/language-position-work/run-ml1RQW/result.json', 4)
    assert g['status'] == 'PASS'
    return {'originalCases':[c['id'] for c in g['cases']], 'status':'PASS'}


def lifecycle(path, count):
    g = gate(path, 2)
    assert g['cases'][0]['status'] == 'PASS'
    folder = Path(g['cases'][0]['details']['receipt']).parent
    rows = read(folder/'cycles.json')
    budget = read(folder/'cycle-budgets.json')
    assert len(rows) == count and budget['postCycleGrowthBudgetMiB'] == 32 and budget['closeBudgetMs'] == 2000
    growth = []
    warm = rows[0]['afterCloseTree']
    for i, row in enumerate(rows):
        assert row['cycle'] == i and row['completedFrames'] == len(row['frames']) == 120
        assert len({f['captureSha256'] for f in row['frames']}) == 120
        assert row['committedTicks'] == row['lastTick'] - row['firstTick'] >= 120
        assert row['audioClosed']['starts'] == row['audioClosed']['stops'] == (i+1)*32
        assert row['audioClosed']['contexts'] == [] and row['audioClosed']['liveCursors'] == 0
        tree = row['afterCloseTree']
        assert tree['status'] == 'MEASURED' and (tree['rootPid'], tree['rootBirth']) == (warm['rootPid'], warm['rootBirth'])
        assert tree['rssBytes'] == sum(p['rssBytes'] for p in tree['processes'])
        growth.append((tree['rssBytes'] - warm['rssBytes'])/1048576)
        assert budget['measurements'][i]['growthMiB'] == growth[-1]
        assert budget['measurements'][i]['closeMs'] == row['closeMs']
    passed = max(growth) <= 32 and max(r['closeMs'] for r in rows) <= 2000
    assert (g['status'] == 'PASS') == passed
    # OS RSS owns totals; Electron metrics supply only a birth-checked role label.
    def roles(row):
        labels = {p['pid']: p for p in row['afterClose']}
        totals = {}
        for process in row['afterCloseTree']['processes']:
            label = labels.get(process['pid'])
            if label:
                unix_ms = int(process['birthFileTime100ns']) / 10000 - 11644473600000
                assert abs(unix_ms - label['creationTime']) < 2
                role = label['type'] + (':' + label['serviceName'] if label.get('serviceName') else '')
            else:
                role = 'unmapped:' + process['name']
            totals[role] = totals.get(role, 0) + process['rssBytes']
        assert sum(totals.values()) == row['afterCloseTree']['rssBytes']
        return totals
    initial_roles = roles(rows[0])
    stages = []
    for index in dict.fromkeys([0, growth.index(max(growth)), len(rows)-1]):
        current = roles(rows[index])
        delta = {key: (current.get(key, 0)-initial_roles.get(key, 0))/1048576
                 for key in sorted(current.keys() | initial_roles.keys())}
        assert abs(sum(delta.values()) - growth[index]) < 1e-9
        stages.append({'cycle': index+1, 'dpi': rows[index]['dpi'], 'growthMiB': growth[index],
                       'roleGrowthMiB': delta, 'mainHeap': rows[index]['afterCloseMain']})
    return {'receipt': path, 'status': g['status'], 'cycles': count, 'frames': count*120,
            'ticks': sum(r['committedTicks'] for r in rows), 'audioPairs': count*32,
            'growthMiB': growth, 'maxGrowthMiB': max(growth), 'maxCloseMs': max(r['closeMs'] for r in rows),
            'firstOverBudgetCycle': next((i+1 for i, v in enumerate(growth) if v > 32), None),
            'processRoleStages': stages,
            'attributionScope': 'Birth-checked process-role attribution only; V8 heap fields are not additive RSS or allocator causality.'}


actions = [('original-failure-current-reference-reuse-and-invalidations', component), ('original-position-search-regression', regression)]
if len(sys.argv) > 1:
    actions.append(('current-six-cycle-original-budgets', lambda: lifecycle(sys.argv[1], 6)))
if len(sys.argv) > 2:
    actions.append(('current-original-thirty-cycle-first-repetition', lambda: lifecycle(sys.argv[2], 30)))
for name, action in actions:
    try:
        cases.append({'id': name, 'status': 'PASS', 'details': action()})
    except Exception as error:
        cases.append({'id': name, 'status': 'FAIL', 'error': str(error), 'traceback': traceback.format_exc()})
bind(Path(__file__).resolve())
result = {'identity': 'r16-reference-reuse-evidence/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'bindings': bindings, 'qualification': 'NOT_RUN'}
(OUT/'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps({k: result[k] for k in ['status', 'cases']}, ensure_ascii=False))
print(OUT/'result.json')
sys.exit(0 if result['status'] == 'PASS' else 1)
