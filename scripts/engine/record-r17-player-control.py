"""Audit native combined control only; host v2 and formal qualification stay pending."""
import copy, hashlib, json, math, re, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r17-player-control'
bindings = {}
read = lambda p: json.loads((ROOT / p).read_text(encoding='utf-8-sig'))

def bind(p, expected=None):
    p = (ROOT / p).resolve()
    with p.open('rb') as f:
        h = hashlib.file_digest(f, 'sha256').hexdigest()
    assert expected is None or h == expected, str(p)
    bindings[str(p)] = h
    return h

def many(items):
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda x: bind(*x), items))

def lines(p):
    result = []
    for line in p.read_text(encoding='utf-8').splitlines():
        try: result.append(json.loads(line))
        except json.JSONDecodeError: pass
    return result

e = read(BASE / 'executions.json'); bind(BASE / 'executions.json')
gates = {}
for name in ['baseline', 'current', 'selection', 'readonly', 'audioRecovery', 'guard']:
    p = ROOT / e[name]['path']; g = read(p); bind(p)
    many(((p.parent / g['sourceSnapshots'][path], h) for path, h in g['hashes'].items()) if name == 'baseline' else g['hashes'].items())
    many(g.get('artifacts', {}).items())
    gates[name] = g
old, current = gates['baseline'], gates['current']
assert old['status'] == 'FAIL' and current['status'] == 'PASS'
assert [r['id'] for r in old['cases']] == [r['id'] for r in current['cases']] and len(current['cases']) == 2
for relative in ['scripts/engine/check-r17-player-control.py', 'docs/design/R17-PLAYER-CONTROL-v1.json']:
    bind(relative, old['hashes'][str(ROOT / relative)])
for row in old['cases']:
    assert row['status'] == 'FAIL' and row['exitCode'] == 0 and row['requests'] == [] and row['readerErrors'] == []
    assert 'No versioned diagnostic response' in row['error']
    values = lines((ROOT / e['baseline']['path']).parent / row['id'] / 'stdout.jsonl')
    assert not any(v.get('protocol') == 'native-player-control/1' for v in values)
    assert next(v for v in values if v.get('kind') == 'ai-game-player/window-smoke')['framesPresented'] == 180

def data_validate(d):
    assert d['format'] == 'native-player-resource-decode-cost/1' and d['maxRecords'] == 256 and d['maxReturnedBytes'] == 524288
    assert type(d['inFlightRecords']) is int and d['inFlightRecords'] >= 0
    assert type(d['droppedRecords']) is int and d['droppedRecords'] >= 0
    assert d['complete'] == (d['inFlightRecords'] == 0 and d['droppedRecords'] == 0)
    assert len(d['records']) <= 256 and len(json.dumps(d, ensure_ascii=False, separators=(',', ':')).encode()) <= 524288
    for r in d['records']:
        resource = r['resource']; assert resource['id'] == 'content:sha256/' + resource['sha256']
        assert re.fullmatch('[a-f0-9]{64}', resource['sha256']) and resource['path'] and len(resource['path'].encode()) <= 1024
        assert not any(s in ['', '.', '..'] for s in resource['path'].split('/')) and '\\' not in resource['path'] and ':' not in resource['path']
        assert math.isfinite(r['elapsedMs']) and r['elapsedMs'] >= 0
        assert r['phase'] in ['model-image-decode', 'sprite-image-decode', 'glb-decode', 'obj-decode', 'audio-decode']
        assert r['inputRelation'] == ('resource' if r['nestingDepth'] == 0 else 'embedded-in-resource')
        if r['succeeded']: assert not r['panicked'] and r['errorCode'] is None and r['outputPayloadBytes'] >= 0 and r['elementCount'] >= 0
        else: assert r['outputPayloadBytes'] is None and r['elementCount'] is None

def validate(v, owner):
    assert set(v) == {'protocol', 'requestId', 'owner', 'status', 'data', 'error', 'qualification'}
    assert v['protocol'] == 'native-player-control/1' and v['owner'] == owner and owner.startswith('session:')
    assert v['qualification'] == 'NOT_EVALUATED'
    assert len(json.dumps(v, ensure_ascii=False, separators=(',', ':')).encode()) <= 540672
    if v['status'] == 'CLOSED':
        d = v['data']; assert v['error'] is None
        assert set(d) == {'teardownComplete', 'tick', 'workerReleased', 'audioReleased', 'rendererReleased', 'windowReleased'}
        assert all(d[k] is True for k in d if k != 'tick') and type(d['tick']) is int and d['tick'] >= 0
    elif v['status'] == 'OBSERVED':
        assert v['error'] is None; data_validate(v['data'])
    elif v['status'] == 'ATTACHED':
        assert v['error'] is None and set(v['data']) == {'audio'}
    elif v['status'] == 'AUDIO':
        assert v['error'] is None and v['data']['protocol'] == 'native-audio-device/1'
    else:
        assert v['status'] in ['REJECTED', 'FAILED'] and v['data'] is None and v['error']['code'].startswith('PLAYER_CONTROL_')

