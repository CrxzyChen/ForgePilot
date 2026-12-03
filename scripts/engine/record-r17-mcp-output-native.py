"""Audit exact native-output cases and sampled ownership; preserve observer failure."""
import ast
import copy
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CURRENT = ROOT / 'artifacts/engine-functional/r17-mcp-output-native/run-lc6h75z7/result.json'
FAILED = ROOT / 'artifacts/engine-functional/r17-mcp-output-native/run-hhy591j4/result.json'
PROFILE = ROOT / 'docs/testing/R17-MCP-OUTPUT-NATIVE-v1.json'


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()


current, failed, profile = read(CURRENT), read(FAILED), read(PROFILE)
gate = read(current['actorReceipt'])
old_gate_path = ROOT / 'artifacts/engine-functional/R17/P88-02-mcp-output-native/run-wl5KgW/result.json'
old_gate = read(old_gate_path)
for report in [current, gate, failed, old_gate]:
    for p, h in report['hashes'].items():
        target = Path(p)
        if report is failed and target.name == 'measure-r17-mcp-output-native.py': target = FAILED.parent / 'observer-original.py'
        if report in [failed, old_gate] and target.name == 'check-r17-mcp-output-native.mjs': target = FAILED.parent / 'actor-original.mjs'
        assert sha(target) == h, p
    for p, h in report.get('artifactHashes', {}).items(): assert sha(p) == h, p
