"""Recompute causal input, decoded RGB changes and upper bounds from raw receipts."""
import hashlib
import json
from pathlib import Path
import struct
import sys
import tempfile
import traceback
import zlib

source = Path(sys.argv[1])
base = Path('artifacts/engine-functional/r16-player-input-latency-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-player-input-latency-evidence/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'scope': 'Current-DPI Release posted-input/composed-RGB upper bounds only; not physical input-to-photon or full R16.',
          'cases': [], 'hashes': {}}


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def pixels(path, sample):
    data = Path(path).read_bytes()
    assert data[:8] == b'\x89PNG\r\n\x1a\n'
    offset, compressed, header = 8, b'', None
    while offset < len(data):
        length = struct.unpack('>I', data[offset:offset + 4])[0]
        kind = data[offset + 4:offset + 8]
        value = data[offset + 8:offset + 8 + length]
        crc = struct.unpack('>I', data[offset + 8 + length:offset + 12 + length])[0]
        assert zlib.crc32(kind + value) & 0xffffffff == crc
        if kind == b'IHDR':
            header = struct.unpack('>IIBBBBB', value)
        elif kind == b'IDAT':
            compressed += value
        elif kind == b'IEND':
            assert offset + 12 == len(data)
        offset += 12 + length
    assert header == (sample['width'], sample['height'], 8, 2, 0, 0, 0)
    width, height = header[:2]
    raw = zlib.decompress(compressed)
    assert len(raw) == height * (width * 3 + 1)
    rows = [raw[y * (width * 3 + 1):(y + 1) * (width * 3 + 1)] for y in range(height)]
    assert all(row[0] == 0 for row in rows)
    rgb = b''.join(row[1:] for row in rows)
    assert hashlib.sha256(rgb).hexdigest() == sample['sha256']
    assert int(sample['startedNs']) <= int(sample['completedNs'])
    return rgb


