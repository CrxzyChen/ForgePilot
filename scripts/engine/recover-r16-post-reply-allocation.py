"""Recover completed raw sampling after interrupting excessive archive traversal."""
import hashlib
import json
import os
from pathlib import Path
import tempfile

root = Path(__file__).resolve().parents[2]
base = root / 'artifacts/engine-functional/r16-post-reply-allocation'
raw = base / 'run-fBoRxW'
source_path = root / 'artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/run-LIsV9K/result.json'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
source = read(source_path)
interrupted = read(base / 'postprocess-interruption.json')
assert sha(base / 'initial-driver.ts') == interrupted['driverSha256']
assert read(raw / 'process.json')['exit'] == 0
assert read(raw / 'build.json')['exit'] == 0
result = read(raw / 'workbench-result.json')
assert result['status'] == 'PASS' and result['cycles'] == 6 and result['errors'] == []
assert len(result['cases']) == 1 and result['cases'][0]['status'] == 'PASS'
assert not [e for e in result['consoleErrors'] if e['level'] >= 3]
reconstruction = read(raw / 'reconstruction.json')
assert reconstruction['afterChildExit'] and reconstruction['cycles'] == 6 and reconstruction['observations'] == 13
for role in ['main', 'renderer']:
    assert read(raw / (role + '-allocations-5.json'))['reply']['profile']['samples']
adopted = read(root / 'artifacts/engine-functional/r16-native-reply-single-chunk/evidence-0yi7tsx2/result.json')
client = 'studio/runtime-host/adapters/native-runtime-client.ts'
current_hash = adopted['hashes'][client]
assert sha(root / client) == current_hash
inputs = {}
for path, expected in source['hashes'].items():
    if path.replace('\\', '/').endswith(client):
        historical = root / 'artifacts/engine-functional/r16-native-reply-single-chunk/original.ts'
        assert sha(historical) == expected
        inputs[str(historical)] = expected
        expected = current_hash
    assert sha(root / path) == expected, path
    inputs[path] = expected
for path in [source_path, base / 'initial-driver.ts', base / 'postprocess-interruption.json', Path(__file__),
             root / 'docs/testing/R16-POST-REPLY-ALLOCATION.json', root / 'scripts/engine/check-r16-post-reply-allocation.ts']:
    inputs[str(path)] = sha(path)


def files(folder):
    for entry in os.scandir(folder):
        # Windows junctions are reparse points even if a Python version does not
        # classify them as ordinary symbolic links.
        stat = entry.stat(follow_symlinks=False)
        if entry.is_symlink() or getattr(stat, 'st_file_attributes', 0) & 0x400:
            continue
        if entry.is_dir(follow_symlinks=False):
            yield from files(entry.path)
        elif entry.is_file(follow_symlinks=False):
            yield Path(entry.path)


artifacts = {str(path): sha(path) for path in files(raw) if 'project' not in path.relative_to(raw).parts}
for path in files(raw / 'project'):
    if '.aigame/local' not in path.as_posix():
        inputs[str(path)] = sha(path)
out = Path(tempfile.mkdtemp(prefix='recovered-', dir=root / 'artifacts/engine-functional/R16/post-reply-allocation'))
report = {'version': 'engine-functional-evidence/1', 'identity': 'r16-post-reply-allocation/1', 'round': 'R16',
          'plan': 'engine-functional-r11-r18/1', 'task': 'post-reply-allocation', 'status': 'PASS',
          'scope': 'RECOVERED_COMPLETED_DIAGNOSTIC_NOT_RSS_QUALIFICATION', 'qualification': 'NOT_RUN',
          'cases': [{'id': 'current-build-six-original-cycles-main-and-renderer-profiles', 'status': 'PASS',
                     'details': {'output': str(raw), 'appRoot': str(raw / 'app'), 'cycles': 6,
                                 'specialization': str(raw / 'specialization.json'), 'recoveredWithoutRerun': True}}],
          'failures': [], 'skips': [], 'changedInputs': [], 'hashes': inputs, 'artifactHashes': artifacts,
          'recovery': {'interruptedWrapper': interrupted, 'executionDriver': str(base / 'initial-driver.ts'),
                       'proofScope': 'Completed child exit0 and raw assertions; product source matches prior receipt except explicitly adopted client change. Fresh build artifacts preserved. Original wrapper did not finish archive.'}}
(out / 'result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
print(json.dumps({'output': str(out), 'inputs': len(inputs), 'artifacts': len(artifacts), 'status': 'PASS'}))
