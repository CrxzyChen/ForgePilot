"""Bound actual Studio capture plus explicit negative evidence mutations."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback
from studio_audio_control_clocks import check_controls

receipt_path = Path(sys.argv[1])
base = Path('artifacts/engine-functional/r16-studio-audio-control-clocks')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-studio-audio-control-clocks/1', 'status': 'FAIL', 'qualification': 'NOT_RUN', 'cases': []}


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def altered_voice(value):
    return next(r for r in value['final']['publications'] if r['tick'] == 541)['audio']['voices'][0]['state']


try:
    receipt = json.loads(receipt_path.read_text(encoding='utf-8'))
    assert receipt['status'] == 'PASS' and not receipt['changedInputs']
    bound = {**receipt['hashes'], **receipt['artifactHashes']}
    for path, expected in bound.items():
        assert digest(path) == expected, 'CHANGED_INPUT: ' + path
    capture = json.loads((Path(receipt['cases'][0]['details']['destination']) / 'result.json').read_text(encoding='utf-8'))
    assert capture['status'] == 'CAPTURED_NOT_QUALIFIED'
    detail = check_controls(capture)
    report['cases'].append({'id': 'actual-publication-clocks-and-source-order-offsets', 'status': 'PASS', 'details': detail})
    mutations = [
        ('wrong-seek-frame', lambda x: altered_voice(x).__setitem__('positionUnits', 720060)),
        ('duplicate-source-start', lambda x: x['final']['events'].append(next(e for e in x['final']['events'] if e['op'] == 'start'))),
        ('missing-semantic-voice', lambda x: next(r for r in x['final']['publications'] if r['tick'] == 541)['audio']['voices'].pop()),
        ('wrong-generation', lambda x: x['final']['publications'][10].__setitem__('generation', 999)),
        ('wrong-play-sequence', lambda x: altered_voice(x).__setitem__('playSequence', 2)),
        ('wrong-source-offset', lambda x: next(e for e in x['final']['events'] if e['op'] == 'start' and e['observedTick'] == 541)['args'].__setitem__(1, .25)),
    ]
    for name, change in mutations:
        value = copy.deepcopy(capture)
        change(value)
        try:
            check_controls(value)
        except (AssertionError, KeyError) as error:
            report['cases'].append({'id': name, 'status': 'PASS', 'scope': 'offline corrupted evidence rejected, not host execution', 'rejection': str(error)})
        else:
            raise AssertionError('NEGATIVE_ACCEPTED: ' + name)
    report['hashes'] = {**bound, str(receipt_path): digest(receipt_path)}
    for path in [__file__, 'scripts/engine/studio_audio_control_clocks.py', 'docs/testing/R16-STUDIO-AUDIO-CONTROL-CLOCKS.json']:
        report['hashes'][str(path)] = digest(path)
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
