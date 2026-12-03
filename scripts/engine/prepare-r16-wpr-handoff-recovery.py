"""Prepare a separate one-shot retry using verified existing build bytes."""
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import uuid

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-studio-wpr-window'
original_path = base / 'run-e2U5Dx/capture-request.json'
original = json.loads(original_path.read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
before = {str(original_path): sha(original_path), **original['hashes']}
for path, expected in before.items():
    assert sha(path) == expected, f'CHANGED_ORIGINAL_INPUT:{path}'
previous = json.loads(Path(original['config']).read_text(encoding='utf8'))
out = Path(tempfile.mkdtemp(prefix='retry-', dir=base))
control = out / 'wpr-control'
control.mkdir()
project = out / 'project'

def ignore_local(path, names):
    return ['local'] if Path(path).name == '.aigame' and 'local' in names else []

shutil.copytree(previous['root'], project, ignore=ignore_local)
nonce = uuid.uuid4().hex
config = {**previous, 'out': str(out), 'root': str(project),
          'wprControl': str(control), 'wprNonce': nonce}
config_path = out / 'config.json'
config_path.write_text(json.dumps(config, indent=2), encoding='utf8')
entry = out / 'probe.mjs'
shutil.copyfile(original['entry'], entry)
assert sha(entry) == sha(original['entry'])
sources = [Path(__file__), root / 'scripts/engine/capture-r16-studio-wpr-file-output.py',
           root / 'scripts/engine/run-r16-studio-wpr-limited-identity.mjs',
           root / 'scripts/engine/probe-r16-process-identity.py',
           root / 'scripts/engine/check-r16-wpr-handoff-recovery.py',
           root / 'docs/testing/R16-WPR-HANDOFF-RECOVERY.json',
           root / 'docs/testing/R16-RECORDER-IDENTITY-ADMISSION.json']
failures = [original_path.parent / name for name in [
    'recorder-live-first-failure.json', 'capture-limited-controller.json',
    'capture-limited.stdout', 'capture-limited.stderr']]
assert json.loads(failures[0].read_text(encoding='utf8'))['exit'] == 1
fresh_paths = [entry, config_path, *sources, *failures,
               *(p for p in project.rglob('*') if p.is_file())]
hashes = {**before, **{str(p.resolve()): sha(p) for p in fresh_paths}}
request = {**original, 'nonce': nonce, 'control': str(control), 'config': str(config_path),
           'entry': str(entry), 'hashes': hashes, 'qualification': 'NOT_RUN',
           'scope': 'Fresh one-shot handoff retry; exact existing build and probe bytes. No recording or GPU qualification yet.'}
request_path = out / 'capture-request.json'
request_path.write_text(json.dumps(request, indent=2), encoding='utf8')
for path, expected in before.items():
    assert sha(path) == expected, f'ORIGINAL_CHANGED_DURING_PREPARATION:{path}'
launcher = root / 'artifacts/start-r16-recorder-retry-admin.cmd'
capture_script = root / 'scripts/engine/capture-r16-studio-wpr-file-output.py'
launcher.write_text(
    f'@echo off\n"{sys.executable}" "{capture_script}" "{request_path}"\npause\n',
    encoding='utf8',
)
receipt = {'identity': 'r16-wpr-handoff-recovery-preparation/1', 'status': 'PREPARED_NOT_RUN',
           'originalRequest': str(original_path), 'request': str(request_path),
           'requestSha256': sha(request_path), 'launcher': str(launcher), 'nonce': nonce,
           'bindings': len(hashes), 'reusedAppRoot': previous['appRoot'],
           'probeBytesIdentical': True, 'originalInputChanges': [],
           'hashes': {**hashes, str(request_path): sha(request_path), str(launcher): sha(launcher)},
           'scope': 'No WPR commands,build,Studio launch,privilege or OS setting changes. Old live recorder remains untouched.'}
(out / 'preparation.json').write_text(json.dumps(receipt, indent=2), encoding='utf8')
print(json.dumps({'status': receipt['status'], 'request': str(request_path),
                  'launcher': str(launcher), 'bindings': len(hashes)}))
