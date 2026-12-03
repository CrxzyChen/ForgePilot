"""Bind the real installed-font failure, minimal fix and active native retirement."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
paths = dict(
    baseline='artifacts/engine-functional/R17/P88-02-mcp-active-retirement/run-kWepf4/result.json',
    active='artifacts/engine-functional/r17-mcp-output-native/run-wccbiov4/result.json',
    output='artifacts/engine-functional/r17-mcp-output-native/run-hjyv486h/result.json',
    layout='artifacts/engine-functional/R17/P88-02-mcp-launch-font/run-0tzaGc/result.json',
    layoutInitial='artifacts/engine-functional/R17/P88-02-mcp-launch-font/run-MhbGuB/result.json',
    adapter='artifacts/engine-functional/R17/P88-01-native-launcher-adapter/run-SyZiO5/result.json',
    static='artifacts/engine-functional/r17-mcp-active-verification/run-al5u603s/result.json',
)


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def lines(p): return [json.loads(line) for line in Path(p).read_text(encoding='utf8').splitlines()]


reports = {k: read(ROOT / p) for k, p in paths.items()}
for label in ['active', 'output']:
    paths[label + 'Gate'] = reports[label]['actorReceipt']
    reports[label + 'Gate'] = read(paths[label + 'Gate'])
old_launch = ROOT / 'artifacts/engine-functional/r17-mcp-output-native/run-5m6d_0h2/engine-mcp-launch-before.ts'
old_layout = ROOT / 'artifacts/engine-functional/R17/P88-02-mcp-launch-font/run-MhbGuB/actor-before.ts'
for label, report in reports.items():
    for p, h in report.get('hashes', {}).items():
        target = Path(p)
        if label == 'baseline' and target.resolve() == ROOT / 'studio/electron/engine-mcp-launch.ts': target = old_launch
        if label == 'layoutInitial' and target.resolve() == ROOT / 'scripts/engine/check-r17-mcp-launch-font.ts': target = old_layout
        assert sha(target) == h, (label, p)
    for p, h in report.get('artifactHashes', {}).items(): assert sha(p) == h, p
addition = "      AIGAME_STUDIO_UI_FONT: join(\n        applicationRoot,\n        'third-party',\n        'ai-game-sans-sc',\n        'AIGameSansSC.ttf',\n      ),\n"
current_launch = (ROOT / 'studio/electron/engine-mcp-launch.ts').read_text(encoding='utf8')
assert current_launch.count(addition) == 1
assert current_launch.replace(addition, '') == old_launch.read_text(encoding='utf8')
prepared_path = next(p for p in reports['active']['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items(): assert sha(p) == h, p
active_dir = (ROOT / paths['active']).parent
reports['samples'] = lines(active_dir / 'samples.jsonl')
reports['events'] = lines(active_dir / 'process-events.jsonl')
for c in reports['activeGate']['cases']:
    assert c['details'] == read(active_dir / (c['id'] + '.json'))
    assert c['details']['nativeEvents'] == lines(active_dir / (c['id'] + '-native.jsonl'))


def audit(data):
    b = data['baseline']
    assert len(b['cases']) == len(b['failures']) == 3 and b['status'] == 'FAIL' and not b['changedInputs']
    assert all('NATIVE_UI_BACKEND_UNAVAILABLE' in c['error'] for c in b['cases'])
    assert data['layoutInitial']['status'] == 'FAIL' and len(data['layoutInitial']['failures']) == 1
    for label, count in [('activeGate', 3), ('outputGate', 3), ('layout', 3), ('adapter', 4)]:
        g = data[label]
        assert g['status'] == 'PASS' and len(g['cases']) == count and g['failures'] == g['skips'] == g['changedInputs'] == []
        assert all(c['status'] == 'PASS' for c in g['cases']) and g['qualification'] == 'NOT_RUN'
    expected = read(ROOT / 'docs/testing/R17-MCP-ACTIVE-RETIREMENT-v1.json')['cases']
    assert [c['id'] for c in data['activeGate']['cases']] == expected
    for i, c in enumerate(data['activeGate']['cases']):
        d = c['details']
        assert d['code'] == (1 if i == 2 else 0) and d['signal'] is None and not d['killed']
        assert 1 <= d['triggerExpectedTick'] < 3600 and d['nativeClosed']
        assert d['sourceUnchanged'] and d['reportUnchanged']
        assert d['activeMutationQualification'] == d['cancellationPerformanceQualification'] == 'NOT_RUN'
        assert not any(r['path'] == 'tests/active.test.json' for r in d['reports'])
        native = d['nativeEvents']; pid = d['nativePid']
        assert any(e['event'] == 'advance' and e['pid'] == pid and e['expectedTick'] >= 1 and e['unixMs'] <= d['triggerAt'] for e in native)
        assert any(e['event'] == 'native-close' and e['pid'] == pid and e['unixMs'] >= d['triggerAt'] for e in native)
        assert not any(e['event'] == 'observer-error' for e in native)
        assert any(p['pid'] == pid and p['name'] == 'game-runtime.exe' for row in data['samples'] for p in row['sample']['observation']['processes'])
        if i == 0:
            assert d['replyIds'] == [1, 3]
            assert len([r for r in d['reports'] if r['path'] == 'tests/recovery.test.json' and r['status'] == 'completed' and r['tick'] == 1]) == 1
            assert len([e for e in native if e['event'] == 'native-spawn']) == 2
            assert len([e for e in native if e['event'] == 'native-close']) == 2
        if i == 2:
            assert d['stdoutReadOnlyAfterExit'] and d['replyIds'] == [1]
            error = json.loads(d['stderr'])
            assert error['code'] == 'MCP_OUTPUT_BACKPRESSURE' and error['operationStatus'] == 'MAY_HAVE_COMPLETED' and error['retry'] == 'RECONCILE_FIRST'
    r = data['active']; owners = r['observedOwners']; admitted = set(r['roots'])
    assert len(admitted) == len(r['electronRootKeys']) == 3
    for key, root in r['roots'].items():
        assert key == f"{root['pid']}:{root['birth']}"
        assert root['beforeUnixMs'] - 1 <= (int(root['birth'])-116444736000000000)/10000 <= root['afterUnixMs'] + 1
    while True:
        added = {k for k, p in owners.items() if k not in admitted and any(owners[parent]['pid'] == p['parent'] and int(owners[parent]['birthFileTime100ns']) <= int(p['birthFileTime100ns']) for parent in admitted)}
        if not added: break
        admitted.update(added)
    assert admitted == set(r['productOwnerKeys'])
    assert r['coverage']['samples'] == len(data['samples']) and r['coverage']['unavailable'] == r['coverage']['late'] == []
    for row in data['samples']:
        assert row['sample']['status'] == 'MEASURED' and row['sample']['observation']['uncertainAncestry'] == []
        assert row['startedNs'] - row['dueNs'] <= 100_000_000
    for row in data['samples'][-5:]:
        assert all(f"{p['pid']}:{p['birthFileTime100ns']}" not in admitted for p in row['sample']['observation']['processes'])
    for label in ['active', 'output']:
        r = data[label]
        assert r['status'] == 'PASS_SCOPED_DELIVERY' and not r['changedInputs'] and not r['formalAdmission']
        assert r['qualification'] == r['activeMutationQuiescence'] == r['observerEquivalence'] == r['retentionQualification'] == 'NOT_RUN'
        assert r['retirement']['consecutiveEmptySamples'] == 5 and r['retirement']['elapsedMs'] <= 15000
    assert all(c['exitCode'] == 0 for c in data['static']['checks'])


audit(reports)
controls = []
mutations = {
    'completed-before-trigger': lambda d: d['activeGate']['cases'][0]['details'].update(triggerExpectedTick=3600),
    'false-cancel-report': lambda d: d['activeGate']['cases'][1]['details']['reports'].append(dict(path='tests/active.test.json')),
    'missing-native-close': lambda d: d['activeGate']['cases'][2]['details'].update(nativeClosed=False),
    'forced-kill': lambda d: d['activeGate']['cases'][2]['details'].update(killed=True),
    'lost-recovery': lambda d: d['activeGate']['cases'][0]['details'].update(replyIds=[1]),
    'unbound-birth': lambda d: next(iter(d['active']['roots'].values())).update(birth='1'),
    'retained-child': lambda d: d['samples'][-1]['sample']['observation']['processes'].append(copy.deepcopy(d['active']['observedOwners'][d['active']['productOwnerKeys'][0]])),
    'mutation-overclaim': lambda d: d['active'].update(activeMutationQuiescence='PASS'),
    'performance-overclaim': lambda d: d['activeGate']['cases'][0]['details'].update(cancellationPerformanceQualification='PASS'),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(reports); mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
base = ROOT / 'artifacts/engine-functional/r17-mcp-active-record'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = dict(identity='r17-mcp-active-retirement/1', status='PASS_SCOPED_NATIVE_TEST_RETIREMENT', reports=paths, prepared=prepared_path,
              productChange='Production engineMcpLaunch explicitly binds installed engine font. All other launch fields unchanged.',
              preservedFailures='Original3/3 native execution failures lacked installed UI font. Missing-font negative check first expected raw ENOENT but actual existing wrapper correctly rejected with structured NATIVE_UI_BACKEND_UNAVAILABLE; original actor/results retained.',
              checks=dict(active=3, outputRegression=3, layoutAdmission=3, originalAdapter=4, lint='PASS', targetedTypecheck='PASS'),
              observedProductOwners=len(reports['active']['productOwnerKeys']), coverage=reports['active']['coverage'], retirement=reports['active']['retirement'],
              cancelledTestReportPersisted=False, sameConnectionRecoveryTick=1, negativeControls=controls,
              qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48; R16 3/6; R17 0/6',
              limitations=['Active authoring mutations/rollback not exercised', 'No2second cancellation performance qualification', 'Test observer changes timing; observer equivalence not measured', '100ms OS sampling may miss short-lived children; exact original/recovery native child close separately observed', 'No memory retention/media/full distribution qualification', 'Current bundle/runtime exact bindings; reused native binaries are not current Rust rebuild qualification'],
              hashes={str(ROOT / p): sha(ROOT / p) for p in [*paths.values(), str(Path(__file__).resolve()), str(old_launch), str(old_layout), prepared_path, 'docs/testing/R17-MCP-ACTIVE-RETIREMENT-v1.json', 'docs/design/R17-MCP-INSTALLED-FONT-CONTRACT-v1.json']})
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), checks=13, negativeControls=len(controls))))
