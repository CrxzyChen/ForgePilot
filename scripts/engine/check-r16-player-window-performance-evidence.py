"""Independent raw-frame/process accounting and terminal audio-owner validation."""
import copy
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import traceback

source = Path(sys.argv[1])
base = Path('artifacts/engine-functional/r16-player-window-performance-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-player-window-performance-evidence/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'scope': 'Actual current-scale Release callback/GPU-main-pass/process layer; not composed visibility, endpoint sound or complete round acceptance.',
          'cases': [], 'hashes': {}}


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def cursors(trace, last_tick):
    assert trace['status'] == 'complete' and trace['retired'] and not trace['truncated'] and not trace['clockFailed'] and trace['failure'] is None
    rows = trace['records']
    assert 0 < len(rows) <= trace['limit'] == 2048
    assert [r['sequence'] for r in rows] == list(range(len(rows)))
    assert len({(r['session'], r['execution']) for r in rows}) == 1
    live, started, stopped = set(), set(), set()
    for r in rows:
        assert int(r['unixAfterNs']) >= int(r['unixBeforeNs'])
        if r['stage'] == 'device-start-accepted':
            voice = r['voice']['id']
            assert voice not in live and voice not in started and r['tick'] <= 120
            live.add(voice)
            started.add(voice)
        elif r['stage'] == 'device-stop-issued':
            voice = r['voice']['id']
            assert voice in live and voice not in stopped and r['tick'] >= last_tick
            assert r['reason'] == 'output-stop'
            live.remove(voice)
            stopped.add(voice)
        elif r['stage'] == 'device-batch-committed':
            assert r['liveVoices'] == len(live)
    expected = {'voice:neutral-' + str(i).zfill(2) for i in range(32)}
    assert started == stopped == expected and not live