def close_validate(row):
    validate(row['close'], row['attached']['owner'])
    assert row['close']['status'] == 'CLOSED' and row['exitCode'] == 0 and row['renderedBeforeClose'] is True

audio_errors = []; recovered = []; counts = {}; owners = set(); requests = 0
for name in ['current', 'audioRecovery']:
    g = gates[name]; assert g['status'] == 'PASS' and len(g['cases']) == 2
    for row in g['cases']:
        assert row['status'] == 'PASS' and row['readerErrors'] == []
        close_validate(row); owner = row['attached']['owner']; owners.add(owner)
        directory = (ROOT / e[name]['path']).parent / row['id']
        values = lines(directory / 'stdout.jsonl')
        wire = [v for v in values if v.get('protocol') == 'native-player-control/1']
        assert wire == [row['attached'], *[r['reply'] for r in row['requests']]]
        assert [r['reply']['status'] for r in row['requests'][:4]] == ['OBSERVED', 'REJECTED', 'REJECTED', 'OBSERVED']
        assert row['requests'][1]['reply']['error']['code'] == 'PLAYER_CONTROL_OWNER_STALE'
        assert row['requests'][2]['input'] == '{\n' and row['requests'][2]['reply']['error']['code'] == 'PLAYER_CONTROL_REQUEST_INVALID'
        assert row['requests'][-1]['reply'] == row['close']
        assert any(v.get('stage') == 'present-submitted' and v.get('tick', 0) >= 10 for v in lines(directory / 'stderr.jsonl'))
        for r in row['requests']:
            requests += 1; validate(r['reply'], owner)
            assert r['aliveBefore'] and len(r['input'].encode()) <= 4097
            if r['reply']['status'] != 'CLOSED': assert r['aliveAfter']
            if r['input'] != '{\n': assert json.loads(r['input'])['requestId'] == r['reply']['requestId']
        terminal = row['terminal']; assert terminal == next(v for v in values if v.get('version') == 'native-player-live-decode/1')
        assert terminal['succeeded'] and terminal['complete'] and terminal['outstandingContexts'] == 0 and terminal['owner'] == owner
        data_validate(terminal['data'])
        for r in row['requests'][3]['reply']['data']['records']:
            assert r in terminal['data']['records'] and r['succeeded']
            p = Path(row['root']) / r['resource']['path']; bind(p, r['resource']['sha256']); assert p.stat().st_size == r['inputBytes']
            if name == 'current': counts[r['phase']] = counts.get(r['phase'], 0) + 1
        if row.get('audioInventory') is not None:
            inner = row['audioInventory']; assert inner['error']['code'] == 'NATIVE_AUDIO_INVENTORY_STALE'
            audio_errors.append(inner['error']['code'])
        if name == 'audioRecovery' and row.get('audioInventory') is not None:
            d = row['audioInventoryRecovered']; assert d['error'] is None and d['devices']
            assert d['hostSession'] == row['audioInventory']['hostSession']
            recovered.append(dict(inventoryRevision=d['inventoryRevision'], deviceCount=len(d['devices']), status=d['status']))
assert len(owners) == 4 and len(audio_errors) == 2 and len(recovered) == 1

readonly = gates['readonly']; assert readonly['status'] == 'PASS' and len(readonly['cases']) == 2
for r in readonly['cases']:
    assert r['status'] == 'PASS' and r['exitCode'] == 0 and r['frames'] == 180 and r['detachedWhileAlive'] and r['readerErrors'] == []
    values = lines((ROOT / e['readonly']['path']).parent / r['id'] / 'stdout.jsonl')
    assert [v for v in values if v.get('protocol') == 'native-player-diagnostics/1'] == [r['attached'], *[i['reply'] for i in r['requests']]]
    assert next(v for v in values if v.get('kind') == 'ai-game-player/window-smoke')['framesPresented'] == 180
    assert len(r['requests']) == 4 and all(i['aliveBefore'] and i['aliveAfter'] for i in r['requests'])
    assert r['terminal']['owner'] == r['attached']['owner'] and r['terminal']['outstandingContexts'] == 0 and r['terminal']['succeeded']

selection = gates['selection']; assert selection['status'] == 'PASS' and len(selection['cases']) == 10
for c in selection['cases']:
    assert c['exitCode'] == 1 and c['stdout'] == '' and c['stderr'] == f'[player] {c["expectedCode"]}\n'
