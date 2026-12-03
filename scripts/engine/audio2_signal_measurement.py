"""Frozen R16 four-tone, stereo least-squares analysis; no window auto-selection."""
import math

FREQUENCIES = (440, 660, 880, 1100)
STEREO_RATIO = 8191 / 16383


def solve(matrix, rhs):
    """Small pivoted system; DC and all sin/cos terms are fitted together."""
    rows = [list(row) + [value] for row, value in zip(matrix, rhs)]
    n = len(rows)
    for column in range(n):
        pivot = max(range(column, n), key=lambda i: abs(rows[i][column]))
        assert abs(rows[pivot][column]) > 1e-9, 'SIGNAL_BASIS_SINGULAR'
        rows[column], rows[pivot] = rows[pivot], rows[column]
        scale = rows[column][column]
        rows[column] = [x / scale for x in rows[column]]
        for i in range(n):
            if i != column:
                scale = rows[i][column]
                rows[i] = [x - scale * y for x, y in zip(rows[i], rows[column])]
    return [row[-1] for row in rows]


def fit_tones(samples, rate, channels, start_frame, frame_count):
    assert channels == 2 and rate > 0
    assert len(samples) % channels == 0
    assert start_frame >= 0 and frame_count > 0
    assert (start_frame + frame_count) * channels <= len(samples), 'SIGNAL_WINDOW_UNAVAILABLE'
    # Callers choose an explicit stable quarter-second window from recorded
    # action/packet clocks. Never search for the best matching signal interval.
    assert frame_count == round(rate * .25), 'FROZEN_QUARTER_SECOND_REQUIRED'
    selected = samples[start_frame * channels:(start_frame + frame_count) * channels]
    assert all(math.isfinite(x) for x in selected), 'SIGNAL_NONFINITE'
    basis = [[1.] * frame_count]
    for hz in FREQUENCIES:
        phase = [2 * math.pi * hz * n / rate for n in range(frame_count)]
        basis += [[math.sin(x) for x in phase], [math.cos(x) for x in phase]]
    gram = [[sum(a * b for a, b in zip(x, y)) for y in basis] for x in basis]
    result = []
    for channel in range(channels):
        values = selected[channel::channels]
        coeff = solve(gram, [sum(a * b for a, b in zip(row, values)) for row in basis])
        residual = sum((values[n] - sum(coeff[k] * basis[k][n] for k in range(len(basis)))) ** 2 for n in range(frame_count))
        result.append({'rms': math.sqrt(sum(x * x for x in values) / frame_count), 'dc': coeff[0], 'amplitudes': [math.hypot(coeff[1 + 2*i], coeff[2 + 2*i]) for i in range(4)], 'phaseRadians': [math.atan2(coeff[2 + 2*i], coeff[1 + 2*i]) for i in range(4)], 'residualRms': math.sqrt(residual / frame_count)})
    return {'startFrame': start_frame, 'frames': frame_count, 'sampleRate': rate, 'channels': result, 'clippedSamples': sum(abs(x) >= 1 for x in selected)}


def check_reference(reference):
    assert len(reference['channels']) == 2 and all(len(c['amplitudes']) == 4 for c in reference['channels']), 'SIGNAL_SHAPE'
    assert reference['clippedSamples'] == 0, 'REFERENCE_CLIPPED'
    for channel in reference['channels']:
        assert all(a > .001 for a in channel['amplitudes']), 'REFERENCE_SILENT'
    ratios = [r / l for l, r in zip(reference['channels'][0]['amplitudes'], reference['channels'][1]['amplitudes'])]
    assert all(abs(r - STEREO_RATIO) <= .05 for r in ratios), 'STEREO_RATIO'
    return ratios


def check_gain(reference, current, expected):
    check_reference(reference)
    assert len(current['channels']) == 2 and all(len(c['amplitudes']) == 4 for c in current['channels']), 'SIGNAL_SHAPE'
    assert current['sampleRate'] == reference['sampleRate'] and current['frames'] == reference['frames'], 'SIGNAL_WINDOW_MISMATCH'
    assert len(expected) == 4 and all(0 <= x <= 1 for x in expected)
    assert current['clippedSamples'] == 0, 'SIGNAL_CLIPPED'
    ratios = []
    for reference_channel, current_channel in zip(reference['channels'], current['channels']):
        measured = [now / ref for ref, now in zip(reference_channel['amplitudes'], current_channel['amplitudes'])]
        for actual, target in zip(measured, expected):
            assert actual <= .01 if target == 0 else abs(actual - target) <= .05, 'SIGNAL_GAIN_RATIO'
        ratios.append(measured)
    for index, target in enumerate(expected):
        if target:
            left = current['channels'][0]['amplitudes'][index]
            right = current['channels'][1]['amplitudes'][index]
            assert left > 0 and abs(right / left - STEREO_RATIO) <= .05, 'STEREO_RATIO'
    return ratios


def check_quiet_baseline(samples, rate, channels):
    assert channels == 2 and len(samples) >= round(rate * .5) * channels, 'HALF_SECOND_BASELINE_REQUIRED'
    assert all(math.isfinite(x) for x in samples), 'SIGNAL_NONFINITE'
    rms = math.sqrt(sum(x * x for x in samples) / len(samples))
    assert rms <= .001, 'ENVIRONMENT_CONTAMINATION'
    assert all(abs(x) < 1 for x in samples), 'SIGNAL_CLIPPED'
    return rms
