import copy
import hashlib
import json
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()
def write(p, value):
    Path(p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

first_path, clock_path, final_path = map(lambda p: (ROOT / p).resolve(), sys.argv[1:4])
first, clock, final = map(read, [first_path, clock_path, final_path])
assert first['status'] == clock['status'] == 'FAIL'
assert len(first['failures']) == len(clock['failures']) == 3
assert all('CHANGESET_PREVIEW_INPUT' in c['error'] for c in first['failures'])
assert final['status'] == 'PASS' and len(final['cases']) == 3
assert not final['failures'] and not final['skips'] and not final['changedInputs']
raw_path = Path(next(p for p in final['artifactHashes'] if p.endswith('observations.json')))
rows = read(raw_path)
fixture_path = ROOT / 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json'
fixture = read(fixture_path)

def validate(value):
    assert [r['id'] for r in value] == ['2d', '3d', 'mixed']
    for row in value:
        assert row['status'] == 'PASS' and len(row['steps']) == 24
        assert row['applicationExit'] == {'code': 0, 'signal': None}
        frozen = next(f for f in fixture['inputs'] if f['preset'] == row['id'])
        seed = next(f for f in fixture['presets'] if f['preset'] == row['id'])
        assert row['steps'][0]['before'] == {p.replace('\\', '/'): h for p, h in seed['sourceHashes'].items()}
        operations = [op for cycle in frozen['cycles'] for op in cycle['operations']]
        previous = None
        for step, operation in zip(row['steps'], operations):
            assert step['status'] == 'PASS' and step['operation'] == operation
            if previous is not None:
                assert step['before'] == previous
            assert step['before'] != step['after']
            previous = step['after']
            proposal, applied = step['proposal'], step['applied']
            assert proposal['status'] == 'awaitingApproval'
            assert proposal['reviewProtocol'] == 'changeset-review/2'
            assert applied['status'] == 'applied'
            assert applied['proposalHash'] == proposal['proposalHash']
            assert step['reviewedFiles'] == [f['path'] for f in proposal['files']]
            for action in ['changeset.propose', 'changeset.approve', 'changeset.apply']:
                events = [e for e in step['events'] if e['action'] == action and e['status'] == 'ok' and e['proposalHash'] == proposal['proposalHash']]
                assert len(events) == 1
                if action == 'changeset.apply':
                    assert events[0]['approvalAuthority']['kind'] == 'human'
        assert row['completedSource'] == previous and row['reopenedSourcePreserved']
        assert len([p for p in row['reopenedChanges'] if p['status'] == 'applied']) == 24
        assert row['running']['status'] == row['advanced']['status'] == 'running'
        assert row['advanced']['tick'] > row['running']['tick'] > 0
        assert row['paused']['status'] == 'paused' and row['stopped']['status'] == 'stopped'
        assert row['buildMs'] <= 60000 and row['build']['files']
        assert row['portableProcess']['exit'] == 0 and row['portableProcess']['sourceUnavailable']
        assert row['player']['status'] == 'completed' and row['player']['tick'] == 24
        normalize = lambda entries: sorted((json.dumps(json.loads(k) if isinstance(k, str) else k, sort_keys=True), json.dumps(v, sort_keys=True)) for k, v in entries)
        assert normalize(row['nativeComponents']) == normalize(row['player']['components'])

validate(rows)
controls = []
for name, change in [
    ('missing-operation', lambda r: r[0]['steps'].pop()),
    ('wrong-approved-proposal', lambda r: r[0]['steps'][0]['applied'].__setitem__('proposalHash', '0' * 64)),
    ('missing-file-review', lambda r: r[1]['steps'][0]['reviewedFiles'].clear()),
    ('nonadvancing-preview', lambda r: r[2]['advanced'].__setitem__('tick', r[2]['running']['tick'])),
]:
    corrupted = copy.deepcopy(rows)
    change(corrupted)
    try:
        validate(corrupted)
    except AssertionError:
        controls.append({'id': name, 'status': 'REJECTED'})
    else:
        raise AssertionError('Corrupt evidence accepted: ' + name)

bindings = {}
def bind(p, h=None):
    p = str(Path(p).resolve())
    h = h or sha(p)
    assert p not in bindings or bindings[p] == h
    bindings[p] = h
for path, report in [(first_path, first), (clock_path, clock), (final_path, final)]:
    bind(path)
    for p, h in report['hashes'].items():
        bind(path.parent / report['sourceSnapshots'][p], h)
    for p, h in report['artifactHashes'].items():
        bind(p, h)
for p, h in final['hashes'].items():
    bind(p, h)
for row in rows:
    for p, h in row['completedSource'].items():
        bind(Path(row['root']) / p, h)
    for p, h in row['build']['files'].items():
        bind(Path(row['build']['outputDirectory']) / p, h)
        bind(Path(row['root']).parent / 'portable' / p, h)
for p in [__file__, fixture_path, 'studio/runtime-host/native-clock/src/main.rs', 'studio/runtime-host/native-clock/Cargo.toml', 'target/debug/studio-host-clock.exe', 'artifacts/engine-functional/r17-workbench-authoring-journey/executions.json']:
    bind(ROOT / p)
inspection = ROOT / 'artifacts/engine-functional/r17-workbench-authoring-journey/run-Mxynta/3d/runtime-failure-inspection.json'
diagnostic = read(inspection)
assert diagnostic['status'] == 'failed' and diagnostic['tick'] == 1
assert any(d['message'] == 'NATIVE_HOST_CLOCK_SPAWN_FAILED' for d in diagnostic['diagnostics'])
bind(inspection)
def check(item):
    p, h = item
    assert sha(p) == h, p
with ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(check, bindings.items()))

