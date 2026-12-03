"""Recheck recorded birth ordering without relabelling historical RSS acceptance."""
import hashlib
import json
from pathlib import Path
import tempfile
import traceback
import sys

base = Path('artifacts/engine-functional/r16-cycle-process-ancestry')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-cycle-process-ancestry/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'scope': 'Recorded creation-time ordering and RSS accounting only. Historical v1 snapshots remain v1, not retroactively atomic/birth-validated. Original budget and incomplete-cycle failures remain failures.',
          'cases': [], 'hashes': {}}
try:
    for name, expected in [('run-lnGe5j', 30), ('run-1wswPh', 30), ('run-lyJa8G', 30), ('run-pbGaYj', 30),
                           ('run-gp6wAe', 30), ('run-SjfuIW', 30), ('run-vM9BYV', 15)]:
        path = Path('artifacts/engine-functional/r16-ui-audio-workbench-lifecycle') / name / 'cycles.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        assert len(data) == expected and [c['cycle'] for c in data] == list(range(expected))
        report['hashes'][str(path)] = hashlib.sha256(path.read_bytes()).hexdigest()
        identity = None
        for cycle in data:
            for key in ['beforeCloseTree', 'afterCloseTree']:
                tree = cycle[key]
                assert tree['status'] == 'MEASURED'
                actual = (tree['rootPid'], tree['rootBirth'])
                identity = identity or actual
                assert actual == identity
                by_pid = {r['pid']: r for r in tree['processes']}
                assert len(by_pid) == len(tree['processes']) and tree['rootPid'] in by_pid
                for row in by_pid.values():
                    assert row['status'] == 'MEASURED'
                    if row['pid'] != tree['rootPid']:
                        assert row['parent'] in by_pid
                        assert int(row['birthFileTime100ns']) >= int(by_pid[row['parent']]['birthFileTime100ns'])
                    if tree['version'] == 'owned-process-tree/2':
                        assert row['snapshotBirth'] == row['birthFileTime100ns']
                assert tree['rssBytes'] == sum(r['rssBytes'] for r in by_pid.values())
                assert tree['privateBytes'] == sum(r['privateBytes'] for r in by_pid.values())
        warm = data[0]['afterCloseTree']['rssBytes']
        growth = [(c['afterCloseTree']['rssBytes'] - warm) / 1048576 for c in data]
        assert max(growth) > 32
        report['cases'].append({'id': name, 'status': 'PASS', 'recordedCycles': len(data), 'trees': len(data) * 2,
                                'wrongAgeEdges': 0, 'maximumGrowthMiB': max(growth), 'lastGrowthMiB': growth[-1],
                                'over32MiBCycles': sum(g > 32 for g in growth), 'memoryBudget': 'FAIL',
                                'requested30Cycles': 'COMPLETE' if expected == 30 else 'INCOMPLETE'})
    gate_path = Path('artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/run-hMTg6O/result.json')
    gate = json.loads(gate_path.read_text(encoding='utf-8'))
    assert gate['status'] == 'FAIL' and len(gate['failures']) == 2 and not gate['changedInputs']
    assert 'Command failed: python' in gate['cases'][0]['error'] and '15 !== 30' in gate['cases'][1]['error']
    report['hashes'][str(gate_path)] = hashlib.sha256(gate_path.read_bytes()).hexdigest()
    report['hashes'][__file__] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