assert failed['status'] == 'FAIL' and 'Owned descendants remain' in failed['error']
assert old_gate['status'] == 'PASS' and len(old_gate['cases']) == 3 and old_gate['failures'] == []
actor_old = (FAILED.parent / 'actor-original.mjs').read_text(encoding='utf8')
assert actor_old.replace('mkdirSync, ', '') == (ROOT / 'scripts/engine/check-r17-mcp-output-native.mjs').read_text(encoding='utf8')
samples = [json.loads(line) for line in (CURRENT.parent / 'samples.jsonl').read_text(encoding='utf8').splitlines()]
events = [json.loads(line) for line in (CURRENT.parent / 'process-events.jsonl').read_text(encoding='utf8').splitlines()]
prepared_path = next(p for p in current['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items(): assert sha(p) == h, p


def audit(data):
    r, g, rows, events = data['current'], data['gate'], data['samples'], data['events']
    assert r['status'] == 'PASS_SCOPED_DELIVERY' and not r['changedInputs']
    assert r['qualification'] == g['qualification'] == 'NOT_RUN' and not r['formalAdmission']
    assert r['activeMutationQuiescence'] == r['observerEquivalence'] == r['retentionQualification'] == 'NOT_RUN'
    assert g['status'] == 'PASS' and g['failures'] == g['skips'] == g['changedInputs'] == []
    assert [c['id'] for c in g['cases']] == profile['cases'] and all(c['status'] == 'PASS' for c in g['cases'])
    normal, responsive, terminal = [c['details'] for c in g['cases']]
    for c in [normal, responsive, terminal]: assert not c['killed'] and c['sourceUnchanged'] and c['reportUnchanged']
    assert normal['exactReports'] == 8 and normal['exit'] == 0
    assert responsive['exit'] == 0 and responsive['pingSubmittedWhileBlocked'] and responsive['reportPending'] and responsive['repliesAfterDrain'] == 2
    before = responsive['beforeDrain']
    assert any(e['event'] == 'submit' and e.get('id') == 3 and e['owner'] == 'fd1-write-stream' for e in before)
    assert not any(e['event'] == 'callback' and e.get('id') == 2 for e in before)
    assert terminal['code'] == 1 and terminal['signal'] is None and terminal['stdoutReadOnlyAfterExit'] and terminal['freshReadExact']
    assert len(terminal['diagnostics']) == 1
    d = terminal['diagnostics'][0]
    assert d['code'] == 'MCP_OUTPUT_BACKPRESSURE' and d['operationStatus'] == 'MAY_HAVE_COMPLETED' and d['retry'] == 'RECONCILE_FIRST'
    assert len(r['roots']) == len(r['electronRootKeys']) == 4
    assert sorted(e['label'] for e in events if e['kind'] == 'mcp-spawn') == ['ordinary', 'recovery', 'responsive', 'terminal']
    assert sorted(e['code'] for e in events if e['kind'] == 'mcp-exit') == [0, 0, 0, 1]
    admitted = set()
    for key, root in r['roots'].items():
        assert key == f"{root['pid']}:{root['birth']}"
        creation = (int(root['birth']) - 116444736000000000) / 10000
        assert root['beforeUnixMs'] - 1 <= creation <= root['afterUnixMs'] + 1
        matches = [p for row in rows for p in row['sample']['observation']['processes'] if p['pid'] == root['pid'] and p['birthFileTime100ns'] == root['birth']]
        assert matches and all(p['name'] == 'aigame-mcp.exe' for p in matches)
        admitted.add(key)
    # Independently rebuild the full observed descendant closure, no name filter.
    owners = r['observedOwners']
    while True:
        added = {key for key, p in owners.items() if key not in admitted and any(
            owners[parent]['pid'] == p['parent'] and int(owners[parent]['birthFileTime100ns']) <= int(p['birthFileTime100ns']) for parent in admitted)}
        if not added: break
        admitted.update(added)
    assert admitted == set(r['productOwnerKeys']) and set(owners) - admitted == set(r['harnessOwnerKeys'])
    for key, root in r['roots'].items():
        assert any(p['parent'] == root['pid'] and p['name'] == 'electron.exe' and f"{p['pid']}:{p['birthFileTime100ns']}" in admitted for p in owners.values())
    assert r['coverage']['samples'] == len(rows) and r['coverage']['status'] == 'COMPLETE_SAMPLED_WINDOW'
    assert r['coverage']['unavailable'] == r['coverage']['late'] == []
    for row in rows:
        assert row['sample']['status'] == 'MEASURED'
        assert row['startedNs'] - row['dueNs'] <= profile['processSamplingMs'] * 1_000_000
        assert row['sample']['observation']['uncertainAncestry'] == []
    for row in rows[-5:]:
        assert all(f"{p['pid']}:{p['birthFileTime100ns']}" not in admitted for p in row['sample']['observation']['processes'])
    assert r['retirement']['consecutiveEmptySamples'] == 5 and r['retirement']['elapsedMs'] <= profile['retirementObservationMs']


data = dict(current=current, gate=gate, samples=samples, events=events)
audit(data)
controls = []
mutations = {
    'missing-case': lambda d: d['gate']['cases'].pop(),
    'skip': lambda d: d['gate']['skips'].append('unread-pipe'),
    'forced-termination': lambda d: d['gate']['cases'][2]['details'].update(killed=True),
    'callback-before-drain': lambda d: d['gate']['cases'][1]['details']['beforeDrain'].append(dict(event='callback', id=2)),
    'lost-report': lambda d: d['gate']['cases'][0]['details'].update(exactReports=7),
    'wrong-creation': lambda d: next(iter(d['current']['roots'].values())).update(birth='1'),
    'missing-product-owner': lambda d: d['current']['productOwnerKeys'].pop(),
    'retained-product': lambda d: d['samples'][-1]['sample']['observation']['processes'].append(copy.deepcopy(d['current']['observedOwners'][d['current']['productOwnerKeys'][0]])),
    'quiescence-overclaim': lambda d: d['current'].update(activeMutationQuiescence='PASS'),
    'qualification-overclaim': lambda d: d['current'].update(qualification='PASS'),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(data); mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError('Unrejected damage: ' + name)
parent = ROOT / 'artifacts/engine-functional/r17-mcp-output-native-record'; parent.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
checks = []
commands = [['node', 'node_modules/oxlint/bin/oxlint', 'scripts/engine/prepare-r17-mcp-output-native.mjs', 'scripts/engine/check-r17-mcp-output-native.mjs'],
            ['node', '--check', 'scripts/engine/prepare-r17-mcp-output-native.mjs'],
            ['node', '--check', 'scripts/engine/check-r17-mcp-output-native.mjs']]
for i, command in enumerate(commands):
    p = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW, timeout=30)
    (out / f'check-{i}.txt').write_text(p.stdout + p.stderr, encoding='utf8')
    checks.append(dict(command=command, exitCode=p.returncode)); assert p.returncode == 0
for p in [Path(__file__), ROOT / 'scripts/engine/measure-r17-mcp-output-native.py']: ast.parse(p.read_text(encoding='utf8'))
record = dict(identity=profile['identity'], status='PASS_SCOPED_DELIVERY', actorReceipt=current['actorReceipt'], processReceipt=str(CURRENT), preservedObserverFailure=str(FAILED),
              frozenProfile=str(PROFILE), ownershipProfile='docs/testing/R17-MCP-OUTPUT-NATIVE-OWNERSHIP-v2.json', prepared=prepared_path,
              cases=profile['cases'], functionalPassed=3, observedProductOwners=len(current['productOwnerKeys']), retirement=current['retirement'], coverage=current['coverage'],
              fatalToLauncherExitMs=gate['cases'][2]['details']['fatalToExitMs'], negativeControls=controls, checks=checks,
              qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48; R16 3/6; R17 0/6',
              limitations=profile['limitations'], observerCorrection='Harness conhost was misclassified in v1; v2 uses exact launcher ancestry, without executable-name exclusion. Original failed record and actor/observer snapshots retained.',
              actorEdit='Only unused mkdirSync import removed; all original functional assertions retained.',
              hashes={str(p): sha(p) for p in [Path(__file__).resolve(), CURRENT, FAILED, PROFILE, Path(current['actorReceipt']), old_gate_path, Path(prepared_path), ROOT / 'docs/testing/R17-MCP-OUTPUT-NATIVE-OWNERSHIP-v2.json', FAILED.parent/'observer-original.py', FAILED.parent/'actor-original.mjs']})
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), functionalPassed=3, negativeControls=len(controls)), ensure_ascii=False))