base = ROOT / 'artifacts/engine-functional/r17-workbench-authoring-journey'
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = dict(
    identity='r17-workbench-authoring-journey-record/1', status='SCOPED_THREE_PRESET_WORKBENCH_JOURNEYS_RECORDED',
    contract='docs/design/R17-WORKBENCH-AUTHORING-JOURNEY-v1.json',
    baselineReceipts=[str(first_path), str(clock_path)], finalReceipt=str(final_path),
    scope='Original 72 structured proposals through production preload, real full-App source-control review/apply and every-file confirmation; source/audit parity at each step, close/reopen, preview run/pause/stop, GUI development build and source-unavailable independent 24-tick portable replay against current native semantic components in all three presets.',
    presets=3, sourceTransactions=72, reviewedFiles=sum(len(s['reviewedFiles']) for r in rows for s in r['steps']),
    humanApprovals=72, successfulApplyAudits=72, projectReopens=3, guiBuilds=3, nativeReplayTicks=72, portableReplayTicks=72,
    failureRetention='First 0/3: ambiguous test installation bin versus target/debug. Second 0/3: all 72 edits/reopens passed, missing private host-clock stopped preview at Tick 1. Layout preparation fixed without weakening actor assertions or changing production sources. Both immutable baseline closures retained.',
    productChanges={}, currentArtifacts={'target/debug/studio-host-clock.exe': sha(ROOT / 'target/debug/studio-host-clock.exe')},
    buildMetadataFollowUp={'status': 'OPEN', 'field': 'engineVersion', 'observedByPreset': {row['id']: row['build']['engineVersion'] for row in rows}, 'workspaceVersion': read(ROOT / 'package.json')['version'], 'source': 'studio/electron/main.ts uses app.getVersion() for ProjectManager and StudioGameBuildService; this file-entry development launch returns the Electron version. Correct and verify product-version metadata separately; this evidence does not accept that field.'},
    bindings=bindings, corruptionControls=controls,
    limitations=['Preload proposals plus DOM-reviewed apply are not manual editing of every domain inspector or a live AI conversation.', 'Preview tick progression and headless selected-component equality do not establish whole solver state or rendered visual parity.', 'Physical input/DPI, second audio output, complete GPU/backend resource attribution, observer overhead, memory and performance qualification remain open.', 'Test preparation only; no installation/publication or active client replacement. Formal 33/48 and R16 dependency unchanged.'],
    qualification='NOT_RUN', formalAdmission=False)
write(out / 'record.json', record)
print(json.dumps({'path': str(out / 'record.json'), 'sha256': sha(out / 'record.json'), 'bindings': len(bindings), 'controls': len(controls), 'status': record['status']}))
