"""Accept the direct audio owner only with current ordinary host/device evidence."""
import hashlib
import json
import math
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[2]
base, rust_path = map(lambda p: Path(p).resolve(), sys.argv[1:3])
assert base.is_relative_to(root / 'artifacts/engine-product/N08')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
evidence = []


def bound(path):
    path = Path(path)
    evidence.append(dict(path=str(path), sha256=sha(path)))
    return read(path)


binding = bound(base / 'after/build-binding.json')
assert sha(binding['executable']) == binding['executableSha256']
for path, expected in binding['sourceHashes'].items():
    assert sha(path) == expected, path
rust = bound(rust_path)
assert rust['status'] == 'PASS_TARGETED_NOT_PERFORMANCE'
for path, expected in rust['sourceHashes'].items():
    assert sha(path) == expected, path
passed, ignored = set(), set()
for case in rust['cases']:
    assert case['status'] == 'ok' and case['passed'] > 0 and case['failed'] == case['exitCode'] == 0
    log = rust_path.parent / (case['filter'].replace('::', '-') + '.log')
    evidence.append(dict(path=str(log), sha256=sha(log)))
    outcomes = re.findall(r'^test (\S+) \.\.\. (.*?)(?=^test |^test result:|\Z)', log.read_text(encoding='utf8'), re.M | re.S)
    successes = {name for name, body in outcomes if body.strip().splitlines()[-1] == 'ok'}
    skips = {name for name, body in outcomes if body.startswith('ignored')}
    assert len(successes) == case['passed'] and len(skips) == case['ignored']
    passed.update(successes)
    ignored.update(skips)
required = [
    'direct_audio_real_simulation_consumes_without_window_receipts_or_clock_calls',
    'direct_audio_owner_pause_restore_and_stale_window_clock_do_not_advance_output',
    'direct_audio_bad_packet_fails_asynchronously_without_mutating_committed_state',
    'direct_audio_header_failure_wakes_paused_simulation_without_window_polling',
    'direct_audio_released_replacement_never_restarts_queued_old_world_voices',
    'direct_audio_sequence_packet_identity_and_control_boundaries',
    'direct_audio_replacement_requires_exact_release_and_never_resurrects',
    'direct_audio_capacity_charges_active_packet_and_terminal_discards',
    'direct_audio_age_and_message_budget_fail_explicitly',
]
assert all(any(name.endswith('::' + suffix) for name in passed) for suffix in required)
ordinary = bound(base / 'tick-preparation-review.json')
assert ordinary['status'] == 'PASS_ORDINARY_CANDIDATE_VALIDATION_NOT_FULL_QUALIFICATION'
assert ordinary['totalInputSamples'] == 1440
assert sum(len(row['cases']) for row in ordinary['lifecycleCoverage']) == 32
collection = bound(ordinary['collection']['path'])
assert sha(ordinary['collection']['path']) == ordinary['collection']['sha256']
joined = bound(next(s['stdout'] for s in collection['steps'] if s['name'] == 'studio-frame-join'))
studio = bound(joined['path'])
assert sha(joined['path']) == joined['sha256']
trace_path = base / 'after/window/stderr.txt'
evidence.append(dict(path=str(trace_path), sha256=sha(trace_path)))
trace = [json.loads(line) for line in trace_path.read_text(encoding='utf8').splitlines() if line.startswith('{')]
terminal = [row for row in trace if row.get('stage') == 'window-loop-ended']
assert len(terminal) == 1 and terminal[0]['details']['failure'] is None
hosts = dict(player=terminal[0]['details']['hostDispatchFinal'], studio=studio['hostDispatchFinal'])


def validate(host):
    assert host['ended'] and host['cancelled'] and not host['failed']
    lane = host['audioLane']
    assert lane['enabled'] and lane['delivered'] == lane['pending'] == 0
    direct = lane['direct']
    assert direct['owner'] == 'native-audio-owner-v2'
    assert direct['closed'] and direct['paused'] and direct['failure'] is None
    assert direct['pending'] == direct['retainedBytes'] == 0 and not direct['inFlight']
    assert direct['published'] >= 4200 and direct['consumed'] > 0
    assert direct['published'] == direct['consumed'] + direct['cancelled']
    return direct


