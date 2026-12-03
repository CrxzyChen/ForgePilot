"""Offline calibration/negative vectors, explicitly not endpoint acceptance."""
import hashlib
import json
import math
from pathlib import Path
import tempfile
import sys
import traceback
from audio2_signal_measurement import FREQUENCIES, STEREO_RATIO, fit_tones
from audio2_transition_measurement import check_transition, fit_transition

rate = 48000


def vector(gains=(1, 1, 1, 1), delay=None, dc=0, foreign=0, swap=False, leak=0):
    samples = []
    for n in range(round(rate * .25)):
        actual = (1, 1, 1, 1) if delay is not None and n/rate < delay else gains
        value = sum(.05 * (gain + leak) * math.sin(2*math.pi*hz*n/rate + .19*i) for i, (hz, gain) in enumerate(zip(FREQUENCIES, actual)))
        left = value + dc + foreign * math.sin(2*math.pi*1373*n/rate)
        right = value * STEREO_RATIO + dc
        samples.extend((right, left) if swap else (left, right))
    return samples


reference = fit_tones(vector(), rate, 2, 0, 12000)
cases = []


def case(name, work, reject=False):
    try:
        try:
            detail = work()
        except AssertionError as error:
            if not reject:
                raise
            detail = {'expectedRejection': str(error)}
        else:
            assert not reject, 'NEGATIVE_ACCEPTED'
        cases.append({'id': name, 'status': 'PASS', 'details': detail})
    except Exception:
        cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})


def measure(values, expected, uncertainty=500000):
    fitted = fit_transition(values, rate, 2, round(rate * .177))
    return check_transition(reference, fitted, expected, 0, 197000000, uncertainty)


case('nonorthogonal20ms-full-stereo', lambda: measure(vector(), [1]*4))
case('effects-half-at50ms', lambda: measure(vector([1, .5, 1, .5], delay=.05), [1, .5, 1, .5]))
case('all-muted-at50ms', lambda: measure(vector([0]*4, delay=.05), [0]*4))
case('delayed230ms-cannot-pass200ms-proof', lambda: measure(vector([0]*4, delay=.23), [0]*4), True)
case('valid195ms-response-remains-conservatively-unproven', lambda: measure(vector([0]*4, delay=.195), [0]*4), True)
case('wrong-gain', lambda: measure(vector([.65]*4), [.5]*4), True)
case('muted-leak', lambda: measure(vector([0]*4, leak=.02), [0]*4), True)
case('swapped-channels', lambda: measure(vector(swap=True), [1]*4), True)
case('foreign-frequency', lambda: measure(vector(foreign=.02), [1]*4), True)
case('foreign-dc', lambda: measure(vector(dc=.02), [1]*4), True)
case('clock-crosses-deadline', lambda: measure(vector(), [1]*4, uncertainty=3100000), True)
case('quarter-second-interface-remains-strict', lambda: fit_tones(vector(), rate, 2, 0, 960), True)
case('missing-window', lambda: fit_transition(vector()[:100], rate, 2, 0), True)
base = Path('artifacts/engine-functional/r16-audio-transition-math')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
files = [__file__, 'scripts/engine/audio2_transition_measurement.py', 'scripts/engine/audio2_signal_measurement.py', 'docs/testing/R16-AUDIO-TRANSITION-BOUND.json']
report = {'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL', 'qualification': 'NOT_RUN',
          'scope': 'Offline numerical vectors only, not actual endpoint or host evidence.', 'cases': cases,
          'hashes': {str(p): hashlib.sha256(Path(p).read_bytes()).hexdigest() for p in files}}
(out/'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(cases), 'path': str(out/'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
