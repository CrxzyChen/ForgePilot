"""Independently bind actual Release commands, signal windows and cursor owners."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from player_audio_control_clocks import check_controls

base = Path('artifacts/engine-functional/r16-release-audio-observation-endpoint')
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base)).resolve()
report = dict(identity='r16-release-audio-observation-endpoint-evidence/1', status='FAIL',
              qualification='NOT_RUN', hashes={}, cases=[])


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def bind(path, expected=None):
    path = str(path)
    actual = report['hashes'].get(path)
    if actual is None:
        actual = sha(path)
        report['hashes'][path] = actual
    assert expected is None or actual == expected, path
    return Path(path)


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


def receipt(path, count):
    r = read(path)
    assert r['status'] == 'PASS' and len(r['cases']) == count
    assert all(c['status'] == 'PASS' for c in r['cases'])
    assert not r.get('failures') and not r.get('skips') and not r.get('changedInputs')
    for group in ['hashes', 'artifactHashes']:
        for p, h in r.get(group, {}).items():
            bind(p, h)
    return r


try:
    assert len(sys.argv) == 5, 'Pass capture gate and three original control-clock receipts'
    gate = receipt(sys.argv[1], 6)
    assert gate['identity'] == 'r16-release-audio-observation-endpoint/1'
    # These checks assert original helper identity, not complete historical currency.
    for historical, selected in [
        ('artifacts/engine-functional/R16/player-audio-journey-capture/run-6mCWSY/result.json', ['scripts/engine/capture-r16-player-audio-journey.py']),
        ('artifacts/engine-functional/r16-player-audio-signal-analysis/run-g_6lzoif/result.json', ['scripts/engine/analyze-r16-player-audio-journey.py', 'scripts/engine/audio2_signal_measurement.py']),
        ('artifacts/engine-functional/r16-player-audio-control-clocks/run-gv7a5jvn/result.json', ['scripts/engine/check-r16-player-audio-control-clocks.py', 'scripts/engine/player_audio_control_clocks.py']),
    ]:
        old = read(historical)
        for path in selected:
            matches = {h for p, h in old['hashes'].items() if Path(p).resolve() == Path(path).resolve()}
            assert len(matches) == 1, (historical, path)
            bind(path, matches.pop())
    for drift in gate['historicalDrift']:
        assert Path(drift['path']).resolve() == Path('studio/runtime-host/adapters/native-runtime-client.ts').resolve()
        assert read(drift['receipt'])[drift['group']][drift['path']] == drift['recorded']
        bind(drift['path'], drift['current'])
    report['cases'].append(dict(id='current-bindings-original-helpers-and-explicit-node-only-drift', status='PASS',
                               driftEntries=len(gate['historicalDrift'])))
    captures = []
    signals = []
    previous_end = 0
    pids = set()
    endpoint = None
    endpoint_fields = ['endpoint', 'endpointCount', 'sampleRate', 'channels', 'format', 'observer', 'discontinuityFlags']
    for index, case in enumerate(gate['cases']):
        assert case['repetition'] == index // 2 and case['observed'] == bool(index % 2)
        arm = receipt(case['captureReceipt'], 1)
        root = Path(arm['cases'][0]['details']['destination'])
        c = read(root / 'result.json')
        packet = read(root / 'loopback/capture.json')
        assert c['playerExit'] == c['observerExit'] == 0 and c['lastTick'] >= 700
        assert Path(c['command'][0]).resolve() == Path('target/release/ai-game-player.exe').resolve()
        assert c['pid'] not in pids
        pids.add(c['pid'])
        assert c['observerReady']['qpc100ns'] > previous_end
        previous_end = packet['packets'][-1]['qpc100ns']
        current_endpoint = {key: c['observerReady'][key] for key in endpoint_fields}
        if endpoint is None:
            endpoint = current_endpoint
        assert current_endpoint == endpoint
        assert endpoint['endpointCount'] == 1 and endpoint['sampleRate'] == 48000 and endpoint['channels'] == 2
        assert not packet['errors'] and not packet['overrun']
        outputs = [json.loads(line) for line in bind(root / 'player-stdout.jsonl').read_text(encoding='utf8').splitlines()]
        assert [row for row in outputs if row.get('kind') == 'ai-game-player/native-close-probe'] == [c['terminal']]
        cursors = [row for row in outputs if row.get('kind') == 'native-audio-cursor-trace/1']
        assert cursors == ([c['cursorTrace']] if case['observed'] else [])
        assert ('cursorTrace' in c) == case['observed']
        if index % 2:
            assert captures[-1]['command'] + ['--native-audio-cursor-trace'] == c['command']
        assert not any(flag in c['command'] for flag in ['--smoke', '--native-debug-controls', '--native-window-input-probe'])
        captures.append(c)
        signals.append(receipt(case['analysis'], 15))
    report['cases'].append(dict(id='six-owned-release-windows-three-exact-cli-pairs-same-sequential-endpoint',
                               status='PASS', parents=len(pids), endpoint=endpoint,
                               committedTicks=sum(c['lastTick'] for c in captures)))
    expected = [(60, [1, 1, 1, 1]), (120, [1, .5, 1, .5]), (180, [1, 0, 1, 0]),
                (240, [1, 1, 1, 1]), (300, [1, .5, 1, .5]), (360, [1, 0, 1, 0]),
                (420, [1, 1, 1, 1]), (480, [0, 0, 0, 0]), (510, [1, 1, 1, 1]),
                (540, [1, 1, 1, 1]), (600, [.5, .5, .5, .5]), (660, [0, 0, 0, 0])]
    for signal in signals:
        assert [(w['actionTick'], w['expected']) for w in signal['windows']] == expected
    report['cases'].append(dict(id='ninety-original-signal-checks-and-seventy-two-frozen-action-windows', status='PASS',
                               checks=90, windows=72, scope='Stable signal criteria, not exact PCM phase equivalence.'))
    counts = []
    for capture, path in zip(captures[1::2], sys.argv[2:]):
        control = receipt(path, 9)
        details = check_controls(capture, lifecycle_v2=True)
        assert details == control['cases'][0]['details']
        assert details['starts'] == details['stops'] == 96
        counts.append(details['records'])
    report['cases'].append(dict(id='three-original-control-audits-with-twenty-four-corrupted-evidence-rejections',
                               status='PASS', records=counts, starts=288, stops=288, negatives=24,
                               scope='Actual observed-arm owner calls only; off arm has no internal cursor trace.'))
    for path in [__file__, 'docs/testing/R16-RELEASE-AUDIO-OBSERVATION-ENDPOINT.json']:
        bind(path)
    assert all(sha(path) == expected_hash for path, expected_hash in report['hashes'].items())
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps(dict(path=str(out / 'result.json'), status=report['status'], cases=report['cases'], bindings=len(report['hashes']))))
raise SystemExit(report['status'] != 'PASS')