try:
    receipt = json.loads(source.read_text(encoding='utf-8'))
    assert receipt['status'] == 'PASS' and not receipt['failures'] and not receipt['skips'] and not receipt['changedInputs']
    assert len(receipt['cases']) == 3 and all(c['status'] == 'PASS' for c in receipt['cases'])
    assert [c['details']['repetition'] for c in receipt['cases']] == [0, 1, 2]
    report['hashes'] = {**receipt['hashes'], **receipt['artifactHashes']}
    for p, expected in report['hashes'].items():
        assert digest(p) == expected, 'CHANGED_INPUT: ' + p
    report['hashes'][str(source)] = digest(source)
    report['hashes'][__file__] = digest(__file__)
    paths = {Path(p).resolve() for p in receipt['artifactHashes']}
    root = next(p.parent for p in paths if p.name == 'raw-0.json')
    contract = json.loads(Path('docs/design/R16-MEASUREMENT-CONTRACT.json').read_text(encoding='utf-8'))
    assert json.loads((root / 'hardware.json').read_text())['id'] == contract['reference']['id']
    report['cases'].append({'id': 'current-source-Release-build-raw-artifacts-reference', 'status': 'PASS'})
    measured = []
    scales = set()
    identities = set()
    actual_audio = None
    for repetition, case in enumerate(receipt['cases']):
        p = root / ('raw-' + str(repetition) + '.json')
        assert p.resolve() in paths
        raw = json.loads(p.read_text(encoding='utf-8'))
        assert raw['end']['code'] == 0 and raw['end']['signal'] is None
        output = [json.loads(line) for line in raw['stdout'].splitlines()]
        r = next(row for row in output if row['kind'] == 'ai-game-player/window-smoke')
        audio = next(row for row in output if row['kind'] == 'native-audio-cursor-trace/1')
        trace = raw['traces']
        assert [t['sequence'] for t in trace] == list(range(len(trace)))
        assert not any(t['stage'] == 'trace-truncated' or t['details'].get('failure') for t in trace)
        submitted = [t for t in trace if t['stage'] == 'present-submitted']
        committed = [t for t in trace if t['stage'] == 'inputs-committed']
        assert [t['tick'] for t in committed] == list(range(1, r['ticksExecuted'] + 1))
        profile = r['completeFrameTimings']
        assert profile['status'] == 'MEASURED' and profile['pendingCallbacks'] == 0
        assert profile['completedPresentations'] == len(submitted)
        rows = [row for row in profile['rows'] if row['sampled']]
        assert r['framesPresented'] == len(rows) == 1320
        selected = rows[120:720]
        assert len(selected) == 600 and all(not row['capture'] and row['deviceGeneration'] == 1 for row in selected)
        assert r['gpuFrameTimings']['status'] == 'MEASURED'
        gpu = r['gpuFrameTimings']['samples']
        assert [g['frame'] for g in gpu] == list(range(1, 1321))
        gpu_by_frame = {g['frame']: g['renderPassMs'] for g in gpu}
        cpu_values = [row['hostCompletePresentationMs'] for row in selected]
        gpu_values = [gpu_by_frame[row['presentation']] for row in selected]
        assert all(math.isfinite(v) and v >= 0 for v in cpu_values + gpu_values)
        ui = r['nativeUi']
        scales.add(ui['dpi'])
        assert ui['version'] == 'native-ui-window/2' and ui['viewport'] == [1280, 720]
        assert len([n for n in ui['retained'] if n['id'].startswith('row-')]) == 20
        assert all((t['details']['width'], t['details']['height']) == (1280 * ui['dpi'], 720 * ui['dpi']) for t in submitted)
        assert r['nativeUiRetirement']['status'] == 'completed' and r['nativeUiRetirement']['after']['closed']
        cursors(audio, submitted[-1]['tick'])
        actual_audio = (audio, submitted[-1]['tick'])
        observations = sorted(raw['observations'], key=lambda o: o['requested']['frame'])
        assert [o['requested']['frame'] for o in observations] == [160, 400, 640, 880, 1200]
        identity = raw['identity']
        identities.add((identity['pid'], identity['startUtcTicks']))
        for o in observations:
            assert len(o['os']['processes']) == 1
            process = o['os']['processes'][0]
            assert process['status'] == o['summary']['processStatus'] == 'MEASURED'
            assert (process['pid'], process['startUtcTicks']) == (identity['pid'], identity['startUtcTicks'])
            for field, key in [('cpuMs', 'cpuMs'), ('rssBytes', 'rssBytes'), ('peakRssBytes', 'peakRssUpperBoundBytes')]:
                assert process[field] == o['summary'][key]
            assert int(process['observedUtcBefore']) <= int(process['observedUtcAfter'])
            assert o['requested']['frame'] <= o['completed']['frame'] and o['requested']['tick'] <= o['completed']['tick']
        warm, last = observations[0], observations[-1]
        assert warm['requested']['tick'] >= 120
        minimum = last['requested']['tick'] - warm['completed']['tick']
        maximum = last['completed']['tick'] - warm['requested']['tick']
        assert 600 <= minimum <= maximum
        delta = last['summary']['cpuMs'] - warm['summary']['cpuMs']
        values = {'frameProcessingP95Ms': sorted(cpu_values)[569], 'gpuMainPassP95Ms': sorted(gpu_values)[569],
                  'meanProcessCpuMsPerTick': delta / minimum,
                  'playerPeakRssMiB': max(o['summary']['peakRssUpperBoundBytes'] for o in observations) / 1048576,
                  'warmRssGrowthMiB': max(o['summary']['rssBytes'] - warm['summary']['rssBytes'] for o in observations) / 1048576}
        detail = case['details']
        assert values == detail['values'] and not detail['failures']
        assert detail['sourceTickInterval'] == [minimum, maximum]
        assert detail['processCpuPerTickInterval'] == [delta / maximum, delta / minimum]
        assert all(math.isfinite(v) and 0 <= v <= contract['budgets'][k] for k, v in values.items())
        assert detail['afterExit']['processes'][0]['status'] == 'NOT_RUN'
        assert 'rssBytes' not in detail['afterExit']['processes'][0]
        assert detail['qualification'] == 'NOT_RUN'
        measured.append(values)
    assert len(identities) == 3
    report['cases'].append({'id': 'three-full1320-frame-runs-exact600-frame-GPU-pairing', 'status': 'PASS',
                            'actualDpi': sorted(scales), 'totalSampledPresentations': 3960, 'qualifiedLayerFrames': 1800,
                            'visibility': 'NOT_RUN_COMPOSED_PIXELS_REQUIRED'})
    report['cases'].append({'id': 'raw-process-brackets-and-unchanged-budgets-recomputed', 'status': 'PASS',
                            'maxima': {k: max(v[k] for v in measured) for k in measured[0]},
                            'scope': 'Callback wall time is not OS CPU. GPU main pass is not compositor. Five RSS samples, OS lifetime peak and conservative recorded progress brackets only.'})
    audio, last_tick = actual_audio
    for change in ['duplicate-start', 'missing-stop', 'wrong-batch-count']:
        value = copy.deepcopy(audio)
        if change == 'duplicate-start':
            starts = [r for r in value['records'] if r['stage'] == 'device-start-accepted']
            starts[1]['voice']['id'] = starts[0]['voice']['id']
        elif change == 'missing-stop':
            next(r for r in value['records'] if r['stage'] == 'device-stop-issued')['stage'] = 'unrecognized'
        else:
            next(r for r in value['records'] if r['stage'] == 'device-batch-committed')['liveVoices'] += 1
        try:
            cursors(value, last_tick)
        except AssertionError:
            continue
        raise AssertionError('CORRUPTED_CURSOR_TRACE_ACCEPTED: ' + change)
    report['cases'].append({'id': 'actual32-cursor-terminal-retirement-and-three-corruptions-rejected', 'status': 'PASS',
                            'actualRuns': 3, 'offlineNegatives': 3, 'endpointSignal': 'NOT_RUN'})
    historical_path = Path('artifacts/engine-functional/R16/player-window-performance/run-eBSeeM/result.json')
    historical = json.loads(historical_path.read_text(encoding='utf-8'))
    snapshots = {
        Path('scripts/engine/check-r16-player-window-performance.ts').resolve(): Path('artifacts/engine-functional/r16-player-window-performance/run-TZnTUM/runner-before-close-predicate-fix.ts'),
        Path('docs/testing/R16-PLAYER-WINDOW-PERFORMANCE.json').resolve(): Path('artifacts/engine-functional/r16-player-window-performance/run-TZnTUM/contract-before-close-predicate-fix.json'),
    }
    assert historical['status'] == 'FAIL' and len(historical['failures']) == 3 and not historical['changedInputs']
    assert all("'device-stop-issued'" in c['error'] and "'device-batch-committed'" in c['error'] for c in historical['cases'])
    for p, h in {**historical['hashes'], **historical['artifactHashes']}.items():
        actual = snapshots.get(Path(p).resolve(), Path(p))
        assert digest(actual) == h, 'HISTORICAL_SOURCE_OR_ARTIFACT_CHANGED: ' + str(actual)
        report['hashes'][str(actual)] = h
    report['hashes'][str(historical_path)] = digest(historical_path)
    report['cases'].append({'id': 'all-three-original-close-predicate-failures-and-source-snapshots-preserved', 'status': 'PASS'})
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
