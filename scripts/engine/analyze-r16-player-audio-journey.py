"""Hash-bound, explicitly timed endpoint analysis; no amplitude-selected windows."""
from array import array
import hashlib
import json
import math
from pathlib import Path
import statistics
import sys
import tempfile
import traceback

from audio2_signal_measurement import check_gain, check_quiet_baseline, check_reference, fit_tones


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def main():
    receipt_path = Path(sys.argv[1])
    studio = '--studio' in sys.argv[2:]
    host = 'studio' if studio else 'player'
    parent = Path('artifacts/engine-functional/r16-' + host + '-audio-signal-analysis')
    parent.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=parent))
    report = {'identity': 'r16-' + host + '-audio-signal-analysis/1', 'status': 'FAIL',
              'qualification': 'NOT_RUN', 'scope': host.upper() + '_ENDPOINT_STABLE_GAIN_STEREO_AND_PACKET_CONTINUITY_ONLY',
              'cases': [], 'failures': [], 'hashes': {},
              'unmeasured': ['transition-deadline', 'audible-dropouts', 'seek-cursor-and-exactly-once', 'Release-performance', 'distinct-endpoint-switching'],
              'windowClockBoundary': 'renderer-publication-observed' if studio else 'Player-inputs-committed'}

    def case(name, fn):
        try:
            detail = fn()
            report['cases'].append({'id': name, 'status': 'PASS', 'details': detail})
            return detail
        except Exception as error:
            report['cases'].append({'id': name, 'status': 'FAIL', 'error': str(error), 'traceback': traceback.format_exc()})
            report['failures'].append(name)
            return None

    try:
        receipt = json.loads(receipt_path.read_text(encoding='utf-8'))
        assert receipt['status'] == 'PASS' and not receipt['failures'] and not receipt['changedInputs']
        bound = {**receipt['hashes'], **receipt['artifactHashes']}
        for path, expected in bound.items():
            assert digest(path) == expected, 'CHANGED_INPUT: ' + path
        report['hashes'] = {str(receipt_path): digest(receipt_path), **bound}
        for path in [__file__, 'scripts/engine/audio2_signal_measurement.py', 'docs/testing/R16-PLAYER-AUDIO-SIGNAL-ANALYSIS.json']:
            report['hashes'][str(path)] = digest(path)
        if studio:
            path = 'docs/testing/R16-STUDIO-AUDIO-JOURNEY.json'
            report['hashes'][path] = digest(path)
        root = Path(receipt['cases'][0]['details']['destination'])
        capture = json.loads((root / 'result.json').read_text(encoding='utf-8'))
        raw = json.loads((root / 'loopback/capture.json').read_text(encoding='utf-8'))
        assert capture['status'] == 'CAPTURED_NOT_QUALIFIED'
        rate, channels = raw['sampleRate'], raw['channels']
        assert channels == 2 and rate == capture['observerReady']['sampleRate']
        samples = array('f')
        samples.frombytes((root / 'loopback/capture.f32le').read_bytes())
        if sys.byteorder != 'little':
            samples.byteswap()
        packets = raw['packets']
        assert packets and raw['prelude'] and raw['samples'] == len(samples)

        def packet_check():
            assert raw['errors'] == [] and not raw['overrun']
            assert 0 < len(samples) <= rate * channels * 30
            assert all(math.isfinite(x) for x in samples), 'NONFINITE_PCM'
            index, previous = 0, raw['prelude'][-1]
            gaps, bad_flags, offsets = [], [], []
            for packet in packets:
                assert packet['firstSample'] == index
                assert packet['samples'] == packet['frames'] * channels > 0
                assert packet['qpc100ns'] > previous['qpc100ns'] > 0
                assert packet['callbackQpc100ns'] > 0
                gap = packet['deviceFrame'] - previous['deviceFrame'] - previous['frames']
                if gap:
                    gaps.append({'firstSample': index, 'gap': gap})
                if packet['flags'] & ~2:
                    bad_flags.append({'firstSample': index, 'flags': packet['flags']})
                if packet['flags'] & 2:
                    assert all(x == 0 for x in samples[index:index + packet['samples']]), 'SILENT_PACKET_NONZERO'
                offsets.append((packet['callbackQpc100ns'] - packet['qpc100ns']) / 10000)
                index += packet['samples']
                previous = packet
            assert index == len(samples)
            detail = {'packets': len(packets), 'samples': index, 'deviceGaps': gaps, 'badFlags': bad_flags,
                      'clippedSamples': sum(abs(x) >= 1 for x in samples), 'callbackMinusEndpointQpcMs': [min(offsets), max(offsets)]}
            report['packetSummary'] = detail
            assert not gaps and not bad_flags, 'PACKET_DISCONTINUITY_OR_FLAGS'
            assert detail['clippedSamples'] == 0, 'CLIPPED_PCM'
            return detail

        packet_valid = case('raw-packet-integrity', packet_check)
        traces = []
        if studio:
            traces = capture['final']['publications']
            assert all(t['stage'] == 'publication-observed' for t in traces)
            assert len({(t['session'], t['generation']) for t in traces}) == 1
        else:
            for line in (root / 'player-stderr.jsonl').read_text(encoding='utf-8').splitlines():
                try:
                    row = json.loads(line)
                except ValueError:
                    continue
                if row.get('stage') == 'inputs-committed':
                    traces.append(row)

        def clock_check():
            assert [t['tick'] for t in traces] == list(range(1, capture['lastTick'] + 1)), 'COMMIT_TRACE_GAP'
            bridges = capture['clockBridges']
            assert len(bridges) >= 3
            offsets = [(int(b['unixBeforeNs']) + int(b['unixAfterNs'])) // 2 - b['qpc100ns'] * 100 for b in bridges]
            widths = [int(b['unixAfterNs']) - int(b['unixBeforeNs']) for b in bridges]
            widths += [int(t['clockBridge']['unixAfterNs']) - int(t['clockBridge']['unixBeforeNs']) for t in traces]
            detail = {'utcMinusQpcOffsetsNs': offsets, 'medianOffsetNs': int(statistics.median_low(offsets)),
                      'offsetSpreadNs': max(offsets) - min(offsets), 'maxBracketWidthNs': max(widths)}
            report['clockAlignment'] = detail
            assert min(widths) >= 0 and max(widths) <= 1_000_000 and detail['offsetSpreadNs'] <= 1_000_000, 'CLOCK_ALIGNMENT_AMBIGUOUS'
            return detail

        alignment = case('independent-clock-alignment', clock_check)
        assert alignment and packet_valid, 'SIGNAL_ANALYSIS_REQUIRES_VALID_PACKETS_AND_CLOCKS'
        offset = alignment['medianOffsetNs']

        def commit_qpc_ns(tick):
            b = traces[tick - 1]['clockBridge']
            return (int(b['unixBeforeNs']) + int(b['unixAfterNs'])) // 2 - offset

        def quiet():
            end = packets[0]['qpc100ns'] * 100 + 500_000_000
            assert end < int(capture['launchClock']['unixBeforeNs']) - offset, 'BASELINE_OVERLAPS_PLAYER'
            return {'rms': check_quiet_baseline(samples[:round(rate * .5) * channels], rate, channels)}

        case('prelaunch-half-second-quiet', quiet)
        stages = [(60, 'initial-reference', [1, 1, 1, 1]), (120, 'effects-half', [1, .5, 1, .5]),
                  (180, 'effects-muted', [1, 0, 1, 0]), (240, 'effects-restored', [1, 1, 1, 1]),
                  (300, 'distance-half', [1, .5, 1, .5]), (360, 'distance-zero', [1, 0, 1, 0]),
                  (420, 'distance-near', [1, 1, 1, 1]), (480, 'paused', [0, 0, 0, 0]),
                  (510, 'resumed', [1, 1, 1, 1]), (540, 'post-seek-gain-only', [1, 1, 1, 1]),
                  (600, 'master-half-once', [.5, .5, .5, .5]), (660, 'stopped', [0, 0, 0, 0])]
        reference = None
        report['windows'] = []
        for stage_index, (tick, name, expected) in enumerate(stages):
            def measure():
                target_ns = commit_qpc_ns(tick + 1) + 200_000_000
                selected = None
                for packet in packets:
                    start_ns = packet['qpc100ns'] * 100
                    delta = target_ns - start_ns
                    frame = max(0, (delta * rate + 999_999_999) // 1_000_000_000)
                    if frame < packet['frames']:
                        selected = (packet['firstSample'] // channels + frame, start_ns + frame * 1_000_000_000 // rate)
                        break
                assert selected is not None, 'MISSING_SIGNAL_WINDOW'
                start_frame, actual_ns = selected
                assert 0 <= actual_ns - target_ns <= 1_000_000, 'WINDOW_ALIGNMENT'
                if stage_index + 1 < len(stages):
                    assert actual_ns + 250_000_000 < commit_qpc_ns(stages[stage_index + 1][0] + 1), 'WINDOW_CROSSES_NEXT_ACTION'
                fitted = fit_tones(samples, rate, channels, start_frame, round(rate * .25))
                detail = {'actionTick': tick, 'observedTick' if studio else 'committedTick': tick + 1, 'targetQpcNs': str(target_ns),
                          'windowQpcNs': str(actual_ns), 'alignmentErrorNs': actual_ns - target_ns, 'expected': expected, 'signal': fitted}
                report['windows'].append(detail)
                if reference is None:
                    assert stage_index == 0, 'REFERENCE_UNAVAILABLE'
                    detail['stereoRatios'] = check_reference(fitted)
                else:
                    # Keep measured ratios even when acceptance fails.
                    detail['gainRatios'] = [[a / b for a, b in zip(c['amplitudes'], r['amplitudes'])]
                                            for c, r in zip(fitted['channels'], reference['channels'])]
                    check_gain(reference, fitted, expected)
                return detail

            measured = case(name, measure)
            if stage_index == 0 and measured:
                reference = measured['signal']
        report['status'] = 'PASS' if not report['failures'] else 'FAIL'
    except Exception:
        report['error'] = traceback.format_exc()
        report['status'] = 'FAIL'
    (out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'failures': report['failures'], 'path': str(out / 'result.json')}))
    return 0 if report['status'] == 'PASS' else 1


if __name__ == '__main__':
    sys.exit(main())
