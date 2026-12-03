"""Actual endpoint samples selected solely by the recorded renderer stall clock."""
from array import array
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
from audio2_signal_measurement import fit_tones, check_gain


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


capture_path, signal_path = map(Path, sys.argv[1:])
out = Path(tempfile.mkdtemp(prefix='render-stall-signal-', dir='artifacts/engine-product/N06'))
report = {'identity': 'engine-audio-render-stall-signal/1', 'status': 'FAIL', 'cases': [], 'hashes': {},
          'qualification': 'NOT_RUN', 'listening': 'SEPARATE_PENDING_USER'}
try:
    for p in [capture_path, signal_path]:
        receipt = json.loads(p.read_text(encoding='utf-8'))
        assert receipt['status'] == 'PASS'
        bound = {**receipt['hashes'], **receipt.get('artifactHashes', {})}
        for f, h in bound.items():
            assert sha(f) == h, 'CHANGED_INPUT: ' + f
        report['hashes'].update(bound)
        report['hashes'][str(p)] = sha(p)
    gate = json.loads(capture_path.read_text(encoding='utf-8'))
    signal = json.loads(signal_path.read_text(encoding='utf-8'))
    assert signal['identity'] == 'r16-studio-audio-signal-analysis/1'
    assert len(signal['cases']) == 15 and signal['failures'] == []
    assert signal['hashes'][str(capture_path)] == sha(capture_path)
    root = Path(gate['cases'][0]['details']['destination'])
    capture = json.loads((root / 'result.json').read_text(encoding='utf-8'))
    raw = json.loads((root / 'loopback/capture.json').read_text(encoding='utf-8'))
    samples = array('f', (root / 'loopback/capture.f32le').read_bytes())
    if sys.byteorder != 'little':
        samples.byteswap()
    rate, channels = raw['sampleRate'], raw['channels']
    offset = signal['clockAlignment']['medianOffsetNs']
    duration_ns = 250_000_000
    frames = round(rate * .25)

    def selected(qpc_ns):
        for packet in raw['packets']:
            begin = packet['qpc100ns'] * 100
            delta = qpc_ns - begin
            frame = max(0, (delta * rate + 999_999_999) // 1_000_000_000)
            if frame < packet['frames']:
                actual = begin + frame * 1_000_000_000 // rate
                assert 0 <= actual - qpc_ns <= 1_000_000, 'WINDOW_ALIGNMENT'
                return packet['firstSample'] // channels + frame, actual
        raise AssertionError('MISSING_WINDOW')

    reference_clock = int(next(w for w in signal['windows'] if w['actionTick'] == 60)['windowQpcNs'])
    reference_frame, _ = selected(reference_clock)
    reference = fit_tones(samples, rate, channels, reference_frame, frames)

    def verify(stall, values):
        for state in [stall['before'], stall['after']]:
            assert (state['starts'], state['stops'], state['decodes']) == (32, 0, 4), 'SOURCE_RESTART'
        assert stall['after']['contextTime'] - stall['before']['contextTime'] >= .35, 'DEVICE_CLOCK_STOPPED'
        # Exclude at least 50 ms of the leading edge; never select by amplitude.
        target = int(stall['before']['clock']['unixAfterNs']) - offset + 50_000_000
        end = int(stall['after']['clock']['unixBeforeNs']) - offset
        frame, actual = selected(target)
        assert actual + duration_ns < end - 25_000_000, 'WINDOW_OUTSIDE_STALL'
        measured = fit_tones(values, rate, channels, frame, frames)
        ratios = check_gain(reference, measured, [1, 1, 1, 1])
        return {'startQpcNs': str(actual), 'durationNs': duration_ns,
                'endInsideStallQpcNs': str(end), 'deviceClockAdvanceSeconds': stall['after']['contextTime'] - stall['before']['contextTime'],
                'gainRatios': ratios, 'signal': measured}

    details = verify(capture['renderStall'], samples)
    report['cases'].append({'id': 'actual-250ms-endpoint-window-inside-400ms-renderer-stall', 'status': 'PASS', 'details': details})
    changed = copy.deepcopy(capture['renderStall'])
    changed['after']['starts'] += 1
    try:
        verify(changed, samples)
    except AssertionError as error:
        assert str(error) == 'SOURCE_RESTART'
    else:
        raise AssertionError('DUPLICATE_START_NOT_REJECTED')
    report['cases'].append({'id': 'duplicate-start-evidence-rejected', 'status': 'PASS'})
    silent = array('f', samples)
    begin, _ = selected(int(details['startQpcNs']))
    silent[begin * channels:(begin + frames) * channels] = array('f', [0]) * (frames * channels)
    try:
        verify(capture['renderStall'], silent)
    except AssertionError as error:
        assert str(error) == 'SIGNAL_GAIN_RATIO'
    else:
        raise AssertionError('MISSING_AUDIO_NOT_REJECTED')
    report['cases'].append({'id': 'silent-stall-evidence-rejected', 'status': 'PASS'})
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
for p in [__file__, 'scripts/engine/audio2_signal_measurement.py', 'docs/development/contracts/N06-AUDIO-RENDER-STALL.md']:
    report['hashes'][p] = sha(p)
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json'), 'error': report.get('error')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
