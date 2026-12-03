"""Audit actual missing MCP replay cancellation against identical fixed actors."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
paths = {
    'fixtureFailure': 'artifacts/engine-functional/R17/P88-02-mcp-replay-retirement/run-u24nvW/result.json',
    'baseline': 'artifacts/engine-functional/R17/P88-02-mcp-replay-retirement/run-L7QKsA/result.json',
    'baselineProcess': 'artifacts/engine-functional/r17-mcp-output-native/run-g_2ykmt5/result.json',
    'current': 'artifacts/engine-functional/r17-mcp-output-native/run-j7fa2hfy/result.json',
    'tests': 'artifacts/engine-functional/r17-mcp-output-native/run-zgry8akj/result.json',
    'errors': 'artifacts/engine-functional/R17/P88-02-replay-error-return/run-xvGZSO/result.json',
    'static': 'artifacts/engine-functional/r17-mcp-replay-verification/run-ea74_ssc/result.json',
}


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def rows(p): return [json.loads(line) for line in Path(p).read_text(encoding='utf8').splitlines()]


data = {k: read(ROOT / p) for k, p in paths.items()}
for key in ['current', 'tests']:
    paths[key + 'Gate'] = data[key]['actorReceipt']; data[key + 'Gate'] = read(paths[key + 'Gate'])
old_server = ROOT / 'artifacts/engine-functional/r17-mcp-output-native/run-g_2ykmt5/engine-mcp-server-before.ts'
old_actor = ROOT / 'artifacts/engine-functional/r17-mcp-output-native/run-5l2ouznn/actor-before.mjs'
server = ROOT / 'studio/server/engine-mcp-server.ts'
for key, report in data.items():
    for p, h in report.get('hashes', {}).items():
        target = Path(p)
        if key in ['baseline', 'fixtureFailure'] and target.resolve() == server: target = old_server
        if key == 'fixtureFailure' and target.name == 'check-r17-mcp-replay-retirement.mjs': target = old_actor
        assert sha(target) == h, (key, p)
    for p, h in report.get('artifactHashes', {}).items(): assert sha(p) == h, p
fixed = server.read_text(encoding='utf8')
assert fixed.count("params.name === 'replay.run' ||") == 1
assert fixed.replace("      params.name === 'replay.run' ||\n", '').replace("registry.executeAsync('runtime.run_replay', args, { signal })", "registry.executeAsync('runtime.run_replay', args)") == old_server.read_text(encoding='utf8')
profile = ROOT / 'docs/testing/R17-MCP-REPLAY-RETIREMENT-v1.json'
current_dir = (ROOT / paths['current']).parent
baseline_dir = (ROOT / paths['baselineProcess']).parent
data['baselineObservation'] = read(baseline_dir / 'cancel-active-native-replay.json')
data['samples'] = rows(current_dir / 'samples.jsonl')
for case in data['currentGate']['cases']:
    assert case['details'] == read(current_dir / (case['id'] + '.json'))
    assert case['details']['nativeEvents'] == rows(current_dir / (case['id'] + '-native.jsonl'))
prepared_path = next(p for p in data['current']['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items(): assert sha(p) == h, p


def audit(d):
    baseline = d['baseline']
    assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 1 and len(baseline['cases']) == 3 and not baseline['changedInputs']
    assert baseline['cases'][0]['status'] == 'FAIL' and 'Cancelled replay persisted a report' in baseline['cases'][0]['error']
    assert all(c['status'] == 'PASS' for c in baseline['cases'][1:])
    b = d['baselineObservation']
    assert b['replyIds'] == [1, 2, 3] and 1 <= b['triggerExpectedTick'] < 3600
    assert any(r['path'] == 'replays/active.input.json' and r['tick'] == 3600 and r['status'] == 'completed' for r in b['reports'])
    assert b['code'] == 0 and not b['killed'] and b['sourceUnchanged']
    assert d['fixtureFailure']['status'] == 'FAIL' and len(d['fixtureFailure']['failures']) == 3
    assert all('NATIVE_REPLAY_DEFINITION_INVALID' in c['error'] for c in d['fixtureFailure']['cases'])
    for key, count in [('currentGate', 3), ('testsGate', 3), ('errors', 4)]:
        g = d[key]
        assert g['status'] == 'PASS' and len(g['cases']) == count and g['failures'] == g['skips'] == g['changedInputs'] == []
        assert all(c['status'] == 'PASS' for c in g['cases']) and g['qualification'] == 'NOT_RUN'
    assert [c['id'] for c in d['currentGate']['cases']] == read(profile)['cases']
    for i, case in enumerate(d['currentGate']['cases']):
        v = case['details']; pid = v['nativePid']
        assert v['code'] == (1 if i == 2 else 0) and v['signal'] is None and not v['killed']
        assert 1 <= v['triggerExpectedTick'] < 3600 and v['nativeClosed'] and v['sourceUnchanged'] and v['reportUnchanged']
        assert v['activeMutationQualification'] == v['cancellationPerformanceQualification'] == 'NOT_RUN'
        assert not any(r['path'] == 'replays/active.input.json' for r in v['reports'])
        assert any(e['event'] == 'advance' and e['pid'] == pid and e['expectedTick'] >= 1 and e['unixMs'] <= v['triggerAt'] for e in v['nativeEvents'])
        assert any(e['event'] == 'native-close' and e['pid'] == pid and e['unixMs'] >= v['triggerAt'] for e in v['nativeEvents'])
        assert not any(e['event'] == 'observer-error' for e in v['nativeEvents'])
        assert any(p['pid'] == pid and p['name'] == 'game-runtime.exe' for row in d['samples'] for p in row['sample']['observation']['processes'])
        if i == 0:
            assert v['replyIds'] == [1, 3] and v['reports'] == [dict(path='replays/recovery.input.json', status='completed', tick=1, comparison='NOT_RUN')]
            assert len([e for e in v['nativeEvents'] if e['event'] == 'native-close']) == 2
        elif i == 2:
            assert v['stdoutReadOnlyAfterExit'] and v['replyIds'] == [1]
            error = json.loads(v['stderr'])
            assert error['code'] == 'MCP_OUTPUT_BACKPRESSURE' and error['operationStatus'] == 'MAY_HAVE_COMPLETED' and error['retry'] == 'RECONCILE_FIRST'
    r = d['current']; owners = r['observedOwners']; admitted = set(r['roots'])
    assert len(admitted) == len(r['electronRootKeys']) == 3
    for key, root in r['roots'].items():
        assert key == f"{root['pid']}:{root['birth']}"
        assert root['beforeUnixMs'] - 1 <= (int(root['birth'])-116444736000000000)/10000 <= root['afterUnixMs'] + 1
    while True:
        added = {key for key, p in owners.items() if key not in admitted and any(owners[parent]['pid'] == p['parent'] and int(owners[parent]['birthFileTime100ns']) <= int(p['birthFileTime100ns']) for parent in admitted)}
        if not added: break
        admitted.update(added)
    assert admitted == set(r['productOwnerKeys'])
    assert r['coverage']['samples'] == len(d['samples']) and r['coverage']['unavailable'] == r['coverage']['late'] == []
    for row in d['samples']:
        assert row['sample']['status'] == 'MEASURED' and row['sample']['observation']['uncertainAncestry'] == []
        assert row['startedNs'] - row['dueNs'] <= 100_000_000
    for row in d['samples'][-5:]:
        assert all(f"{p['pid']}:{p['birthFileTime100ns']}" not in admitted for p in row['sample']['observation']['processes'])
    for label in ['current', 'tests']:
        r = d[label]
        assert r['status'] == 'PASS_SCOPED_DELIVERY' and not r['changedInputs'] and not r['formalAdmission']
        assert r['qualification'] == r['activeMutationQuiescence'] == r['observerEquivalence'] == r['retentionQualification'] == 'NOT_RUN'
        assert r['retirement']['consecutiveEmptySamples'] == 5 and r['retirement']['elapsedMs'] <= 15000
    assert all(c['exitCode'] == 0 for c in d['static']['checks'])


audit(data)
controls = []
mutations = {
    'lost-baseline-failure': lambda d: d['baseline'].update(status='PASS'),
    'completed-before-cancel': lambda d: d['currentGate']['cases'][0]['details'].update(triggerExpectedTick=3600),
    'cancelled-report-persisted': lambda d: d['currentGate']['cases'][0]['details']['reports'].append(dict(path='replays/active.input.json')),
    'original-result-returned': lambda d: d['currentGate']['cases'][0]['details']['replyIds'].append(2),
    'false-hash-qualification': lambda d: d['currentGate']['cases'][0]['details']['reports'][0].update(comparison='CHECKED'),
    'forced-kill': lambda d: d['currentGate']['cases'][2]['details'].update(killed=True),
    'unbound-creation': lambda d: next(iter(d['current']['roots'].values())).update(birth='1'),
    'retained-process': lambda d: d['samples'][-1]['sample']['observation']['processes'].append(copy.deepcopy(d['current']['observedOwners'][d['current']['productOwnerKeys'][0]])),
    'performance-overclaim': lambda d: d['currentGate']['cases'][0]['details'].update(cancellationPerformanceQualification='PASS'),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(data); mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
base = ROOT / 'artifacts/engine-functional/r17-mcp-replay-record'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
result = dict(identity='r17-mcp-replay-retirement/1', status='PASS_SCOPED_REPLAY_CANCELLATION', reports=paths, prepared=prepared_path,
              baseline='Cancel sent aroundTick735, ignored by MCP;3600tick completed report and reply persisted. Original2PASS1FAIL retained.',
              change='Only replay.run controller registration and signal forwarding; native replay service/rollback/runtime semantics unchanged.',
              actorPreservation='Baseline/current actor and assertions byte-identical. Earlier rejected fixture used wrong path; corrected to existing replays/*.input.json contract before true failure baseline. Original actor/raw failures retained.',
              checks=dict(replay=3, activeTestRegression=3, originalReplayErrorRegression=4, lint='PASS', targetedTypecheck='PASS'),
              coverage=data['current']['coverage'], retirement=data['current']['retirement'], observedProductOwners=len(data['current']['productOwnerKeys']), negativeControls=controls,
              qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48; R16 3/6; R17 0/6',
              limitations=['No active authoring mutation or rollback proof', 'No2second cancellation performance qualification', 'No observer equivalence or complete sub100ms process coverage', 'No media/memory/full installed distribution qualification', 'No native binary rebuild qualification'],
              hashes={str(ROOT / p): sha(ROOT / p) for p in [*paths.values(), str(Path(__file__).resolve()), str(old_server), str(old_actor), str(profile), prepared_path]})
target = out / 'record.json'; target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), checks=10, negativeControls=len(controls))))
