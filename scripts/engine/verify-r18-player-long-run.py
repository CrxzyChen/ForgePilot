"""Verify original full-duration Player assertions; never grant numeric qualification."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def validate_release_binding(profile, bind):
    if 'buildVariant' not in profile:
        return None
    assert profile['buildVariant'] == 'r18-player-long-run-current-release/1'
    for key in ['releaseBuild', 'releaseSemanticAdmission', 'reusedDriver', 'reusedWindowHelper']:
        reference = profile[key]
        bind(reference['path'], reference['sha256'])
    release = read(profile['releaseBuild']['path'])
    assert release['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
    for p, digest in release['sourceHashes'].items():
        bind(p, digest)
    for executable in release['executables']:
        bind(executable['path'], executable['sha256'])
        assert executable['compilerProfile']['opt_level'] == '3'
        assert executable['compilerProfile']['debug_assertions'] is False
        assert executable['compilerProfile']['test'] is False
    admission = read(profile['releaseSemanticAdmission']['path'])
    assert admission['status'] == 'PASS_CURRENT_RELEASE_SEMANTIC_RUNTIME_SCOPE'
    assert admission['build'] == profile['releaseBuild']
    assert admission['failures'] == admission['skips'] == []
    for p, digest in admission['bindings'].items():
        bind(p, digest)
    return release


def geometry(value, row, title, size=(1280, 720)):
    assert (value['pid'], value['birth']) == (row['pid'], row['birth'])
    assert value['visible'] is True and value['dpi'] == 96
    assert (value['width'], value['height']) == size
    assert value['selectedTitle'] == title
    candidates = [w for w in value['ownedVisibleCandidates'] if w['visible'] and w['title'] == title]
    assert len(candidates) == 1 and candidates[0]['hwnd'] == value['hwnd']


def validate_row(row, samples, profile, title):
    assert row['status'] == 'PASS', 'Terminal PASS required'
    assert row['mode'] == 'FULL_DURATION_FUNCTIONAL_RUN', 'Short action preflight is not a long run'
    assert row['elapsedMs'] >= profile['durationSeconds'] * 1000, 'Actual elapsed duration is incomplete'
    assert row['samples'] == len(samples)
    assert [s['label'] for s in samples[:2]] == ['initial', 'start'] and samples[-1]['label'] == 'final'
    assert samples[0]['elapsedMs'] is None
    times = [s['elapsedMs'] for s in samples[1:]]
    assert all(isinstance(t, (float, int)) and t >= 0 for t in times)
    assert all(a < b for a, b in zip(times, times[1:]))
    assert times[-1] >= row['elapsedMs']
    intervals = [s for s in samples if s['label'] == 'interval']
    assert len(intervals) >= profile['durationSeconds'] // profile['sampleSeconds'] - 1, 'Missing scheduled interval observations'
    for ordinal, sample in enumerate(intervals, 1):
        due = ordinal * profile['sampleSeconds'] * 1000
        assert due <= sample['elapsedMs'] < due + 2 * profile['sampleSeconds'] * 1000
    assert row['args'] == ['--observe-player-resource-decode', 'native-player-live-decode/1', '--player-control-stdio', 'native-player-control/13']
    geometry(row['windowPlacement'], row, title)
    owners = {}
    previous = None
    for sample in samples:
        frame, renderer = sample['frame'], sample['renderer']
        assert frame['status'] == 'FRAME_UPLOADS_OBSERVED' and renderer['status'] == 'RENDERER_OBSERVED'
        assert frame['owner'] == renderer['owner'] == row['owner']
        f, r = frame['data'], renderer['data']
        assert f['format'] == 'native-player-frame-upload-events/1'
        assert f['outcome'] == 'PRESENTED_OR_OFFSCREEN_RENDERED' and f['complete'] is True
        assert f['error'] is None and f['droppedEvents'] == 0
        assert r['format'] == 'native-player-renderer-resources/3' and r['complete'] is True
        assert r['droppedRecords'] == r['drawItemsTruncated'] == 0 and r['sourceAliasesTruncated'] is False
        current = (f['context']['sourceTick'], f['context']['renderAttempt'])
        assert all(isinstance(x, int) and x > 0 for x in current)
        if sample['label'] == 'interval' and previous:
            assert all(a > b for a, b in zip(current, previous)), 'Authoritative Tick/render made no progress'
        previous = current
        geometry(sample['geometry'], row, title)
        control = sample['control']
        assert control['status'] == 'attached'
        assert control['pendingRequests'] == control['bufferedBytes'] == 0 and control['timerActive'] is False
        processes = sample['processes']
        assert (processes['root']['pid'], processes['root']['birth']) == (row['pid'], row['birth'])
        assert processes['afterNs'] >= processes['beforeNs']
        for owner in processes['processes']:
            if owner['status'] == 'MEASURED':
                owners[(owner['pid'], owner['birth'])] = {k: owner[k] for k in ['pid', 'birth', 'name']}
    assert [e['kind'] for e in row['events']] == [e['kind'] for e in profile['events']]
    for event, planned in zip(row['events'], profile['events'], strict=True):
        assert event['status'] == 'PASS'
        assert planned['atSeconds'] * 1000 <= event['startedMs'] <= event['completedMs'] <= row['elapsedMs']
        matching = [s for s in samples if s['label'] == 'after-' + event['kind']]
        assert len(matching) == 1 and event['startedMs'] <= matching[0]['elapsedMs'] <= event['completedMs']
    audio, surface = row['events']
    initial = row['initialAudio']
    assert initial['status'] == audio['audio']['status'] == 'ready'
    assert initial['error'] is audio['audio']['error'] is None
    assert initial['selected'] and initial['selected'] == audio['audio']['selected']
    assert initial['hostSession'] == audio['audio']['hostSession']
    assert audio['audio']['generation'] > initial['generation']
    geometry(surface['expanded'], row, title, (1281, 721))
    geometry(surface['restored'], row, title)
    assert any(t['role'] != 'shadow-depth' and (t['width'], t['height']) == (1281, 721) for t in surface['expandedTargets'])
    assert surface['restoredTargets'] == samples[0]['renderer']['data']['frameTargets']
    recovered = next(s for s in samples if s['label'] == 'after-surface-target-rebuild')['renderer']['data']
    assert recovered['frameTargets'] == surface['restoredTargets']
    assert recovered['frameTargetPayloadBytes'] == samples[0]['renderer']['data']['frameTargetPayloadBytes']
    assert row['close']['status'] == 'CLOSED' and row['close']['owner'] == row['owner']
    assert row['close']['error'] is None
    for key in ['teardownComplete', 'workerReleased', 'audioReleased', 'rendererReleased', 'windowReleased']:
        assert row['close']['data'][key] is True
    assert row['close']['data']['tick'] >= samples[-1]['frame']['data']['context']['sourceTick']
    assert row['applicationExit'] == {'code': 0, 'signal': None} and not row.get('forcedCleanup')
    assert row['retirement'] == {'checked': len(owners), 'alive': []}
    assert row['packagePreserved'] is True
    for key in ['startImage', 'endImage']:
        geometry(row[key]['geometry'], row, title)
    return dict(preset=row['preset'], elapsedMs=row['elapsedMs'], samples=len(samples), scheduledIntervals=len(intervals),
                events=[{k: e[k] for k in ['kind', 'status', 'completedMs']} for e in row['events']],
                observedOwners=list(owners.values()), fullTeardownWitness=True)


def main():
    gate_path = Path(sys.argv[1]).resolve(); gate = read(gate_path)
    assert gate['task'] == 'P91-01-player-long-run' and gate['status'] == 'PASS'
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert len(gate['cases']) == 1
    case = gate['cases'][0]; details = case['details']
    assert case['status'] == 'PASS' and details['preflightOnly'] is False
    assert details['requiredMs'] == 3600000
    bindings = {}

    def bind(path, expected=None):
        p = str((ROOT / path).resolve())
        if p not in bindings:
            bindings[p] = sha(p)
        if expected is not None:
            assert bindings[p] == expected, p
        return p

    bind(__file__); bind(gate_path)
    for field in ['hashes', 'artifactHashes']:
        for p, digest in gate[field].items():
            bind(p, digest)
    raws = [Path(p) for p in gate['artifactHashes'] if Path(p).name == 'observations.json']
    assert len(raws) == 1
    raw_path = raws[0]; row = read(raw_path)
    prepared_path = raw_path.parent / 'prepared.json'
    assert str(prepared_path) in bindings
    prepared = read(prepared_path)
    assert prepared['preflight'] is False and prepared['prepareOnly'] is False
    profile = read(bind(prepared['profile']['path'], prepared['profile']['sha256']))
    assert profile['identity'] == 'r18-player-long-run/4'
    assert profile['durationSeconds'] == 3600 and profile['sampleSeconds'] == 30
    release = validate_release_binding(profile, bind)
    assert row['requiredPresets'] == prepared['requiredPresets'] == profile['presets']
    assert row['preset'] == prepared['preset'] == case['id'] and row['preset'] in profile['presets']
    seed_ref = profile['sourceJourney']; seeds = read(bind(seed_ref['path'], seed_ref['sha256']))
    seed = next(s for s in seeds if s['id'] == row['preset'])
    assert seed['status'] == 'PASS' and prepared['packageFiles'] == seed['build']['files']
    if release:
        assert seed['build']['profile'] == 'release' and seed['build']['ok'] is True
        player = next(x for x in release['executables'] if x['name'] == 'ai-game-player')
        bind(prepared['executable'], player['sha256'])
        semantic = seed['semanticAdmission']
        admission_row = read(bind(semantic['path'], semantic['sha256']))
        assert admission_row['status'] == 'PASS' and admission_row['build'] == seed['build']
    for p, digest in seed['build']['files'].items():
        bind(raw_path.parent / 'portable' / p, digest)
    title = read(raw_path.parent / 'portable/game/player-package.json')['project']['name']
    sample_path = raw_path.parent / 'samples.jsonl'
    assert str(sample_path) in bindings
    samples = [json.loads(line) for line in sample_path.read_text(encoding='utf8').splitlines()]
    result = validate_row(row, samples, profile, title)
    assert details['elapsedMs'] == row['elapsedMs'] and details['samples'] == len(samples)
    assert details['normalExit'] and details['teardownWitness'] and details['packagePreserved']
    import psutil
    for owner in result['observedOwners']:
        try:
            process = psutil.Process(owner['pid'])
            assert process.create_time() != owner['birth'] or not process.is_running(), owner
        except psutil.NoSuchProcess:
            pass
    for key in ['startImage', 'endImage']:
        bind(row[key]['path'], row[key]['sha256'])
    base = ROOT / 'artifacts/engine-functional/r18-player-long-run'
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=base)) / 'record.json'
    record = dict(identity='r18-player-long-run-verification/1', status='PASS_EXECUTED_FUNCTIONAL_DURATION_SCOPE',
                  gate=dict(path=str(gate_path), sha256=sha(gate_path)), row=result, failures=[], skips=[], bindings=bindings,
                  releaseBuild=profile.get('releaseBuild'), releaseSemanticAdmission=profile.get('releaseSemanticAdmission'),
                  requiredPresets=profile['presets'], executedPresets=[row['preset']], originalCaseComplete=False,
                  qualification='NOT_RUN', formalAdmission=False, formalTasksPromoted=0,
                  limits=['One preset is not the complete Studio and Player matrix.',
                          'Sampled process counters and renderer logical payload do not prove full transient peaks, physical VRAM or calibrated memory trends.',
                          'Frame-upload coverage exclusions remain; no complete animation upload attribution, GPU timing or physical-input latency qualification.',
                          'Same-output audio recovery is not second-physical-output coverage. Surface resizing is not physical GPU loss.'])
    out.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(dict(path=str(out), sha256=sha(out), status=record['status'], preset=row['preset'], bindings=len(bindings))))


if __name__ == '__main__':
    main()
