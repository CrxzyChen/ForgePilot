import copy
import hashlib
import json
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads((ROOT / p).read_text(encoding='utf-8-sig'))
bindings = {}


def bind(p, expected=None):
    p = (ROOT / p).resolve()
    with p.open('rb') as stream:
        value = hashlib.file_digest(stream, 'sha256').hexdigest()
    assert expected is None or value == expected, str(p)
    bindings[str(p)] = value
    return value


base = ROOT / 'artifacts/engine-functional/r17-system-cost-protocol'
execution_path = base / 'executions.json'
executions = read(execution_path)
bind(execution_path)
baseline = read(executions['baseline']['path'])
current = read(executions['currentAdmission']['path'])
for key in ['baseline', 'currentAdmission']:
    report = read(executions[key]['path'])
    bind(executions[key]['path'])
    for p, expected in report['sourceSnapshots'].items():
        bind(p, expected)
assert baseline['status'] == 'FAIL' and baseline['reply']['error']['code'] == 'SDK_REQUEST_INVALID'
assert 'observe_system_cost' in baseline['reply']['error']['detail']
assert current['status'] == 'PASS' and current['reply']['ok'] is True
assert baseline['request'] == current['request']
bind(current['command'], current['binarySha256'])
contract = read('docs/design/R17-SYSTEM-COST-OBSERVATION-v1.json')
bind('docs/design/R17-SYSTEM-COST-OBSERVATION-v1.json')
assert contract['bounds'] == dict(recordsPerAdvance=256, returnedBytes=524288,
    method='Reserve bounded JSON-escaped metadata plus worst-case numeric/envelope space before cloning metadata or reading a diagnostic clock. Once either bound is reached, skip measuring that record, increment dropped_records and return complete=false. Never stop or alter authoritative execution because observation is full.')

gate_path = executions['host']['path']
gate = read(gate_path)
bind(gate_path)
assert gate['status'] == 'PASS' and gate['failures'] == gate['skips'] == gate['changedInputs'] == []
assert len(gate['cases']) == 3 and all(c['status'] == 'PASS' for c in gate['cases'])
with ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(lambda item: bind(*item), {**gate['hashes'], **gate['artifactHashes']}.items()))
raw_path = next(p for p in gate['artifactHashes'] if p.endswith('observations.json'))
rows = read(raw_path)
assert {r['preset'] for r in rows} == {'2d', '3d', 'mixed'}


def validate(row):
    assert row['status'] == 'PASS' and len(row['modes']) == 2
    assert len(row['corruptionControls']) == len(set(row['corruptionControls'])) == 21
    plain, observed = row['modes']
    assert plain['enabled'] is False and observed['enabled'] is True
    assert plain['components'] == observed['components']
    assert plain['checkpointRefusal'] == observed['checkpointRefusal'] == 'SDK_PHYSICS_SAVE_UNAVAILABLE'
    assert len(plain['receipts']) == len(observed['receipts']) == 3
    for batch, (a, b) in enumerate(zip(plain['receipts'], observed['receipts'])):
        assert 'system_cost' not in a
        assert a['ticks'] == b['ticks'] and len(a['ticks']) == 8
        assert a['failure'] is None and b['failure'] is None
        assert a['revision'] == b['revision'] and a['sequence'] == b['sequence'] == batch
        assert a['next_tick'] == b['next_tick'] == (batch + 1) * 8
        cost = b['system_cost']
        assert cost['format'] == 'native-system-cost/1' and cost['complete'] is True
        assert cost['dropped_records'] == 0 and cost['max_records'] == 256 and cost['max_returned_bytes'] == 524288
        assert len(cost['records']) == 8
        for index, entry in enumerate(cost['records']):
            assert entry['tick'] == batch * 8 + index
            assert entry['system_id'] == 'system:neutral' and entry['module_id'] == 'module:neutral'
            assert entry['source'] == 'scripts/neutral.ts' and entry['phase'] == 'update'
            assert entry['callback_calls'] == 1 and entry['call_succeeded'] is True
            assert isinstance(entry['elapsed_ms'], (float, int)) and entry['elapsed_ms'] >= 0


for row in rows:
    validate(row)
for key, passed in [('rustTransport', 6), ('rustExecution', 24), ('rustSession', 15)]:
    actual = executions[key]
    assert actual['exitCode'] == actual['failed'] == actual['ignored'] == 0
    assert actual['passed'] == passed
