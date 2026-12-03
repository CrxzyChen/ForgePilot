"""Real dry admission checks;never starts WPR or a Studio process."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import uuid

root = Path(__file__).resolve().parents[2]
request_path = Path(sys.argv[1]).resolve()
request = json.loads(request_path.read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
base = root / 'artifacts/engine-functional/r16-wpr-handoff-recovery'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
rows = []
original = root / 'scripts/engine/run-r16-studio-wpr.mjs'
derived = root / 'scripts/engine/run-r16-studio-wpr-limited-identity.mjs'
text = original.read_bytes()
changes = [(b"const observer=JSON.parse(readFileSync(request.config,'utf8')).observer;",
            b"const observer=resolve('scripts/engine/probe-r16-process-identity.py');"),
           (b"assert.equal(observed.status,'MEASURED');assert.equal(observed.rootBirth,state.birth);",
            b"assert.equal(observed.status,'IDENTITY_VERIFIED');assert.equal(observed.actualBirth,state.birth);")]
for before, after in changes:
    assert text.count(before) == 1
    text = text.replace(before, after)
assert derived.read_bytes() == text
rows.append({'id': 'original-driver-assertions-and-command-body-preserved', 'status': 'PASS', 'exactReplacements': 2})
wrapper = root / 'scripts/engine/capture-r16-studio-wpr-file-output.py'
scoped = root / 'artifacts/engine-functional/r16-studio-wpr-window'

def clone(label, bind=True):
    directory = Path(tempfile.mkdtemp(prefix='dry-' + label + '-', dir=scoped))
    control = directory / 'wpr-control'
    control.mkdir()
    value = {**request, 'nonce': uuid.uuid4().hex, 'control': str(control), 'hashes': dict(request['hashes'])}
    if not bind:
        value['hashes'].pop(str(wrapper))
    path = directory / 'capture-request.json'
    path.write_text(json.dumps(value, indent=2), encoding='utf8')
    return path, control

def invoke(label, path, expected):
    command = [sys.executable, str(wrapper), str(path), '--validate-only']
    process = subprocess.run(command, capture_output=True, timeout=90)
    raw = {'command': command, 'exitCode': process.returncode,
           'stdout': process.stdout.decode('utf8'), 'stderr': process.stderr.decode('utf8')}
    (out / (label + '.json')).write_text(json.dumps(raw, indent=2), encoding='utf8')
    assert (process.returncode == 0) == expected, raw
    return raw

valid, control = clone('valid')
raw = invoke('valid', valid, True)
validation = json.loads((control / 'validation.json').read_text(encoding='utf8'))
assert validation['status'] == 'PASS' and validation['qualification'] == 'NOT_RUN'
assert 'VALIDATED_NOT_RECORDED' in (control / 'recorder.stdout').read_text(encoding='utf8')
assert (control / 'recorder.stderr').read_bytes() == b''
assert not any((control / name).exists() for name in ['state.json', 'commands.json', 'studio.etl'])
rows.append({'id': 'file-output-validation-never-records', 'status': 'PASS', 'control': str(control)})
raw = invoke('reused', valid, False)
assert 'FILE_OUTPUT_ENTRY_ALREADY_USED' in raw['stderr']
unbound, unbound_control = clone('unbound', False)
raw = invoke('unbound', unbound, False)
assert 'FILE_OUTPUT_ENTRY_NOT_BOUND' in raw['stderr']
used, used_control = clone('used')
(used_control / 'state.json').write_text('{"state":"ARMED"}', encoding='utf8')
raw = invoke('used', used, False)
assert 'ONE_SHOT_ALREADY_USED' in raw['stderr']
for path in [control, unbound_control, used_control]:
    assert not (path / 'commands.json').exists() and not (path / 'studio.etl').exists()
rows.append({'id': 'unbound-entry-and-reused-entry-reject-before-recording', 'status': 'PASS'})
preparation_path = request_path.parent / 'preparation.json'
preparation = json.loads(preparation_path.read_text(encoding='utf8'))
old_path = Path(preparation['originalRequest'])
old = json.loads(old_path.read_text(encoding='utf8'))
assert old['nonce'] != request['nonce'] and old['control'] != request['control']
assert Path(request['control']).parent == request_path.parent
assert not list(Path(request['control']).iterdir())
assert sha(request['entry']) == sha(old['entry'])
assert json.loads(Path(request['config']).read_text(encoding='utf8'))['appRoot'] == preparation['reusedAppRoot']
for path, expected in preparation['hashes'].items():
    assert sha(path) == expected, path
assert preparation['originalInputChanges'] == []
rows.append({'id': 'fresh-request-and-original-failure-preserved', 'status': 'PASS', 'bindings': len(request['hashes'])})
paths = [Path(__file__), wrapper, original, derived, request_path, preparation_path,
         root / 'docs/testing/R16-WPR-HANDOFF-RECOVERY.json', *out.glob('*.json'),
         valid, unbound, used, *(p for p in control.iterdir() if p.is_file()), used_control / 'state.json']
result = {'identity': 'r16-wpr-handoff-recovery/1', 'status': 'PASS', 'passed': len(rows), 'failed': 0,
          'cases': rows, 'request': str(request_path), 'qualification': 'NOT_RUN',
          'hashes': {str(p): sha(p) for p in paths},
          'scope': 'Actual immutable-input validation and one-shot rejections only. No WPR or Studio dispatch;no performance qualification.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'status': 'PASS', 'passed': len(rows), 'result': str(out / 'result.json')}))
