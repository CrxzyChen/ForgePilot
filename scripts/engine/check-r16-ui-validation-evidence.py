"""Bind the product allocation change, preserved failure and current regressions."""
from pathlib import Path
import hashlib
import json
import sys
import tempfile
import traceback

def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()

base = Path('artifacts/engine-functional/r16-ui-validation-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
report = {'identity': 'r16-ui-validation-evidence/1', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}

def bind(p):
    report['hashes'][str(p)] = sha(p)

def closure(p, snapshots=False):
    d = read(p)
    assert not d.get('changedInputs', []) and not d.get('skips', [])
    for q, h in (d['hashes'] | d.get('artifactHashes', {})).items():
        actual = Path(p).parent / d['sourceSnapshots'][q] if snapshots and q in d['sourceSnapshots'] else Path(q)
        assert sha(actual) == h, str(actual)
        bind(actual)
    bind(p)
    return d

try:
    baseline_path = Path('artifacts/engine-functional/R16/ui-validation-allocation/run-G3sk3U/result.json')
    candidate_path = Path('artifacts/engine-functional/R16/ui-validation-allocation/run-byG6I7/result.json')
    before = closure(baseline_path, True)
    after = closure(candidate_path)
    assert before['status'] == 'FAIL' and len(before['failures']) == 1
    assert after['status'] == 'PASS' and len(after['cases']) == 4
    assert [c['id'] for c in before['cases']] == [c['id'] for c in after['cases']]
    assert all(c['status'] == 'PASS' for c in before['cases'][:3])
    old_work = read(next(p for p in before['artifactHashes'] if p.endswith('validation-work.json')))
    new_work = read(next(p for p in after['artifactHashes'] if p.endswith('validation-work.json')))
    assert old_work == {'publications': 600, 'encodedBuffers': 2400, 'encodedBytes': 21984, 'bulkDescriptorMaps': 4800}
    assert new_work == {'publications': 600, 'encodedBuffers': 0, 'encodedBytes': 0, 'bulkDescriptorMaps': 0}
    original_test = (baseline_path.parent / before['sourceSnapshots']['scripts/engine/check-r16-ui-validation-allocation.ts']).read_text(encoding='utf8')
    current_test = Path('scripts/engine/check-r16-ui-validation-allocation.ts').read_text(encoding='utf8')
    current_test = '\n'.join(line for line in current_test.split('\n') if 'oxlint-disable-next-line' not in line)
    assert original_test == current_test, 'Baseline assertion changed beyond lint comments'
    report['cases'].append({'id': 'immutable-failed-baseline-and-identical-current-four-assertions', 'status': 'PASS',
                            'before': old_work, 'after': new_work, 'unicodeChecks': after['cases'][0]['details']['checked']})
    regressions = [
        ('ui-publication-v2', 'run-hWnJZj', 4), ('ui-session-current', 'run-4W1IoZ', 4),
        ('ui-host-v2', 'run-xklKD9', 5), ('ui-resources-v2', 'run-aqFrD5', 5),
        ('ui-resource-host-v2', 'run-nE2ECp', 3), ('public-audio2-delivery', 'run-GKVHoA', 6),
    ]
    for task, run, count in regressions:
        d = closure(Path(f'artifacts/engine-functional/R16/{task}/{run}/result.json'))
        assert d['status'] == 'PASS' and len(d['cases']) == count and not d['failures']
    report['cases'].append({'id': 'six-current-regression-gates-no-failures-or-skips', 'status': 'PASS', 'cases': 27})
    original = Path('scripts/engine/check-r16-ui-session-v2.ts').read_text(encoding='utf8')
    current = Path('scripts/engine/check-r16-ui-session-current.ts').read_text(encoding='utf8')
    marker = '      id: "real-process-deltas-focus-atomic-failures-and-thirty-reopens"'
    def body(s):
        return s[s.index(marker):s.index('  ],\n  [', s.index(marker))]
    assert body(original) == body(current), 'Original real-process/client assertions changed'
    failed = closure(Path('artifacts/engine-functional/R16/ui-session-v2/run-DoJk9h/result.json'))
    layout = closure(Path('artifacts/engine-functional/R16/ui-v2-layout/run-eflxNj/result.json'))
    assert failed['status'] == layout['status'] == 'FAIL'
    assert len(failed['failures']) == 3 and len(layout['failures']) == 1
    assert 'Missing expected exception' in layout['failures'][0]['error']
    catalog = 'studio/compiler/native-ui-catalog.ts'
    historical = read('artifacts/engine-functional/R16/public-audio2-delivery/run-PCtvbG/result.json')
    old_hash = next(h for p, h in historical['hashes'].items() if p.replace('\\', '/').endswith(catalog))
    assert sha(catalog) == old_hash
    bind(catalog)
    bind('artifacts/engine-functional/R16/public-audio2-delivery/run-PCtvbG/result.json')
    report['cases'].append({'id': 'historical-unavailable-selection-failure-preserved-and-current-session-bodies-identical',
                            'status': 'PASS', 'historicalSessionFailures': 3, 'historicalLayoutFailures': 1})
    browser_path, audit_path = map(Path, sys.argv[1:3])
    browser = closure(browser_path)
    audit = closure(audit_path)
    assert browser['cases'][0]['status'] == 'PASS'
    assert audit['status'] == 'PASS' and len(audit['cases']) == 7
    assert str(browser_path) in audit['hashes']
    budget = next(c['details'] for c in audit['cases'] if c['id'] == 'independent-original-first-warm-budget-verdict-preserved')
    assert browser['cases'][1]['status'] == ('PASS' if budget['memoryBudget'] == budget['closeBudget'] == 'PASS' else 'FAIL')
    report['cases'].append({'id': 'fresh-current-workbench-original-six-workloads-and-budget-verdict',
                            'status': 'PASS', 'budgets': budget})
    report['scope'] = ('Product validation work reduction, not retained-memory causation or formal R16 acceptance. '
                       'Unicode, malformed inputs, detached immutable values and current real session/host regressions pass. '
                       'Historical catalog-unavailable prerequisite remains failed; current admission is explicitly separate. '
                       'Browser budget verdict is preserved. Six cycles cannot replace30 cycles/three repetitions.')
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
bind(__file__)
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'path': str(out / 'result.json'), 'cases': report['cases'], 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
