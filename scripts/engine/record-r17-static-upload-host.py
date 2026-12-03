"""Record partial host delivery without replacing failures or promoting formal cases."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional'

def read(p):
    return json.loads((ROOT / p).read_text(encoding='utf8'))

def sha(p):
    with (ROOT / p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def ref(p):
    return {'path': str(p).replace('\\', '/'), 'sha256': sha(p)}

def write(p, value):
    (ROOT / p).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')

bindings = {}
reused = []

def bind(p, expected=None):
    actual = sha(p)
    assert expected is None or actual == expected, (str(p), expected, actual)
    bindings[str(p)] = actual

paths = {
    'admission': BASE / 'R17/player-static-upload-host/run-cxVsI6/result.json',
    'private': BASE / 'R17/player-diagnostic-commands-v10/run-EqLNd4/result.json',
    'sourceHuman': BASE / 'R17/player-diagnostic-commands-v10/run-onropp/result.json',
    'discovery': BASE / 'R17/static-upload-tool-discovery/run-nhtYAM/result.json',
    'oldAdmission': BASE / 'R17/player-upload-host/run-f3dYWq/result.json',
    'oldJourneys': BASE / 'R17/player-diagnostic-commands-v9/run-OaSahY/result.json',
    'checks': BASE / 'r17-player-diagnostic-commands-v10/checks-m97ix9j2/result.json',
}
data = {k: read(p) for k, p in paths.items()}
for key, value in data.items():
    bind(paths[key])
    assert not value.get('changedInputs') and not value.get('skips'), key
    for p, h in value.get('hashes', {}).items():
        if sha(p) != h:
            assert key == 'private' and Path(p).name == 'check-r17-player-diagnostic-commands-v10.mjs'
            snapshot = paths[key].parent / value['sourceSnapshots'][p]
            bind(snapshot, h)
            # The private run passed the stronger GPU-success assertion. The only
            # later probe change explicitly admits the inherited deferred error.
            old = snapshot.read_text(encoding='utf8')
            current = (ROOT / p).read_text(encoding='utf8')
            start = "  row.gpu=await call('player.diagnostics.gpu'"
            end = "  row.controller=await call('player.diagnostics.controller-gpu'"
            assert old.split(start)[0] == current.split(start)[0]
            assert old.split(end)[1] == current.split(end)[1]
            reused.append({'path': p, 'testedSnapshot': ref(snapshot), 'currentSha256': sha(p),
                           'reason': 'Only inherited GPU-deferred probe correction; both private raw GPU replies are actual successful timing samples.'})
        else:
            bind(Path(p), h)
    for p, h in value.get('artifactHashes', {}).items():
        bind(Path(p), h)

expected = {'admission': 5, 'private': 2, 'discovery': 2, 'oldAdmission': 5, 'oldJourneys': 4, 'checks': 3}
for key, count in expected.items():
    value = data[key]
    assert value['status'] == 'PASS' and len(value['cases']) == count
    assert all(c['status'] == 'PASS' for c in value['cases']) and not value.get('failures')
partial = data['sourceHuman']
assert partial['status'] == 'FAIL' and len(partial['cases']) == 4 and len(partial['failures']) == 1
assert [c['status'] for c in partial['cases']] == ['FAIL', 'PASS', 'PASS', 'PASS']
assert 'actual static uploads required' in partial['failures'][0]['error']

def raw_rows(key):
    return read(next(Path(p) for p in data[key]['artifactHashes'] if p.endswith('observations.json')))

def check_journey(row, expected_status):
    assert row['status'] == expected_status
    samples = row['samples']
    assert len(samples) == 64
    start = row['start']['value']
    assert start['state'] == 'RUNNING' and start['version'] == 'native-player-diagnostic-session/10'
    attempts = []
    events = 0
    for sample in samples:
        assert sample['sessionId'] == start['sessionId'] and sample['projectRevision'] == start['projectRevision']
        assert sample['sample']['owner'] == start['playerOwner']
        assert sample['sample']['status'] == 'STATIC_UPLOADS_OBSERVED'
        value = sample['sample']['data']
        assert value['format'] == 'native-player-static-upload-events/1'
        assert value['complete'] and value['droppedEvents'] == value['unavailableResourceEvents'] == 0
        assert value['qualification'] == 'NOT_EVALUATED' and value['timing'] == 'CPU_API_CALLS_NOT_GPU_COMPLETION'
        context = value['context']
        assert context['sourceSession'].startswith('session:') and context['deviceGeneration'] > 0
        source = context['source']
        assert sha(Path(row['root']) / source['path']) == source['sourceSha256']
        assert read(Path(row['root']) / source['path'])['id'] == source['sceneId']
        attempts.append(context['renderAttempt'])
        for event in value['events']:
            assert event['category'] == 'static-texture' and event['operation'] == 'texture-write'
            assert event['payloadBytes'] == 16384 and event['resource']['unavailable'] is None
            assert event['texture'] == dict(width=64, height=64, mipLevel=0, colorSpace='srgb')
            assert event['attribution'] == 'RESOURCE_CALL_NOT_UNIQUE_SCENE_REFERRER'
            assert sha(Path(row['root']) / event['resource']['path']) == event['resource']['contentSha256']
            events += 1
    assert all(b > a for a, b in zip(attempts, attempts[1:]))
    if expected_status == 'FAIL':
        assert events == 0 and 'actual static uploads required' in row['error']
        cleanup = row['requests'][-1]['value']
        assert cleanup['forced'] and not cleanup['graceful'] and cleanup['closeWitness'] is None
        return {'status': 'FAIL', 'reads': 64, 'events': 0, 'normalCloses': 0, 'forcedCleanup': True}
    assert events > 0
    assert row['stale']['error']['code'] == 'PLAYER_DIAGNOSTIC_SESSION_STALE'
    assert row['closed']['error']['code'] == 'PLAYER_DIAGNOSTIC_SESSION_CLOSED'
    assert row['oldVersion']['error']['code'] == 'PLAYER_DIAGNOSTIC_VERSION'
    assert row['read']['value']['sample']['status'] == 'OBSERVED'
    assert row['renderer']['value']['sample']['data']['format'] == 'native-player-renderer-resources/3'
    assert row['gpu']['value']['sample']['data']['format'] == 'native-player-gpu-observation/2'
    assert row['controller']['error']['code'] == 'PLAYER_CONTROL_CONTROLLER_UNAVAILABLE'
    assert row['sprites']['value']['sample']['data']['format'] == 'native-player-sprite-upload-events/1'
    assert row['sourceClaim']['value']['format'] == 'native-player-upload-source-verification/1'
    assert row['audio']['value']['version'] == 'native-player-diagnostic-session/10'
    assert row['restart']['value']['sessionId'] != start['sessionId']
    for name in ['stop', 'finalStop']:
        stop = row[name]['value']
        assert stop['state'] == 'CLOSED' and stop['graceful'] and not stop['forced']
        assert stop['exitCode'] == 0 and stop['closeWitness']['teardownComplete']
    return {'status': 'PASS', 'reads': 64, 'events': events, 'normalCloses': 2, 'gpuTiming': 'ACTUAL_PASS_TIMING'}

journeys = []
for key in ['sourceHuman', 'private']:
    rows = raw_rows(key)
    assert len(rows) == len(data[key]['cases'])
    for row, case in zip(rows, data[key]['cases'], strict=True):
        assert row['id'] + '/' + row['entry'] == case['id']
        detail = check_journey(row, case['status'])
        if case['status'] == 'PASS':
            assert case['details'] == dict(liveReads=detail['reads'], events=detail['events'], normalCloses=detail['normalCloses'])
        journeys.append({'id': case['id'], **detail})

negative = []
good = raw_rows('private')[0]
for name in ['missing-events', 'wrong-owner', 'resource-hash', 'dropped-event', 'forced-close']:
    value = copy.deepcopy(good)
    if name == 'missing-events':
        for sample in value['samples']: sample['sample']['data']['events'] = []
    elif name == 'wrong-owner': value['samples'][0]['sample']['owner'] = 'session:obsolete'
    elif name == 'resource-hash': next(s for s in value['samples'] if s['sample']['data']['events'])['sample']['data']['events'][0]['resource']['contentSha256'] = '0' * 64
    elif name == 'dropped-event': value['samples'][0]['sample']['data']['droppedEvents'] = 1
    else: value['stop']['value']['forced'] = True
    try: check_journey(value, 'PASS')
    except AssertionError: negative.append(name)
    else: raise AssertionError('Corrupt evidence accepted: ' + name)

host = data['admission']['cases']
assert len(host[1]['details']['controls']) == len(set(host[1]['details']['controls'])) == 73
assert host[2]['details']['controlledGpuContexts'] == host[2]['details']['rawSyntheticSessionRejected'] == 14
assert host[3]['details'] == dict(data=524288, nativeFrame=540672, completeMcpWire=3153920, allOneByteOverRejected=True)
assert host[4]['details'] == dict(lifecycleModes=6, fragmentBytes=19, earlierVersions=8, automaticRetries=0)
for case in data['checks']['cases']:
    assert case['exitCode'] == 0
    bind(Path(case['log']), case['sha256'])
guard_line = Path(data['checks']['cases'][-1]['log']).read_text().strip()
guard_path = Path(guard_line.split('; ')[-1]) / 'result.json'
guard = read(guard_path)
assert len(guard['cases']) == 4 and all(c['status'] == 'PASS' for c in guard['cases'])
assert not guard['failures'] and not guard['skips'] and not guard['changedInputs']
bind(guard_path)
for p, h in guard['hashes'].items(): bind(Path(p), h)

historical = []
for run, expected_passes, reason in [
    ('run-NV4qzd', 0, 'Frozen failure baseline: all four session10 starts rejected PLAYER_DIAGNOSTIC_ARGUMENT.'),
    ('run-xX7xyY', 0, 'Initial one-sprite fixture: all four journeys observed zero actual events; failed.'),
    ('run-PM20Bc', 2, 'Five-sprite fixture: one zero-event failure and one legal GPU-deferred outcome incorrectly rejected by the new probe; original failures retained.'),
]:
    p = BASE / 'R17/player-diagnostic-commands-v10' / run / 'result.json'
    value = read(p)
    assert value['status'] == 'FAIL' and sum(c['status'] == 'PASS' for c in value['cases']) == expected_passes
    bind(p)
    for source, snapshot in value['sourceSnapshots'].items(): bind(p.parent / snapshot, value['hashes'][source])
    for artifact, h in value['artifactHashes'].items(): bind(Path(artifact), h)
    rows = read(next(Path(a) for a in value['artifactHashes'] if a.endswith('observations.json')))
    if run == 'run-NV4qzd': assert all(row['start']['error']['code'] == 'PLAYER_DIAGNOSTIC_ARGUMENT' for row in rows)
    elif run == 'run-xX7xyY': assert all(len(row['samples']) == 64 and not any(s['sample']['data']['events'] for s in row['samples']) for row in rows)
    else:
        assert rows[0]['gpu']['error']['code'] == 'PLAYER_CONTROL_GPU_FRAME_DEFERRED'
        assert not any(s['sample']['data']['events'] for s in rows[-1]['samples'])
    historical.append({**ref(p), 'reason': reason})

contracts = [Path('docs/design/' + p) for p in ['R17-PLAYER-DIAGNOSTIC-COMMANDS-v10.json', 'R17-STATIC-UPLOAD-HOST-FIXTURE-v1.json', 'R17-STATIC-UPLOAD-GPU-OUTCOME-CASE-v1.json']]
for p in contracts: bind(p)
bind(Path(__file__))
docs = [Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'), Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'), Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status, assembly = map(read, docs[:2])
before_status, before_assembly = copy.deepcopy(status), copy.deepcopy(assembly)
assert 'currentPlayerDiagnosticCommandsV10' not in status
native = status['currentStaticUploadEvents']['audit']
bind(Path(native['path']), native['sha256'])
protected = read(Path(native['path']))['protected']
for p, h in protected.items(): bind(Path(p), h)
out = Path(tempfile.mkdtemp(prefix='host-partial-audit-', dir=BASE / 'r17-player-diagnostic-commands-v10'))
for p in docs: (out / ('before-' + p.name)).write_bytes((ROOT / p).read_bytes())
limitations = [
    'Ordinary delivery acceptance remains FAIL: current source/human3/4 plus private2/2. The missing sprite-0/human journey has64 valid empty reads, no normal-close acceptance and explicit forced cleanup. No earlier run substitutes its result.',
    'Only standalone texture calls have real indexed-window host delivery. Four-category admission uses actual GPU fixture payloads with explicitly substituted controlled source context; synthetic raw sessions are rejected.',
    'Static current-resource source verification and Workbench display/navigation remain NOT_IMPLEMENTED. Inherited sprite target verification is not a static referrer claim.',
    'Mesh instances, dynamic materials/controller uploads and other categories remain uncovered.',
    'Observer overhead and R16/R17/R18 performance/full qualification remain NOT_RUN; isolated inherited type/schema and memory calibration work remains. Second physical audio output remains DEFERRED_NOT_RUN.',
]
audit = dict(identity='r17-static-upload-host-partial-audit/1', status='PARTIAL_HOST_DELIVERY_ORDINARY_ACCEPTANCE_FAILED',
             contracts=[ref(p) for p in contracts], native=native, evidence={k: ref(p) for k,p in paths.items()}, guard=ref(guard_path),
             counts=dict(admissionCases=5, malformedControls=73, controlledGpuContexts=14, sourceHumanPassed=3, sourceHumanTotal=4, privatePassed=2, privateTotal=2, reads=384, events=10, normalCloses=10, forcedCleanups=1, oldAdmissionCases=5, oldJourneys=4, discoveryCases=2, checkGroups=3),
             journeys=journeys, corruptionControls=negative, retainedFailures=historical, evidenceReuse=reused, hashes=bindings,
             protected=protected, limitations=limitations, ordinaryDeliveryAcceptance='FAIL', qualification='NOT_RUN', formalAdmission=False)
assert sum(j['events'] for j in journeys) == audit['counts']['events']
write(out / 'audit.json', audit)
entry = dict(status=audit['status'], contract=ref(contracts[0]), audit=ref(out / 'audit.json'), implementation='HOST_MCP_IMPLEMENTED_PARTIAL_ORDINARY_EVIDENCE', remaining=limitations, ordinaryDeliveryAcceptance='FAIL', qualification='NOT_RUN', formalAdmission=False)
status['currentPlayerDiagnosticCommandsV10'] = entry
assembly['references']['playerDiagnosticCommandsV10'] = entry
note = '静态上传session/10宿主与MCP已实现，严格准入5/5（73项异常输入）、发现2/2、旧session/9旅程4/4及旧精灵准入5/5通过。当前人工/源码3/4、隔离应用2/2；缺失旅程64次读取均空且仅强制清理，普通交付验收仍FAIL。保留原始0/4和2/4失败，合法GPU延后不伪造计时；不跨批次拼接通过。静态资源源码校验、工作台展示与性能资格仍未完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution'] += ' ' + note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']: case['reconciliation'] += ' ' + note
status['next'] = '先诊断静态上传采样旅程缺失真实事件的原因，冻结有依据的探针改进后验证；不重复无变化批次、不从计数器补造事件。继续静态资源当前源码校验与工作台展示、其他上传类别及观察扰动资格。R16正式依赖和第二真实音频设备暂缓保持。'
write(docs[1], assembly)
status['currentOriginalCaseAssembly']['sha256'] = sha(docs[1])
write(docs[0], status)
heading, newline, rest = (ROOT / docs[2]).read_text(encoding='utf8').partition('\n')
(ROOT / docs[2]).write_text(heading + newline + '\n2026-10-13 R17静态上传宿主：' + note + ' 见[部分验收审核](../' + (out / 'audit.json').relative_to(ROOT).as_posix() + ')。\n' + rest, encoding='utf8', newline='\n')
# Assert only explicit supplemental records and reconciliation notes changed.
actual, mapped = map(read, docs[:2])
actual.pop('currentPlayerDiagnosticCommandsV10')
actual['next'] = before_status['next']
actual['currentOriginalCaseAssembly'] = before_status['currentOriginalCaseAssembly']
assert actual == before_status
mapped['references'].pop('playerDiagnosticCommandsV10')
mapped['remainingWork'] = before_assembly['remainingWork']
for case, old in zip(mapped['cases'], before_assembly['cases'], strict=True):
    if case['id'] in ['P88-02-C1', 'P88-02-C3', 'P88-02-C4']:
        assert case['reconciliation'] == old['reconciliation'] + ' ' + note
        case['reconciliation'] = old['reconciliation']
assert mapped == before_assembly
for p, h in protected.items(): assert sha(p) == h
write(out / 'registration.json', dict(audit=entry['audit'], docs={str(p): sha(p) for p in docs}, protected=protected, qualification='NOT_RUN', formalAdmission=False))
print(json.dumps({'audit': entry['audit'], 'status': entry['status'], 'counts': audit['counts']}))
