"""Audit raw outcomes and actual source transactions before registering scoped support."""
import copy
import hashlib
import json
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
hashes = {}

def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def bind(path, expected=None):
    path = Path(path)
    if not path.is_absolute():
        path = ROOT / path
    key = str(path)
    if key not in hashes:
        hashes[key] = digest(path)
    if expected is not None:
        assert hashes[key] == expected, key
    return path

def read(path):
    return json.loads(bind(path).read_text(encoding='utf-8'))

def gate(path, count, status='PASS', historical=False):
    data = read(path)
    assert data['status'] == status and len(data['cases']) == count
    assert not data['skips'] and not data['changedInputs']
    assert all(c['status'] == status for c in data['cases'])
    for name, value in data['hashes'].items():
        snapshot = data.get('sourceSnapshots', {}).get(name)
        bind(Path(path).parent / snapshot if historical and snapshot else name, value)
    for name, value in data['artifactHashes'].items():
        bind(name, value)
    return data

base = ROOT / 'artifacts/engine-functional/r17-animation-clock-authoring'
baseline_path = 'artifacts/engine-functional/R17/animation-clock-authoring/run-hushEw/result.json'
direct_path = 'artifacts/engine-functional/R17/animation-clock-authoring/run-KyVIdC/result.json'
mcp_path = 'artifacts/engine-functional/R17/animation-clock-mcp/run-O8rJj7/result.json'
gui_path = 'artifacts/engine-functional/R17/animation-clock-workbench/run-TzkZ3S/result.json'
runtime_path = 'artifacts/engine-functional/R17/animation-clock-runtime-v2/run-CSY9pa/result.json'
failure_path = 'artifacts/engine-functional/R17/animation-clock-runtime/run-y3SsGt/result.json'
guard_path = 'artifacts/r10-architecture/P68-01/run-2T4pK5/result.json'
gate(baseline_path, 6, 'FAIL', historical=True)
gate(direct_path, 9)
gate(mcp_path, 3)
gui = gate(gui_path, 3)
gate(runtime_path, 3)
regression_path = 'artifacts/engine-functional/R17/component-expected-data/run-hbjXLz/result.json'
gate(regression_path, 12)
failure = gate(failure_path, 3, 'FAIL')
assert all('Expected 1..8 bounded input frames' in c['error'] for c in failure['cases'])
guard = read(guard_path)
assert guard['status'] == 'PASS' and len(guard['cases']) == 4
for name, value in guard['hashes'].items():
    bind(name, value)
prepared_path = base / 'prepared-ebFpSX/prepared.json'
prepared = read(prepared_path)
assert prepared['installed'] is False and prepared['activeClientReplaced'] is False
for group in ['sources', 'hashes', 'copied']:
    for name, value in prepared[group].items():
        bind(name, value)

invalid_count = 0
for preset in ['2d', '3d', 'mixed']:
    for kind in ['add', 'update']:
        old = read(base / 'baseline-AeIirg' / preset / kind / 'observations.json')
        new = read(base / 'checks-sneJb1' / preset / kind / 'observations.json')
        assert [r['data'] for r in old] == [r['data'] for r in new]
        for prior, current in zip(old, new):
            assert prior['outcome']['accepted'] is True
            assert prior['after'] != prior['before']
            assert prior['historyAfter'] == prior['historyBefore'] + 1
            assert current['outcome']['code'] == 'NATIVE_ANIMATION_CLOCK_INVALID'
            assert current['before'] == current['after']
            assert current['historyBefore'] == current['historyAfter'] == 0
            invalid_count += 1
    valid = read(base / 'checks-sneJb1' / preset / 'valid/observations.json')
    assert len(valid) == 3 and all(r['outcome']['accepted'] for r in valid)
    wire = read(base / 'mcp-2GnNMG' / preset / 'wire.json')
    assert wire['status'] == 0 and wire['before'] == wire['after']
    replies = {r['id']: r['result'] for r in map(json.loads, wire['stdout'].splitlines())}
    assert replies[1]['isError'] and replies[1]['structuredContent']['code'] == 'NATIVE_ANIMATION_CLOCK_INVALID'
    assert replies[2]['structuredContent']['status'] == 'awaitingApproval'
    proposals = list((base / 'mcp-2GnNMG' / preset / 'project/.aigame/local/changes').glob('*.json'))
    assert len(proposals) == 1
    proposal = read(proposals[0])
    assert proposal['status'] == 'awaitingApproval'
    assert proposal['approval'] is None and proposal['approvedFiles'] is None
    assert proposal['operations'][0]['input']['data'] == {'speedDenominator': 4, 'speedNumerator': 3}

