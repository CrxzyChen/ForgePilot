"""Verify unchanged original actors and their current raw results; no round admission."""
import copy
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile


def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


ROOT = Path('artifacts/engine-functional/R17')
RUNS = [
    ('selectedSourceAdmission', 'selected-source-admission', 'run-DMYb3O', 'run-lUkmvr', 'check-r17-selected-source-admission.ts', 10),
    ('controlTickSeparation', 'P88-01-control-tick-separation', 'run-Yq5Eck', 'run-AfofTA', 'check-r17-control-tick-separation-v3.ts', 2),
    ('nativeInputLog', 'P88-02-native-input-log', 'run-pWygDP', 'run-TPn4RV', 'check-r17-native-input-log-v2.ts', 5),
    ('nativeReplay', 'P88-02-native-source-replay', 'run-NRajbm', 'run-FKYBc2', 'check-r17-native-source-replay.ts', 3),
]
selection_path = None
if len(sys.argv) > 1:
    assert len(sys.argv) == 2, 'Pass one versioned current-run selection JSON'
    selection_path = Path(sys.argv[1])
    selection = read(selection_path)
    assert selection['identity'] == 'r17-original-case-current-runs/1'
    assert set(selection['runs']) == {row[0] for row in RUNS}
    assert all(isinstance(value, str) and re.fullmatch(r'run-[A-Za-z0-9_-]+', value)
               for value in selection['runs'].values())
    # Only select new raw results. Historical actors, identities, counts and
    # every independent raw assertion below remain the same.
    RUNS = [(name, task, old, selection['runs'][name], actor, count)
            for name, task, old, _new, actor, count in RUNS]
bindings = {str(Path(__file__).resolve()): sha(__file__)}
if selection_path is not None:
    bindings[str(selection_path.resolve())] = sha(selection_path)
reports, receipts = {}, {}


def verify_gate(report, historical, actor, count):
    assert report['status'] == 'PASS'
    assert report['failures'] == report['skips'] == report['changedInputs'] == []
    assert len(report['cases']) == count
    assert [c['id'] for c in report['cases']] == [c['id'] for c in historical['cases']]
    assert all(c['status'] == 'PASS' for c in report['cases'])
    assert report['hashes'][actor] == historical['hashes'][actor] == sha(actor)


for name, task, old, new, filename, count in RUNS:
    old_path, new_path = ROOT / task / old / 'result.json', ROOT / task / new / 'result.json'
    historical, report = read(old_path), read(new_path)
    actor = 'scripts/engine/' + filename
    verify_gate(report, historical, actor, count)
    for p, h in {**report['hashes'], **report['artifactHashes']}.items():
        assert sha(p) == h, p
        if p in bindings:
            assert bindings[p] == h, p
        bindings[p] = h
    bindings[str(old_path)], bindings[str(new_path)] = sha(old_path), sha(new_path)
    reports[name] = report
    receipts[name] = dict(receipt=str(new_path).replace('\\', '/'), receiptSha256=sha(new_path),
                          historicalReceipt=str(old_path).replace('\\', '/'), historicalSha256=sha(old_path),
                          actor=actor, actorSha256=sha(actor), unchangedOriginalCases=count)


def artifact(name, suffix):
    paths = [p for p in reports[name]['artifactHashes'] if p.endswith(suffix)]
    assert len(paths) == 1
    return read(paths[0])


admission = artifact('selectedSourceAdmission', 'observations.json')
assert len(admission) == 10
for row in admission:
    assert row['before'] == row['after']
    assert row['humanError']['code'] and row['aiError']['code']


def verify_ticks(samples):
    assert len(samples) == 216
    for preset in ['2d', '3d', 'mixed']:
        groups = [[s['receipt'] for s in samples if s['preset'] == preset and s['actor'] == actor] for actor in range(3)]
        assert all(len(g) == 24 for g in groups)
        for group in groups:
            for i, receipt in enumerate(group):
                assert receipt['failure'] is None
                assert (receipt['sequence'], receipt['start_tick'], receipt['next_tick']) == (i, i, i + 1)
                assert receipt['revision'] == group[0]['revision']
                assert receipt['work']['module_compilations'] == 1
                assert receipt['world_work']['full_world_snapshots'] == group[0]['world_work']['full_world_snapshots']
        assert [r['ticks'] for r in groups[0]] == [r['ticks'] for r in groups[1]] == [r['ticks'] for r in groups[2]]


