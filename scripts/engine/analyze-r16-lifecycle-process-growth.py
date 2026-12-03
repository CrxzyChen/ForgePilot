"""Attribute each original post-close RSS delta by PID/birth and Electron role."""
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import sys


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


gate_path = Path(sys.argv[1]).resolve()
gate = json.loads(gate_path.read_text(encoding='utf8'))
assert gate['cases'][0]['status'] == 'PASS' and not gate['changedInputs']
bindings = {**gate['hashes'], **gate['artifactHashes']}
for path, digest in bindings.items():
    assert sha(path) == digest, path
root = Path(gate['cases'][0]['details']['receipt']).parent
cycles = json.loads((root / 'cycles.json').read_text(encoding='utf8'))
assert len(cycles) == 30


def processes(row):
    roles = {item['pid']: item['type'] for item in row['afterClose']}
    return {(item['pid'], item['birthFileTime100ns']): {**item, 'role': roles.get(item['pid'], item['name'])} for item in row['afterCloseTree']['processes']}


first = processes(cycles[0])
rows = []
for row in cycles:
    current = processes(row)
    by_role = defaultdict(int)
    identities = []
    for identity in first.keys() | current.keys():
        prior, now = first.get(identity), current.get(identity)
        if prior and now:
            assert prior['role'] == now['role']
        role = (now or prior)['role']
        delta = (now['rssBytes'] if now else 0) - (prior['rssBytes'] if prior else 0)
        by_role[role] += delta
        identities.append({'pid': identity[0], 'birth': identity[1], 'role': role, 'deltaBytes': delta, 'presence': 'surviving' if prior and now else 'new' if now else 'retired'})
    total = row['afterCloseTree']['rssBytes'] - cycles[0]['afterCloseTree']['rssBytes']
    assert sum(by_role.values()) == total
    rows.append({'cycle': row['cycle'] + 1, 'growthMiB': total / 1048576, 'byRoleMiB': {role: value / 1048576 for role, value in by_role.items()}, 'processes': identities})
peak = max(rows, key=lambda row: row['growthMiB'])
bindings[str(gate_path)] = sha(gate_path)
bindings[str(Path(__file__).resolve())] = sha(__file__)
report = {'identity': 'r16-lifecycle-process-growth/1', 'status': 'PASS', 'qualification': 'NOT_RUN', 'sourceGate': str(gate_path), 'peak': peak, 'final': rows[-1], 'rows': rows, 'limits': 'RSS deltas at original close boundaries, not heap retaining ownership or allocated-byte attribution. Single run does not establish statistical improvement over older revisions. Separate driver heap samples cannot be subtracted from these values.', 'bindings': bindings}
out = root / 'process-growth-analysis.json'
out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps({'output': str(out), 'peak': peak, 'final': rows[-1], 'bindings': len(bindings)}))