assert executions['targetedTypecheck']['exitCode'] == executions['lint']['exitCode'] == 0
guard_path = executions['dependencyGuard']['path']
guard = read(guard_path)
bind(guard_path)
assert guard['status'] == 'PASS' and len(guard['cases']) == 4
assert all(c['status'] == 'PASS' for c in guard['cases'])
assert guard['failures'] == guard['skips'] == guard['changedInputs'] == []
with ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(lambda item: bind(*item), guard['hashes'].items()))

# Verify the two original transport tests are byte-preserved after removing
# only the new test-module registration; no assertion replacement.
prior_path = 'artifacts/engine-functional/r17-p88-02-coverage-audit/record-5mqf5m7r/record.json'
prior = read(prior_path)
bind(prior_path)
transport_path = ROOT / 'crates/engine-runtime/tests/native_transport.rs'
original_hash = prior['bindings'][str(transport_path)]
transport = transport_path.read_bytes()
marker = b'#[path = "native_transport/system_cost.rs"]\nmod system_cost;\n'
lf = transport.replace(b'\r\n', b'\n')
assert lf.count(marker) == 1
reconstructed = lf.replace(marker, b'')
assert any(hashlib.sha256(value).hexdigest() == original_hash for value in [reconstructed, reconstructed.replace(b'\n', b'\r\n')])
controls = []
for name, mutate in [
    ('default-observation-generated', lambda r: r['modes'][0]['receipts'][0].update(system_cost={})),
    ('wrong-system', lambda r: r['modes'][1]['receipts'][0]['system_cost']['records'][0].update(system_id='system:other')),
    ('altered-authority', lambda r: r['modes'][1]['receipts'][0].update(ticks=[])),
    ('hide-solver-limitation', lambda r: r['modes'][1].update(checkpointRefusal='PASS')),
]:
    corrupt = copy.deepcopy(rows[0]); mutate(corrupt)
    try:
        validate(corrupt)
    except AssertionError:
        controls.append(name)
    else:
        raise AssertionError(name)
bind(__file__)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
changes = ['crates/engine-runtime/src/native_execution.rs', 'crates/engine-runtime/src/native_execution/system_cost.rs',
    'crates/engine-runtime/src/native_session.rs', 'crates/engine-runtime/src/bin/game-runtime.rs',
    'studio/contracts/session-data.ts', 'studio/runtime-host/native-project-session.ts', 'studio/runtime-host/native-system-cost.ts']
result = dict(identity='r17-system-cost-record/1', status='SCOPED_NATIVE_SYSTEM_COST_IMPLEMENTED',
    executions=str(execution_path), baseline=executions['baseline']['path'], currentAdmission=executions['currentAdmission']['path'],
    host=gate_path, dependencyGuard=guard_path, productChanges={p: bind(p) for p in changes},
    binary=dict(path=current['command'], sha256=current['binarySha256']),
    nativeTests=45, nativeTestsIgnored=0, nativeSuiteScope='Six transport + 24 execution + 15 session tests; other library tests filtered, not whole Rust qualification.',
    originalTransportAssertionsPreserved=True, hostCases=3, committedTicks=144, attributedSystemRecords=72,
    hostMalformedResponseRejects=63, corruptionControls=controls, bindings=bindings,
    scope='Optional native protocol and source TypeScript host system module-load/callback elapsed-wall-time attribution. Default disabled; per-advance record/byte bounds; retries, exceptions, no-handler event phase, restore, overflow continuation and observed/default semantics verified.',
    limitations=['Resource admission/decode/residency costs and engine backend phases remain unimplemented in this attribution stage.',
        'Ordinary Studio/MCP enablement and private packaged delivery are not updated or verified by this source/native stage.',
        'Three-preset component/commit equivalence does not establish full solver-state equivalence; complete non-physics checkpoint equivalence is separately covered by the native transport test.',
        'Elapsed wall time includes descheduling and synchronous SDK work, excludes outer access/commit/transport and backend phases; not CPU or complete Tick/frame time.',
        'No performance/observer-cost/memory or whole-case qualification; previous native binary/source closures remain historical.'],
    qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48')
path = out / 'record.json'
path.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(path), sha256=hashlib.sha256(path.read_bytes()).hexdigest(), bindings=len(bindings), controls=len(controls), hostCases=3, nativeTests=45)))
