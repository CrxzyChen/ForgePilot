"""Independent raw-frame/process accounting and terminal audio-owner validation."""
import copy
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import traceback
from PIL import Image

source = Path(sys.argv[1])
base = Path('artifacts/engine-functional/r16-player-composed-performance-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-player-composed-performance-evidence/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'scope': 'Actual100%DPI HWND compositor pixels and separate Release callback/GPU/process layer. No exact compositor/native frame pairing, physical photons, endpoint sound or complete round acceptance.',
          'cases': [], 'hashes': {}}


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def cursors(trace, last_tick):
    assert trace['status'] == 'complete' and trace['retired'] and not trace['truncated'] and not trace['clockFailed'] and trace['failure'] is None
    rows = trace['records']
    assert 0 < len(rows) <= trace['limit'] == 4096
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


def compositor(path, identity, exit_ms):
    capture = json.loads(path.read_text(encoding='utf8'))
    assert capture['status'] == 'PASS' and not capture['failures'] and not capture['skips']
    assert capture['pid'] == identity['pid'] and capture['dpi'] == 1
    birth = str(int(identity['startUtcTicks']) - 504911232000000000)
    assert capture['birthFiletime100ns'] == birth and capture['clientPhysical'] == [1280, 720]
    process = capture['observerProcess']
    assert process['exit'] == 0 and int(process['endedNs']) > int(process['startedNs'])
    events = [json.loads(line) for line in (path.parent/'compositor.stdout.jsonl').read_text().splitlines()]
    assert not (path.parent/'compositor.stderr.jsonl').read_text().strip()
    assert len(events) == 722 and all(e['kind'] == 'owned-window-compositor/1' for e in events)
    ready, frames, complete = events[0], events[1:-1], events[-1]
    assert capture['compositor'] == {'ready': ready, 'frames': frames, 'complete': complete}
    assert ready['stage'] == 'ready' and ready['pid'] == identity['pid'] and ready['birthFiletime100ns'] == birth
    assert int(ready['hwnd']) == capture['hwnd'] and ready['dpi'] == 96
    assert ready['frameLimit'] == 720 and ready['framePoolBuffers'] == 2
    assert int(ready['qpcFrequency']) > 0
    left, top, right, bottom = ready['extendedBounds']
    origin_x, origin_y = ready['clientOrigin']
    assert ready['contentSize'] == [right-left, bottom-top]
    assert ready['panelCrop'] == [origin_x-left+40, origin_y-top+40, 640, 580]
    previous = 0
    bridges = [ready['bridge']]
    for index, frame in enumerate(frames, 1):
        assert frame['stage'] == 'frame' and frame['index'] == index
        stamp = int(frame['compositorTime100ns'])
        assert stamp > previous
        previous = stamp
        assert frame['contentSize'] == ready['contentSize']
        assert frame['path'] == 'frame-' + str(index).zfill(3) + '.png'
        image_path = path.parent/frame['path']
        assert digest(image_path) == frame['pngSha256']
        with Image.open(image_path) as image:
            assert image.size == (608, 24)
            assert hashlib.sha256(image.convert('RGB').tobytes()).hexdigest() == frame['rgbSha256']
        bridges.append(frame['bridge'])
    assert len(list(path.parent.glob('frame-*.png'))) == 720
    assert len(frames[:120]) == 120 and len(frames[120:]) == 600
    for bridge in bridges:
        assert int(bridge['unixBeforeNs']) <= int(bridge['unixAfterNs']) < int(exit_ms)*1000000
    assert all(int(b['qpc']) > int(a['qpc']) for a, b in zip(bridges, bridges[1:]))
    assert complete['stage'] == 'complete' and complete['frames'] == 720
    assert complete['warm'] == 120 and complete['measured'] == 600 and complete['emptyPolls'] >= 0
    assert complete['ownerStillLive'] and complete['sessionClosed'] and complete['poolClosed']
    static = []
    for name in ['gdi-before', 'panel-001', 'panel-120', 'panel-720', 'gdi-after']:
        with Image.open(path.parent/(name+'.png')) as image:
            assert image.size == (640, 580)
            rgb = image.convert('RGB')
            assert [list(rgb.getpixel(point)) for point in [(22,554),(34,554),(22,566),(34,566)]] == [[255,0,0],[0,255,0],[0,0,255],[255,255,255]]
            static.append({'name': name, 'rgbSha256': hashlib.sha256(rgb.crop((16,88,624,112)).tobytes()).hexdigest()})
    assert static == capture['staticPatch'] and len({r['rgbSha256'] for r in static}) == 1
    return {'frames': 720, 'warm': 120, 'measured': 600,
            'durationSeconds': (int(frames[-1]['compositorTime100ns'])-int(frames[0]['compositorTime100ns']))/10000000,
            'distinctPixelStates': len({r['rgbSha256'] for r in frames}),
            'identity': identity, 'scope': 'Strictly increasing compositor timestamps; identical steady pixels allowed. No photon or exact native-frame association.'}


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
    previous_exit_ms = 0
    for repetition, case in enumerate(receipt['cases']):
        p = root / ('raw-' + str(repetition) + '.json')
        assert p.resolve() in paths
        raw = json.loads(p.read_text(encoding='utf-8'))
        assert raw['end']['code'] == 0 and raw['end']['signal'] is None
        output = [json.loads(line) for line in raw['stdout'].splitlines()]
        r = next(row for row in output if row.get('kind') == 'ai-game-player/window-smoke')
        audio = next(row for row in output if row.get('kind') == 'native-audio-cursor-trace/1')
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
        assert r['nativeUiRetirement']['after']['glyphResidency'] == {'entries': 0, 'leasedEntries': 0, 'payloadBytes': 0}
        cursors(audio, submitted[-1]['tick'])
        actual_audio = (audio, submitted[-1]['tick'])
        observations = sorted(raw['observations'], key=lambda o: o['requested']['frame'])
        assert [o['requested']['frame'] for o in observations] == [160, 400, 640, 880, 1200]
        identity = raw['identity']
        identities.add((identity['pid'], identity['startUtcTicks']))
        birth_ms = (int(identity['startUtcTicks']) - 621355968000000000) / 10000
        assert previous_exit_ms < birth_ms < raw['end']['exitUnixMs']
        previous_exit_ms = raw['end']['exitUnixMs']
        requests, replies = raw['inventoryRequests'], raw['inventoryReplies']
        emitted = [row for row in output if row.get('protocol') == 'native-audio-device/1']
        assert emitted[0]['requestId'] == 'device:attached' and emitted[1:] == replies
        assert 1 <= len(replies) == len(requests) <= 3
        prior = emitted[0]
        for i, (request, reply) in enumerate(zip(requests, replies)):
            assert request['request'] == {'protocol': 'native-audio-device/1', 'requestId': 'performance:inventory-' + str(i),
                'hostSession': prior['hostSession'], 'inventoryRevision': prior['inventoryRevision'], 'operation': {'op': 'inventory'}}
            assert reply['requestId'] == request['request']['requestId'] and reply['hostSession'] == prior['hostSession']
            assert request['clock']['tick'] >= 120
            if i < len(replies)-1: assert reply['error']['code'] == 'NATIVE_AUDIO_INVENTORY_STALE'
            prior = reply
        inventory = replies[-1]
        assert inventory['error'] is None and inventory['status'] == 'ready' and inventory['generation'] == 1
        assert any(device['available'] and device['id'] == inventory['selected'] for device in inventory['devices'])
        assert inventory == case['details']['inventory']
        assert '--audio-device-stdio' in raw['args']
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
        captured = compositor(Path(raw['captureReceipt']), identity, raw['end']['exitUnixMs'])
        assert raw['composition']['code'] == 0
        assert detail['composedWarmFrames'] == 120 and detail['composedMeasuredFrames'] == 600
        assert Path(detail['captureReceipt']).resolve() == Path(raw['captureReceipt']).resolve()
        report['cases'].append({'id': 'owned-HWND-720-compositor-frames-repetition-' + str(repetition), 'status': 'PASS', **captured})
        measured.append(values)
    assert len(identities) == 3
    report['cases'].append({'id': 'three-full1320-frame-runs-exact600-frame-GPU-pairing', 'status': 'PASS',
                            'actualDpi': sorted(scales), 'totalSampledPresentations': 3960, 'qualifiedLayerFrames': 1800,
                            'visibility': 'Separately audited HWND capture; no native-frame/compositor-ID pairing'})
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
    snapshot_options = {}
    for manifest in [
        Path('artifacts/engine-functional/r16-player-composed-performance/run-4XJdFu/preserved-observer/manifest.json'),
        Path('artifacts/engine-functional/r16-player-composed-performance/run-uISyer/preserved-profile-request/manifest.json'),
        Path('artifacts/engine-functional/r16-player-composed-performance/run-usvvtO/preserved-before-device-inventory/manifest.json'),
    ]:
        entries = json.loads(manifest.read_text())
        report['hashes'][str(manifest)] = digest(manifest)
        for original, item in entries.items():
            assert digest(item['snapshot']) == item['sha256']
            snapshot_options[(Path(original).resolve(), item['sha256'])] = Path(item['snapshot'])
    for gate_name, raw_name, reason in [('run-WZ5Qef', 'run-4XJdFu', 'empty-pool'), ('run-6fVDlr', 'run-uISyer', 'profile-deadline')]:
        historical_path = Path('artifacts/engine-functional/R16/player-composed-performance') / gate_name / 'result.json'
        historical = json.loads(historical_path.read_text())
        assert historical['status'] == 'FAIL' and len(historical['failures']) == 3
        assert not historical['changedInputs'] and not historical['skips']
        for path, sha in {**historical['hashes'], **historical['artifactHashes']}.items():
            actual = snapshot_options.get((Path(path).resolve(), sha), Path(path))
            assert digest(actual) == sha, 'HISTORICAL_INPUT_CHANGED: ' + str(actual)
            report['hashes'][str(actual)] = sha
        report['hashes'][str(historical_path)] = digest(historical_path)
        historical_root = Path('artifacts/engine-functional/r16-player-composed-performance') / raw_name
        for i in range(3):
            capture_root = historical_root / ('capture-' + str(i))
            capture = json.loads((capture_root/'result.json').read_text())
            events = [json.loads(line) for line in (capture_root/'compositor.stdout.jsonl').read_text().splitlines()]
            if reason == 'empty-pool':
                assert capture['status'] == 'FAIL' and len(events) == 1 and events[0]['stage'] == 'ready'
                assert not list(capture_root.glob('frame-*.png'))
                assert '0x00000000' in (capture_root/'compositor.stderr.jsonl').read_text()
            else:
                assert capture['status'] == 'PASS' and len(events) == 722
                failed_raw = json.loads((historical_root/('raw-' + str(i) + '.json')).read_text())
                assert failed_raw['end']['code'] == 1
                assert 'timed out before presenting required frames: frames=1799' in failed_raw['stderr']
                assert failed_raw['args'][-2:] == ['--profile-frames', '3600']
        report['cases'].append({'id': 'three-' + reason + '-failures-original-sources-and-artifacts-preserved', 'status': 'PASS'})
    prior_path = Path('artifacts/engine-functional/R16/player-composed-performance/run-DrMKuL/result.json')
    prior = json.loads(prior_path.read_text())
    assert prior['status'] == 'PASS' and len(prior['cases']) == 3 and not prior['changedInputs']
    for path, sha in {**prior['hashes'], **prior['artifactHashes']}.items():
        actual = snapshot_options.get((Path(path).resolve(), sha), Path(path))
        assert digest(actual) == sha
        report['hashes'][str(actual)] = sha
    report['hashes'][str(prior_path)] = digest(prior_path)
    for i in range(3):
        prior_raw = json.loads((Path('artifacts/engine-functional/r16-player-composed-performance/run-usvvtO')/('raw-' + str(i) + '.json')).read_text())
        assert '--audio-device-stdio' not in prior_raw['args']
        assert not any(json.loads(line).get('protocol') == 'native-audio-device/1' for line in prior_raw['stdout'].splitlines())
    report['cases'].append({'id': 'prior-three-native-compositor-passes-preserved-device-inventory-was-unobserved', 'status': 'PASS',
                            'scope': 'Earlier PASS covered its existing assertions only; device inventory was missing and is not retroactively supplied.'})
    report['cases'].append({'id': 'three-sequential-owned-processes-actual-inventories-and-zero-glyph-retirement', 'status': 'PASS'})
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