f = selection['selectedFailure']; assert f['exitCode'] == 1
v = json.loads(f['stdout']); assert v['succeeded'] is False and v['complete'] and v['data']['records'] == [] and v['outstandingContexts'] == 0 and 'protocol' not in v
guard = gates['guard']; assert guard['status'] == 'PASS' and len(guard['cases']) == 4 and guard['failures'] == guard['skips'] == guard['changedInputs'] == []
log = (ROOT / e['unit']['path']).read_text(encoding='utf-8-sig'); bind(e['unit']['path'])
assert 'test result: ok. 7 passed; 0 failed; 0 ignored; 0 measured; 437 filtered out;' in log
unit = re.findall(r'^test (\S+) \.\.\. ok$', log, re.M); assert len(set(unit)) == 7 and all(n.startswith('player_control_stdio::tests::') for n in unit)
r = read(e['regressions']['path']); bind(e['regressions']['path']); many(r['artifacts'].items()); bind(r['binary'], r['binarySha256'])
assert r['status'] == 'PASS' and len(r['cases']) == 7
regression_names = []
for c in r['cases']:
    assert c['exitCode'] == 0 and c['counts'][1:4] == [0, 0, 0]
    actual = re.findall(r'^test (\S+) \.\.\. ok$', Path(c['log']).read_text(encoding='utf-8-sig'), re.M)
    assert actual == [i[0] for i in c['cases']] and len(actual) == c['counts'][0]
    regression_names.extend(actual)
assert len(set(regression_names)) == 38
bind(e['build']['path']); assert 'Finished `dev` profile' in (ROOT / e['build']['path']).read_text(encoding='utf-8-sig')
# Original test files and the main test module have not been weakened.
original = []
for p in (ROOT / 'crates/player/src').glob('*tests.rs'):
    if str(p) in old['hashes']: bind(p, old['hashes'][str(p)]); original.append(p.relative_to(ROOT).as_posix())
p = ROOT / 'crates/player/src/main.rs'; before = (ROOT / e['baseline']['path']).parent / old['sourceSnapshots'][str(p)]
marker = '#[cfg(test)]\nmod tests {'
assert before.read_text()[before.read_text().index(marker):] == p.read_text()[p.read_text().index(marker):]
controls = []
for name, mutate in [('missing-release', lambda r: r['close']['data'].update(audioReleased=False)), ('wrong-owner', lambda r: r['close'].update(owner='session:obsolete')), ('exit-failure', lambda r: r.update(exitCode=1)), ('invent-rollback', lambda r: r['close']['data'].update(rollbackComplete=True))]:
    value = copy.deepcopy(current['cases'][0]); mutate(value)
    try: close_validate(value)
    except AssertionError: controls.append(name)
    else: raise AssertionError(name)
changes = ['crates/player/src/' + n + '.rs' for n in ['main', 'resource_decode_stdio', 'native_audio_device_v2', 'player_control_stdio']]
bind('crates/player/src/player_control_stdio_tests.rs'); bind(__file__)
result = dict(identity='r17-player-control-record/1', status='SCOPED_PLAYER_CONTROL_PROTOCOL_IMPLEMENTED', executions=str(BASE / 'executions.json'), baselineFailures=2, currentWindowCases=2, supplementalAudioRecoveryCases=2, readonlyRegressionCases=2, actualClosedWitnesses=4, controlRequests=requests, newUnitTests=7, originalRegressionTests=38, selectionRejections=10, selectedPreWindowFailures=1, dependencyGuardCases=4, audioStaleErrors=audio_errors, successfulInventoryRecovery=recovered, latestDecodeCounts=counts, unitTestNames=unit, originalRegressionNames=regression_names, originalTestSources=original, productChanges={p:bind(p) for p in changes}, currentArtifacts={str(ROOT / 'target/debug/ai-game-player.exe'):bind('target/debug/ai-game-player.exe'), r['binary']:bind(r['binary'])}, bindings=bindings, corruptionControls=controls, scope='Explicit native-player-control/1 composes live CPU decoder reads, original typed audio-device requests and actual teardown acknowledgement on one Player-owned pipe. Four real windows release worker/audio/renderer/window before CLOSED and then exit0; original readonly protocol still runs and detaches normally.', limitations=['Native protocol stage only. Host session v2, human/MCP audio discovery and graceful stop integration remain NOT_IMPLEMENTED. Existing v1 commands still explicitly force-stop.', 'Audio inventory initially reports true stale revision; one supplemental current-only actor refreshes revision and obtains a successful inventory response. No select/switch/playback quality or second physical endpoint qualification.', 'CLOSED is a teardown witness, never a save or solver/external-I/O rollback receipt. A host must additionally observe exit0.', 'No unresponsive peer process-exit qualification; bounded pipe writes remain outside window dispatch but process stdout can still depend on peer consumption.', 'No GUI, GPU/backend attribution, file/field/Tick whole-journey attribution, observer overhead, whole-memory or performance qualification.'], hostV2='NOT_IMPLEMENTED', qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48')
out = Path(tempfile.mkdtemp(prefix='record-', dir=BASE)) / 'record.json'
out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(path=str(out), sha256=bind(out), bindings=len(bindings), controls=len(controls), status=result['status'])))
