"""Verify a completed ordinary Workbench long run without granting performance qualification."""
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


def zero_queues(state):
    assert state['nativeInput']['queued'] == state['nativeInput']['inFlight'] == 0
    assert state['nativeReleaseControl']['pending'] == 0


def validate_row(row, samples, profile):
    assert row['status'] == 'PASS', 'Terminal PASS required'
    assert row['mode'] == 'LONG_RUN', 'Short action preflight is not a long run'
    assert row['elapsedMs'] >= profile['durationSeconds'] * 1000, 'Actual elapsed duration is incomplete'
    assert row['geometry']['status'] == 'ACTUAL_WINDOW' and row['geometry']['scaleFactor'] == 1
    assert [row['geometry']['contentBounds'][k] for k in ['width', 'height']] == profile['resolution']
    assert row['samples'] == len(samples)
    assert samples[0]['label'] == 'start' and samples[-1]['label'] == 'final-paused'
    times = [s['elapsedMs'] for s in samples]
    assert all(isinstance(t, (int, float)) and t >= 0 for t in times)
    assert all(a < b for a, b in zip(times, times[1:]))
    assert times[-1] >= row['elapsedMs']
    intervals = [s for s in samples if s['label'] == 'interval']
    assert len(intervals) >= profile['durationSeconds'] // profile['sampleSeconds'] - 1, 'Missing scheduled interval observations'
    for ordinal, sample in enumerate(intervals, 1):
        due = ordinal * profile['sampleSeconds'] * 1000
        assert due <= sample['elapsedMs'] < due + 2 * profile['sampleSeconds'] * 1000
    initial_resources = {k: samples[0]['view']['viewport'].get(k) for k in
                         ['animationResourcesReady', 'animationResourceRevisions', 'modelResourcesReady', 'modelResourceKeys']}
    owners = {}
    prior = None
    diagnostics = {}
    for sample in samples:
        state, view, processes = sample['state'], sample['view'], sample['processes']
        assert state['status'] in ['running', 'paused'] and state['tick'] > 0
        assert [round(view['width'] * view['dpr']), round(view['height'] * view['dpr'])] == profile['resolution']
        assert view['resourceError'] is None and view['tick'] > 0
        assert {k: view['viewport'].get(k) for k in initial_resources} == initial_resources
        assert view['viewport']['viewportVisible'] == 'true'
        zero_queues(state)
        assert processes['root']['pid'] == row['mainPid']
        assert processes['root']['birth'] == samples[0]['processes']['root']['birth']
        assert int(processes['afterNs']) >= int(processes['beforeNs'])
        for owner in processes['processes']:
            if owner['status'] == 'MEASURED':
                owners[(owner['pid'], owner['birth'])] = {k: owner[k] for k in ['pid', 'birth', 'name']}
        for diagnostic in state.get('diagnostics', []):
            code = diagnostic['code']; diagnostics[code] = diagnostics.get(code, 0) + 1
        if sample['label'] == 'interval':
            assert state['status'] == 'running'
            if prior and prior['state']['sessionId'] == state['sessionId']:
                assert state['tick'] > prior['state']['tick'] and view['tick'] > prior['view']['tick']
            prior = sample
        else:
            prior = None  # Explicit lifecycle boundaries may reset authoritative Tick.
    events = row['events']
    assert [e['kind'] for e in events] == [e['kind'] for e in profile['events']]
    for event, planned in zip(events, profile['events'], strict=True):
        assert event['status'] == 'PASS'
        assert planned['atSeconds'] * 1000 <= event['startedMs'] <= event['completedMs'] <= row['elapsedMs']
        zero_queues(event['before']); zero_queues(event['recovered'])
        assert event['before']['status'] == event['recovered']['status'] == 'paused'
        if event['kind'] != 'webgl-context-rebuild':
            assert event['recovered']['tick'] == 1 and event['before']['sessionId'] != event['recovered']['sessionId']
    project, resource, source, device, replay = events
    for event in [project, resource]:
        assert event['retirement']['checked'] > 0 and event['retirement']['alive'] == []
    assert resource['rejection']['code'] == 'NATIVE_RESOURCE_HASH_MISMATCH'
    assert resource['failed']['status'] == 'failed' and resource['failed'].get('sessionId') is None
    assert resource['failed']['observation'] is None
    assert source['before']['executionRevision'] != source['revised']['executionRevision']
    assert source['recovered']['executionRevision'] == source['before']['executionRevision']
    assert len({source[k]['sessionId'] for k in ['before', 'revised', 'recovered']}) == 3
    assert {k: device['before'][k] for k in ['sessionId', 'generation', 'tick']} == {k: device['recovered'][k] for k in ['sessionId', 'generation', 'tick']}
    assert device['beforeImage']['sha256'] == device['afterImage']['sha256']
    assert replay['replay']['inputLogId'] == row['baselineReplay']['inputLogId']
    assert replay['replay']['ticks'] == 144 and replay['replay']['hashes'] == row['baselineReplay']['hashes']
    assert [r['tick'] for r in row['baselineReplay']['hashes']] == list(range(1, 145))
    assert all(len(r['sha256']) == 64 for r in row['baselineReplay']['hashes'])
    assert row['sourcePreserved'] and row['stopped']['status'] == 'stopped'
    assert row['applicationExit'] == {'code': 0, 'signal': None}
    assert not row.get('forcedCleanup')
    assert row['allObservedRetirement'] == {'checked': len(owners), 'alive': []}
    assert row['nativeRetirement']['checked'] > 0 and row['nativeRetirement']['alive'] == []
    assert row['finalPaused']['status'] == samples[-1]['state']['status'] == 'paused'
    assert row['finalPaused']['tick'] == samples[-1]['state']['tick'] == samples[-1]['view']['tick']
    zero_queues(row['finalPaused'])
    return dict(preset=row['preset'], elapsedMs=row['elapsedMs'], samples=len(samples), scheduledIntervals=len(intervals),
                events=[dict(kind=e['kind'], status=e['status'], completedMs=e['completedMs']) for e in events],
                observedOwners=list(owners.values()), retainedDiagnosticOccurrences=diagnostics)


