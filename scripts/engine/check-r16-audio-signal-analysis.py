"""Numerical regression only; synthetic vectors never count as endpoint evidence."""
import copy
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile
import traceback
from audio2_signal_measurement import fit_tones, check_reference, check_gain, check_quiet_baseline, FREQUENCIES, STEREO_RATIO

rate, frames = 48000, 12000
phases = [.12, 1.4, -.4, .8]


def signal(gains, right=STEREO_RATIO, dc=0):
    samples = []
    for n in range(frames):
        value = sum(.1 * gain * math.sin(2 * math.pi * hz * n / rate + phase) for hz, phase, gain in zip(FREQUENCIES, phases, gains))
        samples.extend([value + dc, value * right + dc])
    return samples


def rejected(fn, code):
    try:
        fn()
    except AssertionError as error:
        assert str(error) == code, (error, code)
        return {'rejected': code}
    raise AssertionError('Expected rejection: ' + code)


source = signal([1, 1, 1, 1], dc=.0001)
reference = fit_tones(source, rate, 2, 0, frames)
half = fit_tones(signal([1, .5, 1, .5]), rate, 2, 0, frames)
muted = fit_tones(signal([1, 0, 1, 0]), rate, 2, 0, frames)
master = fit_tones(signal([.5]*4), rate, 2, 0, frames)
rows = []


def case(name, fn):
    try:
        rows.append({'id': name, 'status': 'PASS', 'details': fn()})
    except Exception:
        rows.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})


def known_vector():
    check_reference(reference)
    for channel, expected in zip(reference['channels'], [.1, .1 * STEREO_RATIO]):
        assert all(abs(x - expected) < 1e-12 for x in channel['amplitudes'])
        assert abs(channel['dc'] - .0001) < 1e-12
        assert channel['residualRms'] < 1e-12
        assert all(abs(a-b) < 1e-12 for a,b in zip(channel['phaseRadians'], phases))
    return reference


case('independent-known-stereo-phase-DC-vector', known_vector)
case('effects-only-half-gain', lambda: check_gain(reference, half, [1, .5, 1, .5]))
case('effects-only-mute', lambda: check_gain(reference, muted, [1, 0, 1, 0]))
case('master-scales-all-once', lambda: check_gain(reference, master, [.5]*4))
case('wrong-bus-gain-rejected', lambda: rejected(lambda: check_gain(reference, master, [1, .5, 1, .5]), 'SIGNAL_GAIN_RATIO'))
case('missing-mute-rejected', lambda: rejected(lambda: check_gain(reference, half, [1, 0, 1, 0]), 'SIGNAL_GAIN_RATIO'))
wrong_stereo = copy.deepcopy(reference)
wrong_stereo['channels'].reverse()
case('swapped-stereo-rejected', lambda: rejected(lambda: check_reference(wrong_stereo), 'STEREO_RATIO'))
clipped = copy.deepcopy(reference)
clipped['clippedSamples'] = 1
case('single-clipped-reference-sample-rejected', lambda: rejected(lambda: check_reference(clipped), 'REFERENCE_CLIPPED'))
zero = fit_tones([0.] * (frames*2), rate, 2, 0, frames)
case('silent-reference-rejected', lambda: rejected(lambda: check_reference(zero), 'REFERENCE_SILENT'))
case('short-window-rejected', lambda: rejected(lambda: fit_tones(source[:-2], rate, 2, 0, frames), 'SIGNAL_WINDOW_UNAVAILABLE'))
case('quiet-half-second', lambda: check_quiet_baseline([0.] * 48000, rate, 2))
case('foreign-output-baseline-rejected', lambda: rejected(lambda: check_quiet_baseline([.01] * 48000, rate, 2), 'ENVIRONMENT_CONTAMINATION'))
bad = source.copy(); bad[10] = float('nan')
case('nonfinite-sample-rejected', lambda: rejected(lambda: fit_tones(bad, rate, 2, 0, frames), 'SIGNAL_NONFINITE'))
case('explicit-second-window-selection', lambda: check_gain(reference, fit_tones([0.]*(frames*2)+source, rate, 2, frames, frames), [1]*4))
missing_tone = copy.deepcopy(reference)
missing_tone['channels'][0]['amplitudes'].pop()
case('missing-tone-rejected', lambda: rejected(lambda: check_reference(missing_tone), 'SIGNAL_SHAPE'))
missing_channel = copy.deepcopy(master)
missing_channel['channels'].pop()
case('missing-channel-rejected', lambda: rejected(lambda: check_gain(reference, missing_channel, [.5]*4), 'SIGNAL_SHAPE'))
skewed = copy.deepcopy(master)
skewed['channels'][0]['amplitudes'][0] = .048
skewed['channels'][1]['amplitudes'][0] = .027
case('stereo-skew-within-independent-gain-tolerance-rejected', lambda: rejected(lambda: check_gain(reference, skewed, [.5]*4), 'STEREO_RATIO'))
base = Path('artifacts/engine-functional/r16-audio-signal-analysis').resolve()
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
inputs = [Path(__file__), Path('scripts/engine/audio2_signal_measurement.py'), Path('docs/design/R16-MEASUREMENT-CONTRACT.json')]
report = {'status': 'PASS' if all(r['status']=='PASS' for r in rows) else 'FAIL', 'scope': 'LOCAL_NUMERICAL_REGRESSION_ONLY_SYNTHETIC_NOT_ENDPOINT', 'qualification': 'NOT_RUN', 'python': sys.version, 'cases': rows, 'failures': [r for r in rows if r['status']!='PASS'], 'skips': [], 'hashes': {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}}
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'passed': len(rows)-len(report['failures']), 'total':len(rows), 'path':str(out / 'result.json')}))
sys.exit(0 if report['status']=='PASS' else 1)