samples = artifact('controlTickSeparation', 'raw-samples.json')
verify_ticks(samples)
recording = artifact('nativeInputLog', 'observations.json')
assert len(recording) == 13
for row in recording[:3]:
    assert row['human']['inputLogId'] == row['ai']['inputLogId']
    assert row['humanReplay']['hashes'] == row['aiReplay']['hashes']
    assert len(row['humanReplay']['hashes']) == 24
    assert row['humanReplay']['passed'] is False
    assert row['recipe']['recipe']['ticks'] == 24
    assert [i['tick'] for i in row['recipe']['recipe']['inputs']] == list(range(1, 24))
overflow = recording[-1]
assert overflow['actualOverflow']['tick'] == 3601
assert overflow['actualOverflow']['nativeInputRecording']['reason'] == 'TICK_LIMIT'
assert overflow['actualOverflow']['nativeInputRecording']['inputs'] == 0
assert overflow['afterOverflowSimulationContinues'] == 3602
assert overflow['failedSession']['status'] == 'failed' and overflow['failedExportRejected']
for row in recording[9:12]:
    assert row['recording'] == 'DISABLED' and row['completeInputHistoryRetained'] == 0

negatives = []


def rejected(name, check):
    try:
        check()
    except AssertionError:
        negatives.append(name)
    else:
        raise AssertionError('Accepted corrupted evidence: ' + name)


original = reports['nativeInputLog']
historical = read(ROOT / 'P88-02-native-input-log/run-pWygDP/result.json')
actor = 'scripts/engine/check-r17-native-input-log-v2.ts'
for name in ['missing-fifth-case', 'renamed-original-case', 'hidden-failure', 'hidden-skip', 'changed-source', 'different-actor']:
    mutated = copy.deepcopy(original)
    if name == 'missing-fifth-case':
        mutated['cases'].pop()
    elif name == 'renamed-original-case':
        mutated['cases'][-1]['id'] = 'replacement'
    elif name == 'hidden-failure':
        mutated['cases'][-1]['status'] = 'FAIL'
    elif name == 'hidden-skip':
        mutated['skips'] = ['required-original-case']
    elif name == 'changed-source':
        mutated['changedInputs'] = ['source.ts']
    else:
        mutated['hashes'][actor] = '0' * 64
    rejected(name, lambda: verify_gate(mutated, historical, actor, 5))
mutated = copy.deepcopy(samples)
mutated[1]['receipt']['ticks'] = []
rejected('observer-state-divergence', lambda: verify_ticks(mutated))
mutated = copy.deepcopy(samples)
mutated[3]['receipt']['world_work']['full_world_snapshots'] += 1
rejected('recurring-full-world-snapshot', lambda: verify_ticks(mutated))

parent = Path('artifacts/engine-functional/r17-original-case-refresh')
parent.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
result = dict(identity='r17-original-case-refresh/1', status='RECORDED', receipts=receipts,
              unchangedOriginalChecks=20, failures=[], skips=[], negativeControls=negatives,
              sourceApplicability='Current recorded TS and actual executable bytes verified. Native source inventory is not a fresh Cargo build attestation; no GPU/window/device qualification.',
              scope='Original source/4 selected-source and Tick checks; original source/5 recording and replay checks. Fixture versions and case identities retained.',
              rawVerification=dict(selectedRejections=10, tickReceipts=216, exactTickStateComparisons=144,
                                   inputLogPresets=3, liveOverflowTick=3601, continuedTick=3602),
              bindings=bindings, qualification='NOT_RUN', formalAdmission=False)
path = out / 'record.json'
path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(path=str(path), sha256=sha(path), checks=20, negativeControls=len(negatives), bindings=len(bindings))))