def main():
    gate_path = Path(sys.argv[1]).resolve(); gate = read(gate_path)
    assert gate['task'] == 'P91-01-workbench-long-run' and gate['status'] == 'PASS'
    assert gate['failures'] == gate['skips'] == gate['changedInputs'] == []
    assert gate['cases'] and all(c['status'] == 'PASS' and c['details']['preflightOnly'] is False for c in gate['cases'])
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
    raws = [p for p in gate['artifactHashes'] if p.endswith('observations.json')]
    assert len(raws) == 1
    raw_path = Path(raws[0]); raw = read(raw_path)
    assert raw['mode'] == 'FULL_DURATION_FUNCTIONAL_RUN'
    profile = read(bind(raw['profile']))
    assert profile['durationSeconds'] == 3600 and profile['sampleSeconds'] == 30
    assert raw['requiredPresets'] == profile['presets']
    assert raw['selectedPresets'] == [c['id'] for c in gate['cases']] == [r['preset'] for r in raw['rows']]
    seed_ref = profile['sourceJourney']; seeds = read(bind(seed_ref['path'], seed_ref['sha256']))
    rows = []
    import psutil
    for row in raw['rows']:
        sample_path = raw_path.parent / row['preset'] / 'samples.jsonl'
        assert str(sample_path) in {str(Path(p)) for p in gate['artifactHashes']}
        samples = [json.loads(line) for line in sample_path.read_text(encoding='utf8').splitlines()]
        result = validate_row(row, samples, profile)
        details = next(c['details'] for c in gate['cases'] if c['id'] == row['preset'])
        assert details['actualElapsedMs'] == row['elapsedMs'] and details['requiredElapsedMs'] == 3600000
        assert details['samples'] == len(samples) and details['observedOwnersRetired'] == len(result['observedOwners'])
        for owner in result['observedOwners']:
            try:
                p = psutil.Process(owner['pid'])
                assert p.create_time() != owner['birth'] or not p.is_running(), owner
            except psutil.NoSuchProcess:
                pass
        seed = next(s for s in seeds if s['id'] == row['preset'])
        for p, digest in seed['completedSource'].items():
            bind(Path(row['root']) / p, digest)
        for image in [row['startImage'], row['endImage'], row['events'][3]['beforeImage'], row['events'][3]['afterImage']]:
            bind(image['path'], image['sha256'])
        rows.append(result)
    base = ROOT / 'artifacts/engine-functional/r18-workbench-long-run'
    out = Path(tempfile.mkdtemp(prefix='verified-', dir=base)) / 'record.json'
    record = dict(identity='r18-workbench-long-run-verification/1', status='PASS_EXECUTED_FUNCTIONAL_DURATION_SCOPE',
                  gate=dict(path=str(gate_path), sha256=sha(gate_path)), rows=rows, failures=[], skips=[], bindings=bindings,
                  requiredPresets=profile['presets'], executedPresets=raw['selectedPresets'],
                  remainingStudioPresets=[p for p in profile['presets'] if p not in raw['selectedPresets']],
                  originalCaseComplete=False, qualification='NOT_RUN', formalAdmission=False, formalTasksPromoted=0,
                  limits=['One passed preset does not complete the three-preset Studio and independent Player matrix.',
                          'Sampled resource identity, queue and process retirement do not prove bounded memory trends, complete transient peaks or absence of all leaks.',
                          'All runtime over-budget diagnostics remain; no60Hz,physical-input,GPU-frame or Release performance qualification is inferred.',
                          'Controlled WebGL reconstruction is not physical GPU removal. Source and resource recovery does not imply external-I/O rollback.'])
    out.write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(json.dumps(dict(path=str(out), sha256=sha(out), status=record['status'], presets=raw['selectedPresets'], bindings=len(bindings))))


if __name__ == '__main__':
    main()
