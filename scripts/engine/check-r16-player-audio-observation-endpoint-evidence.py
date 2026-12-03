"""Bind both ordinary endpoint paths without claiming acoustic clock identity."""
import hashlib
import json
from pathlib import Path
import tempfile
import traceback
from player_audio_control_clocks import check_controls

base = Path('artifacts/engine-functional/r16-player-audio-observation-endpoint')
out = Path(tempfile.mkdtemp(prefix='evidence-', dir=base))
report = {'identity': 'r16-player-audio-observation-endpoint-evidence/1', 'status': 'FAIL',
          'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}


def bind(path, expected=None):
    path = str(path)
    actual = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    assert expected is None or actual == expected, path
    report['hashes'][path] = actual
    return Path(path)


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


try:
    paths = [
        ('artifacts/engine-functional/R16/public-audio-journey-source/run-SS4Cpd/result.json', 1),
        ('artifacts/engine-functional/R16/player-audio-journey-capture/run-6mCWSY/result.json', 1),
        ('artifacts/engine-functional/R16/player-audio-cursor-journey-capture/run-7GWSdF/result.json', 1),
        ('artifacts/engine-functional/r16-player-audio-signal-analysis/run-g_6lzoif/result.json', 15),
        ('artifacts/engine-functional/r16-player-audio-signal-analysis/run-11bmbene/result.json', 15),
        ('artifacts/engine-functional/r16-player-audio-control-clocks/run-gv7a5jvn/result.json', 9),
    ]
    documents = []
    for path, count in paths:
        r = read(path)
        assert r['status'] == 'PASS' and len(r['cases']) == count
        assert all(c['status'] == 'PASS' for c in r['cases'])
        assert not r.get('failures') and not r.get('changedInputs') and not r.get('skips')
        assert r['qualification'] == 'NOT_RUN'
        for p, h in {**r['hashes'], **r.get('artifactHashes', {})}.items():
            bind(p, h)
        documents.append(r)
    report['cases'].append({'id': 'six-current-source-bound-receipts-and-original-case-results', 'status': 'PASS', 'receipts': paths})
    captures = []
    for enabled, gate in zip([False, True], documents[1:3]):
        directory = Path(gate['cases'][0]['details']['destination'])
        c = read(directory / 'result.json')
        assert c['playerExit'] == c['observerExit'] == 0 and c['lastTick'] == 700
        assert ('--native-audio-cursor-trace' in c['command']) == enabled
        assert not any(flag in c['command'] for flag in ['--smoke', '--native-debug-controls', '--native-window-input-probe'])
        outputs = [json.loads(line) for line in bind(directory / 'player-stdout.jsonl').read_text(encoding='utf8').splitlines()]
        assert [r for r in outputs if r.get('kind') == 'ai-game-player/native-close-probe'] == [c['terminal']]
        cursors = [r for r in outputs if r.get('kind') == 'native-audio-cursor-trace/1']
        assert cursors == ([c['cursorTrace']] if enabled else [])
        assert ('cursorTrace' in c) == enabled
        packets = read(directory / 'loopback/capture.json')
        assert not packets['overrun'] and not packets['errors']
        captures.append((c, packets))
    off, on = [c for c, _ in captures]
    assert off['command'] + ['--native-audio-cursor-trace'] == on['command']
    assert off['pid'] != on['pid']
    endpoint_fields = ['endpoint', 'endpointCount', 'sampleRate', 'channels', 'format', 'observer', 'discontinuityFlags']
    assert {k: off['observerReady'][k] for k in endpoint_fields} == {k: on['observerReady'][k] for k in endpoint_fields}
    assert on['observerReady']['sampleRate'] == 48000 and on['observerReady']['channels'] == 2
    # The second observer opens after the first capture's final actual packet.
    assert on['observerReady']['qpc100ns'] > captures[0][1]['packets'][-1]['qpc100ns']
    expected = [(w['actionTick'], w['expected']) for w in documents[3]['windows']]
    assert len(expected) == 12 and expected == [(w['actionTick'], w['expected']) for w in documents[4]['windows']]
    report['cases'].append({'id': 'same-ordinary-sdk-package-and-real-endpoint-both-pass-twelve-frozen-actions',
        'status': 'PASS', 'endpoint': {k: on['observerReady'][k] for k in endpoint_fields},
        'actions': expected, 'packetsPerCapture': [len(p['packets']) for _, p in captures],
        'sampleValuesPerCapture': [p['samples'] for _, p in captures],
        'limit': 'Both meet identical stable signal requirements; not exact PCM phase/clock equality or a distinct endpoint switch.'})
    current = check_controls(on, lifecycle_v2=True)
    assert current == documents[5]['cases'][0]['details']
    # Preserve the historical2048 default contract against its original raw trace.
    historical_gate = read('artifacts/engine-functional/R16/player-audio-cursor-journey-capture/run-gXZadI/result.json')
    historical = read(Path(historical_gate['cases'][0]['details']['destination']) / 'result.json')
    assert historical['cursorTrace']['limit'] == 2048
    old = check_controls(historical)
    assert old['starts'] == old['stops'] == 96
    try:
        check_controls(on)
    except AssertionError:
        rejected = True
    else:
        rejected = False
    assert rejected, 'OLD_DEFAULT_MUST_REJECT_CURRENT4096'
    failure = read('artifacts/engine-functional/r16-player-audio-control-clocks/run-3ohtptka/result.json')
    assert failure['status'] == 'FAIL' and failure['cases'] == [] and '== 2048' in failure['error']
    for name in ['player_audio_control_clocks.py', 'check-r16-player-audio-control-clocks.py']:
        bind(base / ('before-capacity-version-' + name))
    report['cases'].append({'id': 'explicit-capacity-v2-clock-audit-and-v1-default-preserved', 'status': 'PASS',
        'currentRecords': current['records'], 'starts': current['starts'], 'stops': current['stops'],
        'currentCapacity': 4096, 'historicalCapacity': 2048, 'originalFailure': 'FAIL_RETAINED',
        'scope': 'Historical raw trace is used only for checker compatibility; not current product acceptance.'})
    rust = read('artifacts/r10-architecture/rust-regression/run-9IUEbP/result.json')
    assert rust['status'] == 'PASS' and rust['changedInputs'] == []
    for p, h in {**rust['hashes'], **rust['binaries']}.items():
        bind(p, h)
    selected = [c for run in rust['runs'] for c in run['cases'] if c['name'].endswith('audio_cursor_trace_off_on_equivalence_and_exact_owner_seek_frame')]
    assert len(selected) == 1 and selected[0]['status'] == 'ok'
    report['cases'].append({'id': 'current-original-exact-off-on-owner-test-retained', 'status': 'PASS',
        'test': selected[0], 'ignoredUnaccepted': len(rust['ignored']),
        'scope': 'Fake device owner start/stop/seek-frame equality only, separately from actual endpoint captures.'})
    for p in [__file__, 'scripts/engine/player_audio_control_clocks.py',
              'docs/testing/R16-PLAYER-AUDIO-OBSERVATION-ENDPOINT.json', 'docs/testing/R16-PLAYER-LIFECYCLE-OBSERVATION.json']:
        bind(p)
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
raise SystemExit(report['status'] != 'PASS')
