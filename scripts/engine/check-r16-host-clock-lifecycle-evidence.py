"""Supplement the unchanged 30-cycle audit with clock retirement and PID attribution."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


gate_path, audit_path = map(Path, sys.argv[1:3])
gate, audit = read(gate_path), read(audit_path)
assert audit['status'] == 'PASS' and len(audit['cases']) == 5
assert all(c['status'] == 'PASS' for c in audit['cases'])
assert not gate['changedInputs'] and not gate['skips']
assert audit['hashes'][str(gate_path)] == sha(gate_path)
for receipt in [gate, audit]:
    for p, h in (receipt['hashes'] | receipt.get('artifactHashes', {})).items():
        assert sha(p) == h, p
root = Path(gate['cases'][0]['details']['receipt']).parent
cycles = read(root / 'cycles.json')
assert len(cycles) == 30
assert any(Path(p).name == 'studio-host-clock.exe' for p in gate['hashes'])
warm = cycles[0]['afterCloseTree']
key = lambda p: (p['pid'], p['birthFileTime100ns'])
baseline = {key(p): p for p in warm['processes']}
rows = []
for c in cycles:
    for field in ['beforeCloseTree', 'afterCloseTree']:
        assert not [p for p in c[field]['processes'] if p['name'] == 'studio-host-clock.exe']
    nodes = {key(p): p for p in c['afterCloseTree']['processes']}
    metrics = {p['pid']: p for p in c['afterClose']}
    changes = []
    for identity in sorted(baseline.keys() | nodes.keys()):
        before, after = baseline.get(identity), nodes.get(identity)
        p = after or before
        # Match the Electron observation to the OS birth, not a PID alone.
        metric = metrics.get(p['pid']) if after else None
        if metric:
            unix_ms = int(p['birthFileTime100ns']) / 10000 - 11644473600000
            assert abs(unix_ms - metric['creationTime']) < .02
        changes.append({
            'pid': identity[0], 'birth': identity[1], 'name': p['name'],
            'type': metric['type'] if metric else 'UNCLASSIFIED',
            'service': metric.get('serviceName') if metric else None,
            'presence': 'surviving' if before and after else 'new' if after else 'retired',
            'rssGrowthBytes': (after['rssBytes'] if after else 0) - (before['rssBytes'] if before else 0),
            'privateGrowthBytes': (after['privateBytes'] if after else 0) - (before['privateBytes'] if before else 0),
        })
    growth = c['afterCloseTree']['rssBytes'] - warm['rssBytes']
    assert sum(p['rssGrowthBytes'] for p in changes) == growth
    rows.append({'cycle': c['cycle'] + 1, 'growthMiB': growth / 1048576,
                 'overBudget': growth > 32 * 1048576, 'processes': changes})

base = Path('artifacts/engine-functional/r16-host-clock-lifecycle-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
attribution_path = out / 'process-attribution.json'
attribution_path.write_text(json.dumps(rows, indent=2), encoding='utf8')
peak = max(rows, key=lambda r: r['growthMiB'])
report = {
    'identity': 'r16-host-clock-lifecycle-evidence/1', 'status': 'PASS', 'qualification': 'NOT_RUN',
    'originalGateStatus': gate['status'], 'originalBudget': audit['cases'][-1]['details'],
    'cases': [
        {'id': 'unchanged-five-case-lifecycle-audit-and-current-source-closure', 'status': 'PASS'},
        {'id': 'hash-bound-clock-absent-after-pause-and-stop-all-thirty-cycles', 'status': 'PASS'},
        {'id': 'os-birth-bound-electron-process-attribution-and-exact-sums', 'status': 'PASS'},
    ],
    'peakCycle': peak, 'lastCycle': rows[-1],
    'allClosedProcessIdentitiesSurviveFromWarm': all(p['presence'] == 'surviving' for r in rows for p in r['processes']),
    'scope': 'Evidence audit only; preserves original RSS failure. The paused observation proves clock absence, not when it exited. GPU/Tab RSS attribution does not establish retained-object or cache causality. Debug runtime lifecycle is not Release steady frame/GPU qualification.',
    'hashes': {str(p): sha(p) for p in [Path(__file__), gate_path, audit_path, attribution_path]},
}
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'path': str(out / 'result.json'), **report}))