try:
    receipt = json.loads(source.read_text(encoding='utf-8'))
    assert receipt['status'] == 'PASS' and not receipt['failures'] and not receipt['skips'] and not receipt['changedInputs']
    assert len(receipt['cases']) == 3 and all(c['status'] == 'PASS' for c in receipt['cases'])
    report['hashes'] = {**receipt['hashes'], **receipt['artifactHashes']}
    for p, h in report['hashes'].items():
        assert digest(p) == h, 'CHANGED_SOURCE_OR_ARTIFACT: ' + p
    report['hashes'][str(source)] = digest(source)
    report['hashes'][__file__] = digest(__file__)
    bound = {Path(p).resolve() for p in receipt['artifactHashes']}
    contract = json.loads(Path('docs/design/R16-MEASUREMENT-CONTRACT.json').read_text(encoding='utf-8'))
    root = Path(receipt['cases'][0]['details']['destination']).parent
    assert json.loads((root / 'hardware.json').read_text())['id'] == contract['reference']['id']
    report['cases'].append({'id': 'current-source-Release-build-reference-and-all-artifact-hashes', 'status': 'PASS'})
    p95s, maxima, identities, scales = [], [], set(), set()
    for repetition, case in enumerate(receipt['cases']):
        detail = case['details']
        assert detail['repetition'] == repetition and detail['qualification'] == 'NOT_RUN'
        directory = Path(detail['destination'])
        assert (directory / 'result.json').resolve() in bound
        measured = json.loads((directory / 'result.json').read_text(encoding='utf-8'))
        process = json.loads((directory / 'process.json').read_text(encoding='utf-8'))
        assert process['exit'] == 0 and not process.get('error')
        assert measured['status'] == 'PASS' and not measured['failures'] and measured['qualification'] == 'NOT_RUN'
        dpi = measured['dpi']
        assert dpi == detail['dpi'] and measured['clientPhysical'] == [round(1280 * dpi), round(720 * dpi)]
        scales.add(dpi)
        identities.add((measured['pid'], measured['birthFileTime100ns']))
        raw = []
        for line in (directory / 'stderr.jsonl').read_text(encoding='utf-8').splitlines():
            try:
                value = json.loads(line)
            except ValueError:
                continue
            if value.get('kind') == 'native-window-input-trace/1':
                raw.append(value)
        assert raw == measured['trace']
        assert [r['sequence'] for r in raw] == list(range(len(raw)))
        assert all(r['stage'] != 'trace-truncated' and not (r.get('details') or {}).get('failure') for r in raw)
        assert all(int(r['clockBridge']['unixBeforeNs']) <= int(r['clockBridge']['unixAfterNs']) for r in raw)
        decisions = [r for r in raw if r['stage'] == 'input-decision']
        commits = [r for r in raw if r['stage'] == 'inputs-committed']
        assert [r['tick'] for r in commits] == list(range(1, commits[-1]['tick'] + 1))
        assert len(decisions) == 21
        assert decisions[0] == measured['baseline']['setupDecision'] and decisions[0]['tick'] >= 120
        for index, decision in enumerate(decisions):
            d = decision['details']
            assert d['accepted'] and d['action'] == 'ui:activate' and d['value'] == 1
            assert d['receipt']['accepted'] and d['receipt']['action'] == 'ui:activate' and d['receipt']['value'] == 1
            assert d['receipt']['sequence'] == index + 1
            associated = [r for r in commits if index + 1 in r['details']['sequences']]
            assert len(associated) == 1 and associated[0]['sequence'] > decision['sequence']
            assert associated[0]['tick'] > decision['tick']
        baseline = pixels(measured['baseline']['png'], measured['baseline'])
        previous_end = int(measured['baseline']['completedNs'])
        assert len(measured['actions']) == detail['actions'] == 20
        upper = []
        for index, action in enumerate(measured['actions']):
            assert action['id'] == index + 1 and action['kind'] == ['pointer', 'enter', 'space'][index % 3]
            assert action['expectedText'] == '\u89e6\u53d1' + str(index + 2)
            assert action['decision'] == decisions[index + 1]
            associated = [r for r in commits if index + 2 in r['details']['sequences']]
            assert associated == [action['commit']]
            assert action['previousRgbSha256'] == hashlib.sha256(baseline).hexdigest()
            start = int(action['startedNs'])
            assert start > previous_end
            accepted = action['acceptedCapture']
            assert accepted == action['attempts'][-1]
            attempt_end = start
            for attempt in action['attempts']:
                assert attempt_end <= int(attempt['startedNs']) <= int(attempt['completedNs'])
                assert attempt['areaLogical'] == [56, 104, 128, 24]
                assert [attempt['width'], attempt['height']] == [round(128 * dpi), round(24 * dpi)]
                attempt_end = int(attempt['completedNs'])
            assert all(a['changedPixels'] < 4 for a in action['attempts'][:-1])
            rgb = pixels(action['acceptedPng'], accepted)
            stable = pixels(action['stableCapture']['png'], action['stableCapture'])
            assert rgb == stable
            assert int(action['stableCapture']['startedNs']) > int(accepted['completedNs'])
            changes = [p for p in range(len(rgb) // 3) if rgb[p * 3:p * 3 + 3] != baseline[p * 3:p * 3 + 3]]
            columns = sorted({p % accepted['width'] for p in changes})
            assert len(changes) == accepted['changedPixels'] >= 4 and columns == accepted['changedColumns']
            assert all(round(24 * dpi) <= x < accepted['width'] - round(8 * dpi) for x in columns)
            milliseconds = (int(accepted['completedNs']) - start) / 1_000_000
            assert milliseconds == action['upperBoundMs'] and 0 < milliseconds < 2000
            upper.append(milliseconds)
            previous_end = int(action['stableCapture']['completedNs'])
            baseline = stable
        for name in ['initialPanel', 'finalPanel']:
            pixels(measured[name]['png'], measured[name])
        p95 = sorted(upper)[18]
        assert p95 == measured['p95UpperBoundMs'] == detail['p95UpperBoundMs'] <= contract['budgets']['inputToComposedPixelP95Ms']
        p95s.append(p95)
        maxima.append(max(upper))
        outputs = [json.loads(line) for line in (directory / 'stdout.jsonl').read_text(encoding='utf-8').splitlines()]
        closed = next(r for r in outputs if r.get('kind') == 'ai-game-player/native-close-probe')
        audio = next(r for r in outputs if r.get('kind') == 'native-audio-cursor-trace/1')
        assert closed == measured['close'] and audio == measured['audio']
        assert closed['ok'] and closed['close']['status'] == 'completed'
        retirement = closed['close']['nativeUiRetirement']
        assert retirement['status'] == 'completed' and retirement['after']['closed'] and retirement['after']['glyphResidency']['entries'] == 0
        assert retirement['before']['activated'] == 21
        visible = [r for r in retirement['before']['retained'] if r['id'].startswith('row-')]
        assert len(visible) == 20 and next(r for r in visible if r['id'] == 'row-000')['text'] == '\u89e6\u53d121'
        assert audio['status'] == 'complete' and audio['retired'] and not audio['truncated'] and not audio['clockFailed'] and audio['failure'] is None
        assert [r['sequence'] for r in audio['records']] == list(range(len(audio['records'])))
        live, starts, stops = set(), set(), set()
        for row in audio['records']:
            if row['stage'] == 'device-start-accepted':
                voice = row['voice']['id']
                assert voice not in starts and row['tick'] <= 120
                starts.add(voice)
                live.add(voice)
            elif row['stage'] == 'device-stop-issued':
                voice = row['voice']['id']
                assert voice in live and voice not in stops and row['reason'] == 'output-stop'
                assert row['tick'] >= measured['actions'][-1]['commit']['tick']
                live.remove(voice)
                stops.add(voice)
            elif row['stage'] == 'device-batch-committed':
                assert row['liveVoices'] == len(live)
        assert starts == stops == {'voice:neutral-' + str(i).zfill(2) for i in range(32)} and not live
    assert len(identities) == 3
    report['cases'].append({'id': 'sixty-unique-accepted-inputs-raw-commit-causality-no-gameplay-leaks', 'status': 'PASS', 'actualDpi': sorted(scales)})
    report['cases'].append({'id': 'sixty-decoded-RGB-transitions-stable-equality-and-unmodified100ms-P95', 'status': 'PASS',
                            'p95UpperBoundMs': p95s, 'maximumUpperBoundMs': maxima, 'physicalInputToPhoton': 'NOT_RUN'})
    report['cases'].append({'id': 'three-complete-UI-and32-audio-cursor-retirements', 'status': 'PASS', 'endpointSignal': 'NOT_RUN'})
    historical_path = Path('artifacts/engine-functional/R16/player-input-latency/run-QMBmA6/result.json')
    historical = json.loads(historical_path.read_text(encoding='utf-8'))
    assert historical['status'] == 'FAIL' and len(historical['failures']) == 2 and not historical['changedInputs']
    assert [c['status'] for c in historical['cases']] == ['FAIL', 'FAIL', 'PASS']
    old_source = Path('scripts/engine/measure-r16-player-input-latency.py').resolve()
    snapshot = Path('artifacts/engine-functional/r16-player-input-latency/run-dD7V0p/helper-before-startup-boundary-fix.py')
    for p, h in {**historical['hashes'], **historical['artifactHashes']}.items():
        actual = snapshot if Path(p).resolve() == old_source else Path(p)
        assert digest(actual) == h, 'HISTORICAL_INPUT_CHANGED: ' + str(actual)
        report['hashes'][str(actual)] = h
    report['hashes'][str(historical_path)] = digest(historical_path)
    report['cases'].append({'id': 'two-original-startup-geometry-failures-and-exact-helper-snapshot-preserved', 'status': 'PASS'})
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
