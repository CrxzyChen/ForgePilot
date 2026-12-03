"""Predetermined short-window deadline evidence from unchanged raw Player PCM."""
from array import array
import hashlib
import json
from pathlib import Path
import statistics
import sys
import tempfile
import traceback

from audio2_transition_measurement import check_transition, fit_transition


def main():
    stable_path, receipt_path, baseline_path = map(Path, sys.argv[1:4])
    base = Path('artifacts/engine-functional/r16-player-audio-transition')
    base.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
    report = {'identity': 'r16-player-audio-transition/1', 'status': 'FAIL',
              'qualification': 'NOT_RUN', 'scope': 'PLAYER_COMMITTED_ACTION_TO_OBSERVED_ENDPOINT_TARGET_WINDOW',
              'cases': [], 'windows': [], 'failures': [], 'hashes': {},
              'unmeasured': ['exact transition instant', 'every audible dropout', 'Studio commit-to-endpoint',
                             'Release performance', 'distinct endpoint switching']}
    digest_cache = {}

    def digest(path):
        key = Path(path).resolve()
        if key not in digest_cache:
            digest_cache[key] = hashlib.sha256(key.read_bytes()).hexdigest()
        return digest_cache[key]

    def bind(path, expected=None):
        actual = digest(path)
        assert expected is None or actual == expected, 'CHANGED_INPUT: ' + str(path)
        assert str(path) not in report['hashes'] or report['hashes'][str(path)] == actual
        report['hashes'][str(path)] = actual

    def case(name, fn):
        try:
            report['cases'].append({'id': name, 'status': 'PASS', 'details': fn()})
        except Exception as error:
            report['cases'].append({'id': name, 'status': 'FAIL', 'classification': 'NOT_PROVEN_WITH_FIXED_WINDOW',
                                    'error': str(error), 'traceback': traceback.format_exc()})
            report['failures'].append(name)

    try:
        stable, receipt, baseline = [json.loads(p.read_text(encoding='utf-8')) for p in
                                     [stable_path, receipt_path, baseline_path]]
        assert stable['identity'] == 'r16-player-audio-signal-analysis/1'
        assert stable['status'] == receipt['status'] == 'PASS'
        assert not stable['failures'] and not receipt['failures'] and not receipt['changedInputs']
        assert len(stable['cases']) == 15 and all(c['status'] == 'PASS' for c in stable['cases'])
        assert baseline['baseline'] == 'EXPECTED_MISSING_EVIDENCE_REPRODUCED'
        assert [(c['id'], c['status']) for c in baseline['cases']] == [
            ('current-stable-evidence-integrity', 'PASS'), ('endpoint-transition-within200ms', 'FAIL')]
        for item in [stable, receipt, baseline]:
            for group in ['hashes', 'artifactHashes']:
                for path, expected in item.get(group, {}).items():
                    bind(path, expected)
        assert digest(receipt_path) in stable['hashes'].values(), 'STABLE_CAPTURE_NOT_BOUND'
        assert digest(stable_path) in baseline['hashes'].values(), 'BASELINE_STABLE_NOT_BOUND'
        for path in [stable_path, receipt_path, baseline_path, Path(__file__),
                     Path('scripts/engine/audio2_transition_measurement.py'),
                     Path('docs/testing/R16-AUDIO-TRANSITION-BOUND.json')]:
            bind(path)
        contract = json.loads(Path('docs/testing/R16-AUDIO-TRANSITION-BOUND.json').read_text(encoding='utf-8'))
        root = Path(receipt['cases'][0]['details']['destination'])
        capture = json.loads((root / 'result.json').read_text(encoding='utf-8'))
        raw = json.loads((root / 'loopback/capture.json').read_text(encoding='utf-8'))
        for path in [root / 'result.json', root / 'loopback/capture.json',
                     root / 'loopback/capture.f32le', root / 'player-stderr.jsonl']:
            assert digest(path) in stable['hashes'].values(), 'RAW_CAPTURE_NOT_BOUND: ' + str(path)
        traces = []
        for line in (root / 'player-stderr.jsonl').read_text(encoding='utf-8').splitlines():
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if row.get('stage') == 'inputs-committed':
                traces.append(row)
        assert [t['tick'] for t in traces] == list(range(1, capture['lastTick'] + 1))
        offsets = [(int(b['unixBeforeNs']) + int(b['unixAfterNs'])) // 2 - b['qpc100ns'] * 100
                   for b in capture['clockBridges']]
        widths = [int(b['unixAfterNs']) - int(b['unixBeforeNs']) for b in capture['clockBridges']]
        offset = statistics.median_low(offsets)
        assert offsets == stable['clockAlignment']['utcMinusQpcOffsetsNs']
        assert offset == stable['clockAlignment']['medianOffsetNs']
        assert max(offsets) - min(offsets) <= 1_000_000 and 0 <= min(widths) <= max(widths) <= 1_000_000
        independent_uncertainty = max(abs(x - offset) for x in offsets) + max(widths)
        report['clockAlignment'] = {'utcMinusQpcOffsetsNs': offsets, 'independentBracketWidthsNs': widths,
                                    'medianOffsetNs': offset, 'independentUncertaintyNs': independent_uncertainty}
        samples = array('f')
        samples.frombytes((root / 'loopback/capture.f32le').read_bytes())
        if sys.byteorder != 'little':
            samples.byteswap()
        rate, channels, packets = raw['sampleRate'], raw['channels'], raw['packets']
        assert channels == 2 and len(samples) == raw['samples']
        reference = stable['windows'][0]['signal']
        assert stable['windows'][0]['actionTick'] == 60
        assert stable['windows'][0]['expected'] == [1] * 4

        def action_clock(tick):
            b = traces[tick]['clockBridge']  # action tick N is committed by trace tick N+1
            width = int(b['unixAfterNs']) - int(b['unixBeforeNs'])
            assert 0 <= width <= 1_000_000
            center = (int(b['unixBeforeNs']) + int(b['unixAfterNs'])) // 2 - offset
            return center, width

        def frame_time(frame, after=False):
            # Use the actual last selected sample's packet, including when the end is a packet boundary.
            for packet in packets:
                first = packet['firstSample'] // channels
                if first <= frame < first + packet['frames']:
                    delta = (frame - first + int(after)) * 1_000_000_000
                    return packet['qpc100ns'] * 100 + (delta + (rate - 1 if after else 0)) // rate
            raise AssertionError('FRAME_TIMESTAMP_UNAVAILABLE')

        report['cases'].append({'id': 'current-stable-capture-and-missing-baseline-integrity', 'status': 'PASS',
                                'details': {'stableCases': 15, 'packets': len(packets), 'samples': len(samples)}})
        changes = [w for w in stable['windows'] if w['actionTick'] in contract['changes']]
        assert [w['actionTick'] for w in changes] == contract['changes']
        for w in changes:
            def measure():
                tick, expected = w['actionTick'], w['expected']
                action_ns, action_width = action_clock(tick)
                target_ns = action_ns + 177_000_000
                selected = None
                for packet in packets:
                    delta = target_ns - packet['qpc100ns'] * 100
                    within = max(0, (delta * rate + 999_999_999) // 1_000_000_000)
                    if within < packet['frames']:
                        selected = packet['firstSample'] // channels + within
                        break
                assert selected is not None, 'MISSING_SIGNAL_WINDOW'
                fitted = fit_transition(samples, rate, channels, selected)
                start_ns = frame_time(selected)
                end_ns = frame_time(selected + fitted['frames'] - 1, after=True)
                assert 0 <= start_ns - target_ns <= 1_000_000, 'WINDOW_ALIGNMENT'
                assert 19_000_000 <= end_ns - start_ns <= 21_000_000, 'WINDOW_TIMESTAMP_DURATION'
                next_ticks = [v['actionTick'] for v in stable['windows'] if v['actionTick'] > tick]
                if next_ticks:
                    assert end_ns < action_clock(min(next_ticks))[0], 'WINDOW_CROSSES_NEXT_ACTION'
                uncertainty = independent_uncertainty + action_width
                detail = {'actionTick': tick, 'committedTick': tick + 1, 'expected': expected,
                          'actionQpcNs': str(action_ns), 'actionBracketWidthNs': action_width,
                          'targetQpcNs': str(target_ns), 'windowStartQpcNs': str(start_ns),
                          'windowEndQpcNs': str(end_ns), 'alignmentErrorNs': start_ns - target_ns,
                          'uncertaintyNs': uncertainty, 'signal': fitted,
                          'gainRatios': [[a / b for a, b in zip(c['amplitudes'], r['amplitudes'])]
                                         for c, r in zip(fitted['channels'], reference['channels'])]}
                report['windows'].append(detail)
                detail.update(check_transition(reference, fitted, expected, action_ns, end_ns, uncertainty))
                return detail
            case('action-' + str(w['actionTick']), measure)
        report['status'] = 'PASS' if not report['failures'] else 'FAIL'
    except Exception:
        report['error'] = traceback.format_exc()
    (out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps({'status': report['status'], 'cases': len(report['cases']),
                      'failures': report['failures'], 'path': str(out / 'result.json')}))
    return 0 if report['status'] == 'PASS' else 1


if __name__ == '__main__':
    sys.exit(main())
