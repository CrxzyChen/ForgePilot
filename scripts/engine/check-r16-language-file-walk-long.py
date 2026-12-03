"""Retain current original lifecycle failures and independently check its raw boundaries."""
from pathlib import Path
import hashlib, json, sys, tempfile

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='long-evidence-', dir=ROOT / 'artifacts/engine-functional/r16-language-file-walk'))
bindings = {}

def bind(p, h=None):
    p = ROOT / p
    with p.open('rb') as f:
        value = hashlib.file_digest(f, 'sha256').hexdigest()
    assert h is None or h == value, str(p)
    bindings[str(p)] = value
    return p

def read(p):
    return json.loads(bind(p).read_text(encoding='utf8'))

receipt = sys.argv[1]; gate = read(receipt)
assert len(gate['cases']) == 2 and gate['cases'][0]['status'] == 'PASS'
assert gate['changedInputs'] == gate['skips'] == []
for p, h in (gate['hashes'] | gate['artifactHashes']).items():
    bind(p, h)
raw = Path(gate['cases'][0]['details']['receipt']).parent
cycles = read(raw / 'cycles.json'); assert len(cycles) == 30
result = read(raw / 'workbench-result.json')
assert result['status'] == 'PASS' and result['cycles'] == 30 and result['errors'] == []
assert not [e for e in result['consoleErrors'] if e['level'] >= 3]
warm = cycles[0]['afterCloseTree']; growth = []; ticks = 0
identity = lambda p: (p['pid'], p['birthFileTime100ns'])
warm_processes = {identity(p): p for p in warm['processes']}
for i, c in enumerate(cycles):
    assert c['cycle'] == i and c['completedFrames'] == len(c['frames']) == 120
    assert len({f['captureSha256'] for f in c['frames']}) == 120
    assert c['lastTick'] - c['firstTick'] == c['committedTicks'] >= 120
    ticks += c['committedTicks']
    assert c['audioReady']['liveCursors'] == 32
    assert c['audioClosed']['liveCursors'] == 0 and c['audioClosed']['contexts'] == []
    assert c['audioClosed']['starts'] == c['audioClosed']['stops'] == 32 * (i + 1)
    assert c['retiredObserver'] == {'width': 0, 'height': 0}
    t = c['afterCloseTree']
    assert t['status'] == 'MEASURED' and (t['rootPid'], t['rootBirth']) == (warm['rootPid'], warm['rootBirth'])
    assert t['rssBytes'] == sum(p['rssBytes'] for p in t['processes'])
    assert set(warm_processes) == {identity(p) for p in t['processes']}
    for p in t['processes']:
        assert p['status'] == 'MEASURED'
        metrics = [m for m in c['afterClose'] if m['pid'] == p['pid']]; assert len(metrics) == 1
        assert abs((int(p['birthFileTime100ns']) - 116444736000000000) / 10000 - metrics[0]['creationTime']) < 0.01
    assert all(identity(p) not in {identity(q) for q in t['processes']} for p in c['beforeCloseTree']['processes'] if p['name'].lower() in ['game-runtime.exe', 'ui-runtime-v2.exe'])
    growth.append((t['rssBytes'] - warm['rssBytes']) / 1048576)
rss_ok = all(v <= 32 for v in growth); close_ok = all(c['closeMs'] <= 2000 for c in cycles)
assert (gate['cases'][1]['status'] == 'PASS') == (rss_ok and close_ok)
roles = {}
for name, index in [('peak', growth.index(max(growth))), ('final', 29)]:
    c = cycles[index]; rows = []
    for p in c['afterCloseTree']['processes']:
        w = warm_processes[identity(p)]; m = next(m for m in c['afterClose'] if m['pid'] == p['pid'])
        rows.append({'role': m['type'] + (':' + m['serviceName'] if m.get('serviceName') else ''), 'pid': p['pid'], 'birth': p['birthFileTime100ns'], 'rssGrowthMiB': (p['rssBytes'] - w['rssBytes']) / 1048576, 'privateGrowthMiB': (p['privateBytes'] - w['privateBytes']) / 1048576})
    assert sum(r['rssGrowthMiB'] for r in rows) == growth[index]
    roles[name] = {'cycleIndex': index, 'roles': rows}
bind(__file__)
r = {'identity': 'r16-language-file-walk-long-evidence/1', 'status': 'PASS', 'originalGateStatus': gate['status'], 'receipt': receipt, 'cycles': 30, 'completedFrames': 3600, 'committedTicks': ticks, 'audioPairs': 960, 'rssPassed': rss_ok, 'closePassed': close_ok, 'peakGrowthMiB': max(growth), 'finalGrowthMiB': growth[-1], 'peakCycleIndex': growth.index(max(growth)), 'firstOverBudgetCycleIndex': next((i for i, v in enumerate(growth) if v > 32), None), 'overBudgetCycles': sum(v > 32 for v in growth), 'maximumCloseMs': max(c['closeMs'] for c in cycles), 'growthMiB': growth, 'roleAttribution': roles, 'hashes': bindings, 'qualification': 'NOT_RUN', 'limits': 'Audit PASS verifies original full-observer current-build workload and failures; it is not memory qualification. PID/birth-bound RSS role sums do not prove allocator or object leakage.'}
(OUT / 'result.json').write_text(json.dumps(r, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps({k: r[k] for k in ['originalGateStatus', 'peakGrowthMiB', 'finalGrowthMiB', 'committedTicks', 'overBudgetCycles']} | {'output': str(OUT / 'result.json')}))
