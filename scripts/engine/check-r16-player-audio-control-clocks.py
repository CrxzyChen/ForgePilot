"""Hash-bound actual Player cursor trace and corrupted-evidence negatives."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from player_audio_control_clocks import check_controls

receipt_path = Path(sys.argv[1])
assert sys.argv[2:] in [[], ['--lifecycle-v2']], 'UNKNOWN_CAPACITY_SELECTION'
lifecycle_v2 = sys.argv[2:] == ['--lifecycle-v2']
base = Path('artifacts/engine-functional/r16-player-audio-control-clocks')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-player-audio-control-clocks/1', 'status': 'FAIL', 'qualification': 'NOT_RUN',
          'capacityContract': 'r16-player-lifecycle-observation/2' if lifecycle_v2 else 'r16-player-audio-cursor-observation/1', 'cases': []}


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def seek(value):
    return next(r for r in value['cursorTrace']['records'] if r['stage'] == 'device-start-accepted' and r['voice']['anchorTick'] == 540)


try:
    receipt = json.loads(receipt_path.read_text(encoding='utf-8'))
    assert receipt['status'] == 'PASS' and not receipt['changedInputs']
    bound = {**receipt['hashes'], **receipt['artifactHashes']}
    for path, expected in bound.items():
        assert digest(path) == expected, 'CHANGED_INPUT: ' + path
    capture = json.loads((Path(receipt['cases'][0]['details']['destination']) / 'result.json').read_text(encoding='utf-8'))
    assert capture['status'] == 'CAPTURED_NOT_QUALIFIED'
    report['cases'].append({'id': 'actual-semantic-clocks-and-per-voice-owner-cursors', 'status': 'PASS', 'details': check_controls(capture, lifecycle_v2=lifecycle_v2)})
    mutations = [
        ('wrong-owner-seek-frame', lambda x: seek(x).__setitem__('sourceFrame', 12000)),
        ('duplicate-source-start', lambda x: x['cursorTrace']['records'].append(copy.deepcopy(seek(x)))),
        ('missing-voice-admission', lambda x: x['cursorTrace']['records'].remove(next(r for r in x['cursorTrace']['records'] if r['stage'] == 'voice-admitted' and r['tick'] == 541))),
        ('wrong-device-generation', lambda x: x['terminalInventory'].__setitem__('generation', 2)),
        ('wrong-play-sequence', lambda x: seek(x)['voice'].__setitem__('playSequence', 2)),
        ('truncated-recorder', lambda x: x['cursorTrace'].__setitem__('truncated', True)),
    ]
    if lifecycle_v2:
        mutations += [
            ('old-capacity-not-current-v2', lambda x: x['cursorTrace'].__setitem__('limit', 2048)),
            ('unbounded-capacity-not-current-v2', lambda x: x['cursorTrace'].__setitem__('limit', 8192)),
        ]
    for name, change in mutations:
        value = copy.deepcopy(capture)
        change(value)
        try:
            check_controls(value, lifecycle_v2=lifecycle_v2)
        except (AssertionError, KeyError) as error:
            report['cases'].append({'id': name, 'status': 'PASS', 'scope': 'offline corrupted evidence rejected, not host execution', 'rejection': str(error)})
        else:
            raise AssertionError('NEGATIVE_ACCEPTED: ' + name)
    report['hashes'] = {**bound, str(receipt_path): digest(receipt_path)}
    for path in [__file__, 'scripts/engine/player_audio_control_clocks.py', 'docs/testing/R16-PLAYER-AUDIO-CURSOR-OBSERVATION.json']:
        report['hashes'][str(path)] = digest(path)
    if lifecycle_v2:
        path = 'docs/testing/R16-PLAYER-LIFECYCLE-OBSERVATION.json'
        contract = json.loads(Path(path).read_text(encoding='utf8'))
        assert contract['identity'] == report['capacityContract']
        report['hashes'][path] = digest(path)
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