observations = read(next(p for p in gui['artifactHashes'] if p.endswith('observations.json')))
def clock(scene):
    obj = next(o for o in scene['objects'] if o['id'] == 'fixture:animation')
    return next(c for c in obj['components'] if c['id'] == 'fixture:clock')['data']

for row in observations:
    assert row['status'] == 'PASS' and row['reopened']
    assert row['applicationExit'] == {'code': 0, 'signal': None}
    assert row['finalRuntime']['status'] == 'stopped' and row['finalRuntime']['tick'] == 0
    assert 'speedDenominator' in row['rejection']
    root = Path(row['root'])
    entries = read(root / '.aigame/local/workspace-history.json')['entries']
    assert len(entries) == 3 and len({e['id'] for e in entries}) == 3
    for entry, (field, value) in zip(entries, [('speedDenominator', 4), ('speedNumerator', 3), ('positionTick', 0.5)]):
        assert entry['label'] == 'scene.component.update'
        assert len(entry['before']) == len(entry['after']) == 1
        assert entry['before'][0]['path'] == entry['after'][0]['path'] == 'scenes/main.game.json'
        before = json.loads(entry['before'][0]['content'])
        after = json.loads(entry['after'][0]['content'])
        expected = copy.deepcopy(before)
        clock(expected)[field] = value
        assert after == expected
    assert read(root / 'scenes/main.game.json') == json.loads(entries[-1]['after'][0]['content'])
    runtime = read(base / 'runtime-74UBsa' / (row['id'] + '.json'))
    assert runtime['tick'] == 24 and len(runtime['advance']) == 3
    assert all(b['failure'] is None for b in runtime['advance'])
    observed = runtime['observed']
    assert observed['tick'] == 24 and observed['failed'] is False
    assert observed['components'][0]['component']['value'] == clock(after)

assert invalid_count == 60
for path in [__file__, 'docs/design/R17-ANIMATION-CLOCK-AUTHORING-v1.json', 'scripts/engine/prepare-r17-animation-clock-authoring.mjs']:
    bind(path)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = {
    'identity': 'r17-animation-clock-authoring-delivery/1',
    'status': 'SCOPED_CLOCK_AUTHORING_VERIFIED',
    'baseline': baseline_path, 'baselineIncorrectAdmissions': invalid_count,
    'direct': direct_path, 'directCases': 9, 'invalidUpdatesAndAddsRejected': 60,
    'mcp': mcp_path, 'mcpCases': 3,
    'workbench': gui_path, 'workbenchPresets': 3, 'verifiedSourceTransactions': 9,
    'runtime': runtime_path, 'runtimePresets': 3, 'ticksPerPreset': 24,
    'sourceConflictRegression': regression_path, 'sourceConflictRegressionCases': 12,
    'preservedHarnessFailure': failure_path,
    'harnessCorrection': 'Original single 24-frame call rejected by existing 1..8 limit; v2 preserves all frames and uses three batches of eight. No product limit changed.',
    'auditCorrection': 'First audit used the parent of the repository root and stopped with FileNotFoundError (137553). Corrected root resolution; no evidence or product assertion changed.',
    'prepared': str(prepared_path), 'dependencyGuard': guard_path,
    'checks': {'tsc': {'exit': 0, 'toolChunk': '0ae072'}, 'productionLint': {'exit': 0, 'toolChunk': '763179'}},
    'limits': 'Scalar/structural clock candidate admission only; source binding and catalog references still admitted by compiler/runtime. No skeletal rendering, actual AI conversation, material/navigation journey or performance qualification claim.',
    'qualification': 'NOT_RUN', 'formalAdmission': False, 'hashes': hashes,
}
path = out / 'record.json'
path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'path': str(path), 'sha256': digest(path), 'bindings': len(hashes), 'status': record['status']}))