direct, negative = {}, []
for host, value in hosts.items():
    direct[host] = validate(value)
    for mutation in ['window-relay', 'unclosed', 'missing-ticks', 'retained', 'unaccounted']:
        bad = json.loads(json.dumps(value))
        lane = bad['audioLane']
        if mutation == 'window-relay': lane['delivered'] = 1
        if mutation == 'unclosed': lane['direct']['closed'] = False
        if mutation == 'missing-ticks': lane['direct']['published'] = 0
        if mutation == 'retained': lane['direct']['retainedBytes'] = 1
        if mutation == 'unaccounted': lane['direct']['cancelled'] += 1
        try:
            validate(bad)
        except AssertionError:
            negative.append(host + ':' + mutation)
        else:
            raise AssertionError('NEGATIVE_CONTROL_ACCEPTED:' + mutation)

times = dict(player=[r['atMicros'] for r in trace if r.get('stage') == 'present-submitted'],
             studio=[r[1] for r in studio['observation']['presentationRows']])
for host, rows in times.items():
    assert len(rows) == 4200
    gaps = sorted((b-a)/1000 for a, b in zip(rows[599:-1], rows[600:]))
    assert len(gaps) == 3600 and gaps[0] > 0
    ordinary['frames'][host]['presentationGaps'] = dict(p95Ms=gaps[math.ceil(.95*len(gaps))-1], maxMs=gaps[-1], samples=len(gaps))
audio = bound(base / 'independent-audio/result.json')
assert audio['status'] == 'PASS_ORDINARY_AUDIO_LIFECYCLE_NOT_LISTENING'
assert len(audio['cases']) == 2 and not audio['failures'] and not audio['skips']
assert all(len(row['coverage']) == 6 and row['peak'] == row['voices'] == 128 and row['starts'] == row['stops'] for row in audio['cases'])
regression_path = root / 'artifacts/engine-product/N08/immutable-mesh-checks-ff_1xb5s/result.json'
regression = bound(regression_path)
assert regression['status'] == 'FAIL' and len(regression['cases']) == 1
assert regression['cases'][0]['failed'] == 1 and regression['cases'][0]['passed'] == 0
assert regression['cases'][0]['filter'] == required[4]
loops = {}
assert len(sys.argv) == 5, 'Require current mixed and UI event-loop observations'
for mode, path in zip(['mixed', 'ui'], sys.argv[3:]):
    loop = bound(path)
    assert loop['status'] == 'MEASURED_NOT_QUALIFIED' and loop['mode'] == mode
    assert Path(loop['build']).resolve() == base / 'after/build-binding.json'
    for source, expected in loop['hashes'].items():
        assert sha(source) == expected, source
    assert sha(loop['trace']['path']) == loop['trace']['sha256']
    assert loop['callbacks']['count'] > 100 and loop['dispatchLatency']['count'] > 100
    if mode == 'ui':
        assert loop['uiJourney']['status'] == 'PASS' and not loop['uiJourney']['failures']
        assert len(loop['uiJourney']['actions']) == 20
    loops[mode] = {key: loop[key] for key in ['callbacks', 'dispatchLatency', 'longCallbacks', 'probeAccounting']}
report = dict(identity='direct-audio-owner-acceptance/1', status='PASS_ORDINARY_DIRECT_AUDIO_NOT_FULL_QUALIFICATION',
    build=str(base/'after/build-binding.json'), executableSha256=binding['executableSha256'],
    sourceHashesChecked=len(binding['sourceHashes']), direct=direct, frames=ordinary['frames'],
    inputs=ordinary['inputs'], totalInputSamples=1440, lifecycleCoverage=ordinary['lifecycleCoverage'],
    audio=audio['cases'], rust=dict(path=str(rust_path), distinctPassed=len(passed),
        executions=sum(row['passed'] for row in rust['cases']), ignored=sorted(ignored), required=required),
    negativeControls=negative, qualification=ordinary['qualification'], listening='OWNER_DEFERRED',
    originalFailure=ordinary.get('originalFailure'),
    fixedReplacementRegression=dict(path=str(regression_path), sha256=sha(regression_path)), eventLoop=loops,
    limitations=['Post-present software observations are not physical scanout or acoustic response.',
        'A separate audio queue adds up to 32 MiB; this is not unchanged combined retention.',
        'Cold startup and reliable replacement release remain coordinated lifecycle boundaries.',
        'Display projection and background load preparation are subsequent unaccepted stages.'],
    evidence=evidence + [dict(path=str(Path(__file__).resolve()), sha256=sha(__file__))])
destination = base / 'direct-audio-owner-acceptance.json'
assert not destination.exists()
destination.write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(path=str(destination), status=report['status'], direct=direct, rust=report['rust'], frames=report['frames'])))
