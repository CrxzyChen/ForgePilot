"""Fixed20ms joint tone model; parent quarter-second measurement stays strict."""
import math
from audio2_signal_measurement import FREQUENCIES, STEREO_RATIO, check_reference, solve


def fit_transition(samples, rate, channels, start_frame):
    count = round(rate * .020)
    assert rate > 0 and channels == 2 and len(samples) % 2 == 0
    assert start_frame >= 0 and (start_frame + count) * 2 <= len(samples), 'TRANSITION_WINDOW_UNAVAILABLE'
    selected = samples[start_frame * 2:(start_frame + count) * 2]
    assert all(math.isfinite(x) for x in selected), 'SIGNAL_NONFINITE'
    basis = [[1.] * count]
    for hz in FREQUENCIES:
        phase = [2 * math.pi * hz * n / rate for n in range(count)]
        basis += [[math.sin(x) for x in phase], [math.cos(x) for x in phase]]
    gram = [[sum(a * b for a, b in zip(x, y)) for y in basis] for x in basis]
    fitted = []
    for channel in range(2):
        values = selected[channel::2]
        coeff = solve(gram, [sum(a * b for a, b in zip(row, values)) for row in basis])
        residual = sum((values[n] - sum(coeff[k] * basis[k][n] for k in range(9))) ** 2 for n in range(count))
        fitted.append({'dc': coeff[0], 'rms': math.sqrt(sum(x*x for x in values)/count),
                       'amplitudes': [math.hypot(coeff[1 + 2*i], coeff[2 + 2*i]) for i in range(4)],
                       'residualRms': math.sqrt(residual/count)})
    return {'startFrame': start_frame, 'frames': count, 'sampleRate': rate, 'channels': fitted,
            'clippedSamples': sum(abs(x) >= 1 for x in selected)}


def check_transition(reference, fitted, expected, action_ns, window_end_ns, uncertainty_ns):
    check_reference(reference)
    assert len(expected) == 4 and all(0 <= x <= 1 for x in expected)
    assert len(fitted['channels']) == 2 and fitted['sampleRate'] == reference['sampleRate']
    assert fitted['frames'] == round(fitted['sampleRate'] * .020)
    assert 0 <= uncertainty_ns and action_ns < window_end_ns
    upper_bound_ns = window_end_ns - action_ns + uncertainty_ns
    assert upper_bound_ns <= 200_000_000, 'TRANSITION_CLOCK_BOUND_UNPROVEN'
    assert fitted['clippedSamples'] == 0, 'SIGNAL_CLIPPED'
    ratios = []
    for old, new in zip(reference['channels'], fitted['channels']):
        assert len(new['amplitudes']) == 4
        assert new['residualRms'] <= old['rms'] * .01 and abs(new['dc']) <= old['rms'] * .01, 'UNEXPLAINED_TRANSITION_SIGNAL'
        gains = [a/b for a, b in zip(new['amplitudes'], old['amplitudes'])]
        for actual, target in zip(gains, expected):
            assert actual <= .01 if target == 0 else abs(actual-target) <= .05, 'TRANSITION_GAIN_NOT_PROVEN'
        ratios.append(gains)
    for i, target in enumerate(expected):
        if target:
            left, right = (c['amplitudes'][i] for c in fitted['channels'])
            assert left > 0 and abs(right/left - STEREO_RATIO) <= .05, 'STEREO_RATIO'
    return {'gainRatios': ratios, 'observedEndpointTargetUpperBoundMs': upper_bound_ns / 1_000_000,
            'scope': 'Fixed complete signal window within deadline, not estimated exact transition instant.'}
